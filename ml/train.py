"""Build the synthetic dataset, benchmark classifiers, and export the Node runtime artifact."""
import argparse
from collections import Counter
import csv
import hashlib
import json
from pathlib import Path
import random
import re
from statistics import median
from time import perf_counter_ns
import unicodedata

import numpy as np
import sklearn
from sklearn.calibration import calibration_curve
from sklearn.feature_extraction import DictVectorizer
from sklearn.feature_extraction.text import TfidfTransformer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score
from sklearn.naive_bayes import MultinomialNB
from sklearn.svm import LinearSVC

ROOT = Path(__file__).resolve().parent.parent
STOP = set("upi payment paid to via from transaction debit debited sent success successful ref utr txn inr rs".split())
RULES = [
    (r"zomato|swiggy|restaurant|cafe|pizza", "Food & Dining"),
    (r"uber|ola|rapido|metro|irctc", "Transportation"),
    (r"amazon|flipkart|myntra|ajio", "Shopping"),
    (r"netflix|spotify|hotstar|prime video", "Entertainment"),
    (r"electricity|water|airtel|jio|broadband|rent", "Bills & Utilities"),
    (r"pharmacy|hospital|apollo", "Healthcare"),
]
# Parent brands with examples in several categories stay together.
FAMILIES = {"Amazon Prime Video": "Amazon", "JioMart": "Jio", "JioSaavn": "Jio",
            "Tata Power": "Tata", "Tata Cliq": "Tata", "Tata 1mg": "Tata",
            "Paytm Money": "Paytm", "Paytm Insider": "Paytm", "Coin by Zerodha": "Zerodha"}
METHODS = ["upi", "card", "cash", "bank transfer", "wallet", "other"]
REVIEW_TARGET = 0.90


def tokens(value):
    return [word for word in re.findall("[a-z]+", unicodedata.normalize("NFKC", value).lower())
            if len(word) > 1 and word not in STOP]


def features(row):
    words = tokens(row["merchant"]) + tokens(row["description"])
    data = Counter("w:" + word for word in words)
    for word in words:
        padded = "^" + word + "$"
        for width in (3, 4):
            data.update("c:" + padded[i:i + width] for i in range(len(padded) - width + 1))
    if words:
        method = row["method"].lower()
        if method in METHODS:
            data["method:" + method] = 1
        if row["currency"] == "INR" and row["amount"] > 0:
            data["amount:" + str(sum(row["amount"] >= x for x in (100, 500, 2000, 10000)))] = 1
    return data


def dataset(catalogue):
    rng = random.Random(1163)
    rows = []
    for i, (label, merchants, notes, low, high) in enumerate(catalogue):
        terms = notes.split("|")
        for index, merchant in enumerate(merchants.split(",")):
            family = FAMILIES.get(merchant, merchant)
            split = "train" if index < 6 or family in ("Amazon", "Jio", "Tata", "Paytm", "Zerodha") else (
                "validation" if index < 8 else "test")
            for sample in range(18):
                purpose = terms[(index + sample) % len(terms)]
                # Six presentations per merchant include contradictory text and little or no evidence.
                variant = sample % 6
                name = merchant if variant != 4 else merchant.replace("a", "", 1)
                other = catalogue[(i + 1 + sample) % len(catalogue)][2].split("|")[sample % 6]
                description = [
                    "UPI paid to " + merchant + " / " + purpose,
                    "Debit / " + purpose.upper() + " / ref " + str(rng.randrange(10**8, 10**9)),
                    purpose.replace("e", "", 1) + " :: " + " ".join(other.split()[:1]),
                    "UPI P2M success",
                    purpose.split()[0] + " // " + other,
                    "txn complete / " + purpose.split()[-1],
                ][variant]
                if variant == 5:
                    # Description-only payment where the merchant could not be parsed.
                    name = ""
                amount = rng.randint(low, high) if sample % 2 else rng.randint(20, 14000)
                method = rng.choice(METHODS[:5]) if variant != 3 else "upi"
                rows.append(dict(split=split, family=family, merchant=name, description=description, label=label,
                                 currency="INR", method=method, amount=amount))
    return rows


def old_rules(row):
    merchant = " ".join(re.findall("[a-z0-9]+", row["merchant"].lower()))
    return next((label for regex, label in RULES if re.search(r"\b(" + regex + r")\b", merchant)), "Other")


def round_float(value):
    return round(float(value), 6)


