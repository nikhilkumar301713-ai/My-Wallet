import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const stop = new Set("upi payment paid to via from transaction debit debited sent success successful ref utr txn inr rs".split(" "));
const methods = new Set(["upi", "card", "cash", "bank transfer", "wallet", "other"]);
const artifact = new URL("../assets/category-model.json", import.meta.url);
const benchmark = new URL("../assets/category-evaluation.json", import.meta.url);

export function loadCategoryModel(file = artifact, readBenchmark = () => JSON.parse(readFileSync(benchmark, "utf8"))) {
  try {
    const raw = readFileSync(file, "utf8");
    const model = JSON.parse(raw);
    const evaluation = readBenchmark();
    const hash = createHash("sha256").update(raw.replaceAll("\r\n", "\n")).digest("hex");
    if (evaluation.artifactSha256 !== hash || evaluation.version !== model.version ||
      model.classes.length !== model.intercept.length || Object.keys(model.features).length !== evaluation.featureCount) {
      return null;
    }
    return { ...model, evaluation };
  } catch {
    return null;
  }
}

export const activeCategoryModel = process.env.CATEGORY_MODEL === "off" ? null : loadCategoryModel();

function featureCounts({ merchant, description, amount, currency, method }) {
  const words = ((merchant + " " + description).normalize("NFKC").toLowerCase().match(/[a-z]+/g) ?? [])
    .filter((word) => word.length > 1 && !stop.has(word));
  const features = new Map();
  const add = (term) => features.set(term, (features.get(term) ?? 0) + 1);
  for (const word of words) {
    add("w:" + word);
    const padded = "^" + word + "$";
    for (const width of [3, 4]) {
      for (let i = 0; i <= padded.length - width; i++) add("c:" + padded.slice(i, i + width));
    }
  }
  const normalizedMethod = method.toLowerCase();
  if (words.length && methods.has(normalizedMethod)) add("method:" + normalizedMethod);
  if (words.length && currency === "INR" && amount > 0) {
    add("amount:" + [100, 500, 2000, 10000].filter((point) => amount >= point).length);
  }
  return features;
}

export function scoreCategory(model, input) {
  if (!model) return null;
  const terms = [];
  let length = 0;
  let textEvidence = false;
  for (const [term, count] of featureCounts(input)) {
    if (!Object.hasOwn(model.features, term)) continue;
    const [idf, ...weights] = model.features[term];
    const value = idf * count;
    terms.push({ term, value, weights });
    length += value ** 2;
    if (term.startsWith("w:") || term.startsWith("c:")) textEvidence = true;
  }
  const norm = Math.sqrt(length) || 1;
  const scores = model.intercept.slice();
  for (const { value, weights } of terms) {
    weights.forEach((weight, i) => { scores[i] += value * weight / norm; });
  }
  const peak = Math.max(...scores);
  const winner = scores.indexOf(peak);
  const score = 1 / scores.reduce((sum, value) => sum + Math.exp(value - peak), 0);
  const cues = terms.filter(({ term, weights }) => term.startsWith("w:") && weights[winner] > 0)
    .sort((a, b) => b.value * b.weights[winner] - a.value * a.weights[winner])
    .slice(0, 3).map(({ term }) => term.slice(2));
  return { label: model.classes[winner], score, cues, textEvidence, accepted: textEvidence && score >= model.threshold };
}
