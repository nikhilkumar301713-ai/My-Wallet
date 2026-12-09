import assert from "node:assert/strict";
import { DAY_MS, detectSpendingAnomalies } from "../utils/spendingAnomalies.js";

const now = new Date("2026-12-01T00:00:00Z");
const expenses = [];
const cases = [];

function expense(id, categoryId, currency, amount, daysAgo) {
  return { id, categoryId, category: categoryId, currency, amount, date: new Date(now - daysAgo * DAY_MS) };
}

function addCase(id, currency, historicalAmounts, amount, unusual) {
  historicalAmounts.forEach((value, index) => {
    expenses.push(expense(`${id}-${index}`, id, currency, value, 35 + index));
  });
  expenses.push(expense(id, id, currency, amount, 1));
  cases.push({ id, currency, amount, unusual });
}

addCase("food-spike", "INR", [220, 235, 240, 260, 275], 720, true);
addCase("groceries", "INR", [900, 970, 1000, 1030, 1100], 1250, false);
addCase("transport-spike", "INR", [90, 100, 100, 110, 130], 350, true);
addCase("rent", "INR", [12000, 12000, 12000, 12000, 12000], 12000, false);
addCase("travel-spike", "USD", [85, 90, 95, 105, 110], 285, true);
addCase("variable-shopping", "INR", [250, 500, 800, 1100, 1450], 2100, false);
addCase("small-spike", "INR", [200, 230, 250, 275, 300], 365, true);
addCase("medical-spike", "INR", [700, 750, 800, 850, 900], 1800, true);
addCase("utility-discount", "INR", [700, 750, 800, 850, 900], 500, false);
addCase("subscription", "USD", [15, 15, 15, 15, 15], 15, false);

const { alerts, evaluatedCount } = detectSpendingAnomalies(expenses, now);
assert.equal(evaluatedCount, cases.length);
const flagged = new Set(alerts.map(({ id }) => id));

const sparse = [
  ...expenses.filter(({ categoryId }) => categoryId === "food-spike"),
  expense("different-currency", "food-spike", "USD", 10000, 1),
  expense("different-category", "new-category", "INR", 10000, 1),
  expense("future", "food-spike", "INR", 10000, -1),
];
assert.equal(detectSpendingAnomalies(sparse, now).evaluatedCount, 1);

function metrics(predict, examples = cases) {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  for (const example of examples) {
    const prediction = predict(example);
    if (prediction && example.unusual) tp++;
    if (prediction && !example.unusual) fp++;
    if (!prediction && example.unusual) fn++;
  }
  return { tp, fp, fn, precision: tp / (tp + fp), recall: tp / (tp + fn), f1: 2 * tp / (2 * tp + fp + fn) };
}

const inrCases = cases.filter(({ currency }) => currency === "INR");

console.table({
  "Adaptive median/MAD (all cases)": metrics(({ id }) => flagged.has(id)),
  "Adaptive median/MAD (INR only)": metrics(({ id }) => flagged.has(id), inrCases),
  "Fixed cutoff > ₹1,000 (INR only)": metrics(({ amount }) => amount > 1000, inrCases),
});