def metrics(targets, picks, classes):
    report = classification_report(targets, picks, labels=classes, output_dict=True, zero_division=0)
    return dict(accuracy=round_float(accuracy_score(targets, picks)),
                macroF1=round_float(f1_score(targets, picks, labels=classes, average="macro", zero_division=0)),
                macroPrecision=round_float(report["macro avg"]["precision"]),
                macroRecall=round_float(report["macro avg"]["recall"]))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, help="Optionally export generated synthetic rows as CSV")
    args = parser.parse_args()
    rows = dataset(json.loads((ROOT / "ml/catalog.json").read_text(encoding="utf8")))
    if args.dataset:
        with args.dataset.open("w", encoding="utf8", newline="") as output:
            writer = csv.DictWriter(output, fieldnames=list(rows[0]))
            writer.writeheader()
            writer.writerows(rows)
    train, val, test = [[row for row in rows if row["split"] == part] for part in ("train", "validation", "test")]
    groups = [set(row["family"] for row in part) for part in (train, val, test)]
    assert not any(groups[i] & groups[j] for i, j in ((0, 1), (0, 2), (1, 2)))
    dictionary = DictVectorizer()
    initial = dictionary.fit_transform(features(row) for row in train)
    keep = np.asarray((initial > 0).sum(axis=0)).ravel() >= 4
    names = dictionary.get_feature_names_out()[keep]
    transformer = TfidfTransformer()
    X = transformer.fit_transform(initial[:, keep])
    V, T = (transformer.transform(dictionary.transform(features(row) for row in part)[:, keep])
            for part in (val, test))
    y, vy, ty = [[row["label"] for row in part] for part in (train, val, test)]
    classes = sorted(set(y))
    exact = {row["merchant"].lower(): row["label"] for row in train if row["merchant"]}
    baseline = lambda part: [old_rules(row) for row in part]
    lookup = lambda part: [exact.get(row["merchant"].lower(), "Other") for row in part]
    results = {
        "Existing rules (cold start)": (baseline(val), baseline(test)),
        "Exact merchant lookup": (lookup(val), lookup(test)),
    }
    models = [MultinomialNB(alpha=0.5), LinearSVC(random_state=0), LogisticRegression(C=2, max_iter=600)]
    for model in models:
        model.fit(X, y)
        results[type(model).__name__] = (model.predict(V), model.predict(T))

    # Compare the LR-plus-legacy-rule routing using the validation split only.
    lr = models[-1]
    vp, tp = lr.predict_proba(V), lr.predict_proba(T)
    threshold = next((p for p in np.arange(0.20, 0.96, 0.025)
                      if np.sum(vp.max(axis=1) >= p) >= 25
                      and np.mean(lr.classes_[vp.argmax(axis=1)[vp.max(axis=1) >= p]]
                                  == np.asarray(vy)[vp.max(axis=1) >= p]) >= REVIEW_TARGET), 1.01)
    threshold = round_float(threshold)
    # Compare the raw variants and the deployable selective variants independently.
    def routed(part, matrix, probs, rules):
        predictions = lr.classes_[probs.argmax(axis=1)]
        return [prediction if count and score >= threshold else old_rules(row) if rules else "Other"
                for row, count, score, prediction in zip(part, matrix.getnnz(axis=1), probs.max(axis=1), predictions)]

    results["Selective logistic regression"] = (routed(val, V, vp, False), routed(test, T, tp, False))
    results["Hybrid: selective LR + legacy rules"] = (routed(val, V, vp, True), routed(test, T, tp, True))
    comparison = [{"approach": name, "validation": metrics(vy, v, classes), "test": metrics(ty, t, classes)}
                  for name, (v, t) in results.items()]
    # The application always keeps its fallback. Validation selects whether legacy rules should
    # be used in addition to the model for ordinary low-score predictions.
    candidates = comparison[-2:]
    selected = max(candidates, key=lambda item: item["validation"]["macroF1"])["approach"]
    predicted = results[selected][1]
    model_name = "my-wallet-tfidf-lr-v1"
    for_latency = T[:1]
    durations = []
    for _ in range(120):
        begin = perf_counter_ns()
        lr.predict_proba(for_latency)
        durations.append((perf_counter_ns() - begin) / 1e6)
    scores = tp.max(axis=1)
    correct = lr.classes_[tp.argmax(axis=1)] == np.asarray(ty)
    observed, estimated = calibration_curve(correct, scores, n_bins=5)
    covered = (scores >= threshold) & (T.getnnz(axis=1) > 0)
    report = classification_report(ty, predicted, labels=classes, output_dict=True, zero_division=0)
    payload = dict(version=model_name, classes=classes, threshold=threshold,
                   useRulesBelowThreshold=selected.startswith("Hybrid"),
                   features={term: [round_float(idf), *[round_float(weight) for weight in weights]]
                             for term, idf, weights in zip(names, transformer.idf_, lr.coef_.T)},
                   intercept=[round_float(value) for value in lr.intercept_])
    artifact = json.dumps(payload, separators=(",", ":")) + "\n"
    content_hash = hashlib.sha256(artifact.encode("utf8")).hexdigest()
    evaluation = dict(
        version=model_name, artifactSha256=content_hash, sklearn=sklearn.__version__, selected=selected,
        threshold=threshold, featureCount=len(names), labels=classes,
        dataset={split: dict(Counter(row["label"] for row in part)) for split, part in
                 (("train", train), ("validation", val), ("test", test))},
        comparison=comparison, confusionMatrix=confusion_matrix(ty, predicted, labels=classes).tolist(),
        perCategory={label: {key: round_float(value) for key, value in report[label].items()} for label in classes},
        unknownMerchants=dict(metrics(ty, predicted, classes), rows=len(test)),
        syntheticScoreCoverage=round_float(covered.mean()),
        syntheticCoveredAccuracy=round_float(correct[covered].mean()) if covered.any() else None,
        confidenceBins=[dict(meanScore=round_float(score), observedCorrect=round_float(actual))
                        for score, actual in zip(estimated, observed)],
        topLabelBrier=round_float(np.mean((scores - correct) ** 2)),
        lrScoringMedianMs=round_float(median(durations)), paritySamples=[
            {**test[i], "label": lr.classes_[tp[i].argmax()], "score": round_float(tp[i].max())}
            for i in (0, 28, 77, 128, 232, 300)])
    (ROOT / "backend/assets").mkdir(exist_ok=True)
    (ROOT / "backend/assets/category-evaluation.json").write_text(json.dumps(evaluation, indent=2) + "\n", encoding="utf8", newline="\n")
    (ROOT / "backend/assets/category-model.json").write_text(artifact, encoding="utf8", newline="\n")
    print(json.dumps({key: evaluation[key] for key in
                      ("selected", "comparison", "syntheticScoreCoverage", "syntheticCoveredAccuracy")}, indent=2))


if __name__ == "__main__":
    main()
