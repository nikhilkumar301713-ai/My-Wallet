import { performance } from "node:perf_hooks";
import { writeFileSync } from "node:fs";
import { activeCategoryModel, scoreCategory } from "../backend/services/categoryModelRuntime.js";

if (!activeCategoryModel) throw new Error("Train the category model before generating the report.");
const { evaluation } = activeCategoryModel;
const { paritySamples, labels, comparison, perCategory, confusionMatrix, dataset } = evaluation;
const pct = (n) => n == null ? "—" : (n * 100).toFixed(2) + "%";
const ms = (n) => n.toFixed(4) + " ms";
const table = (header, rows) => [
  "| " + header.join(" | ") + " |",
  "| " + header.map(() => "---").join(" | ") + " |",
  ...rows.map((row) => "| " + row.join(" | ") + " |"),
].join("\n");

for (let i = 0; i < 500; i++) scoreCategory(activeCategoryModel, paritySamples[i % paritySamples.length]);
const durations = Array.from({ length: 2500 }, (_, i) => {
  const start = performance.now();
  scoreCategory(activeCategoryModel, paritySamples[i % paritySamples.length]);
  return performance.now() - start;
}).sort((a, b) => a - b);

const report = [
  "# Expense model benchmark",
  "All results are from generated synthetic payments. The validation and test partitions hold out merchant families. The test set was used for reporting after the review threshold and routing policy were chosen on validation.",
  "**Selected policy:** " + evaluation.selected + " (" + evaluation.version + ")",
  "The existing rules are measured at cold start, before account history exists. The exact-merchant baseline uses aliases from training and defaults to Other when there is no match. Every held-out test merchant family is unknown to training, including rows where the merchant name is unavailable.",
  table(["Approach", "Validation accuracy", "Validation macro F1", "Test accuracy", "Test macro precision", "Test macro recall", "Test macro F1"],
    comparison.map(({ approach, validation, test }) => [approach, pct(validation.accuracy), pct(validation.macroF1),
      pct(test.accuracy), pct(test.macroPrecision), pct(test.macroRecall), pct(test.macroF1)])),
  "## Dataset distribution",
  table(["Category", "Train", "Validation", "Test"], labels.map((label) =>
    [label, ...Object.values(dataset).map((split) => split[label] || 0)])),
  "## Per-category test performance",
  table(["Category", "Precision", "Recall", "F1", "Support"], labels.map((label) =>
    [label, pct(perCategory[label].precision), pct(perCategory[label].recall),
      pct(perCategory[label]["f1-score"]), perCategory[label].support])),
  "## Test confusion matrix",
  "Rows show the true category and columns show the predicted category. Column indices follow the row order.",
  table(["True category", ...labels.map((_, i) => i + 1)],
    confusionMatrix.map((row, i) => [(i + 1) + ". " + labels[i], ...row])),
  "## Review threshold and score reliability",
  "The validation-selected threshold was " + evaluation.threshold + ". On the test split, " +
    pct(evaluation.syntheticScoreCoverage) + " met the review threshold, with " +
    pct(evaluation.syntheticCoveredAccuracy) + " accuracy on those rows. The top-label Brier score was " +
    evaluation.topLabelBrier + " (lower is better). The app shows review states because the scores have only been checked on synthetic data.",
  table(["Mean model score", "Observed correct"], evaluation.confidenceBins.map((bin) =>
    [pct(bin.meanScore), pct(bin.observedCorrect)])),
  "## Prediction latency",
  "Node " + process.version + " in-process scoring on Windows took " + ms(durations[1250]) + " median and " +
    ms(durations[2375]) + " p95 across 2,500 warm predictions over six held-out examples. This includes text features and scoring. " +
    "Python median for scikit-learn scoring on one already vectorized example was " + ms(evaluation.lrScoringMedianMs) +
    ". Database and HTTP time are outside these measurements.",
  "Reproduce using python ml/train.py followed by node ml/report.mjs. See [implementation and limitations](ML_CATEGORIZATION.md).",
].join("\n\n");
writeFileSync(new URL("../docs/ML_EVALUATION.md", import.meta.url), report + "\n");
console.log("Node median", ms(durations[1250]), "| p95", ms(durations[2375]));
