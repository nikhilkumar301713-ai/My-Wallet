import { performance } from "node:perf_hooks";
import { descriptionClock, descriptions, receiptImage, receipts } from "./fixtures/entryFixtures.js";
import { parseDescription, parseReceipt } from "../services/entryParsing.js";
import { recognizeReceipt } from "../services/receiptOcr.js";

const receiptRows = [];
const descriptionRows = [];
const zone = "Asia/Kolkata";
const round = (value) => Math.round(value * 100) / 100;

function evaluate(row, expected, response, latencyMs) {
  const actual = { ...(response?.draft || {}), date: response?.draft.date.slice(0, 10), tax: response?.tax };
  const fields = Object.fromEntries(Object.keys(expected).map((key) => [key, actual[key] ?? null]));
  return { row, expected, actual: fields, latencyMs: round(latencyMs),
    exact: Object.keys(expected).every((key) => expected[key] === fields[key]) };
}

function report(rows) {
  const fieldNames = [...new Set(rows.flatMap((row) => Object.keys(row.expected)))];
  const fields = Object.fromEntries(fieldNames.map((field) => {
    let correct = 0, tp = 0, fp = 0, fn = 0, n = 0;
    for (const row of rows) {
      if (!Object.hasOwn(row.expected, field)) continue;
      n++;
      const expected = row.expected[field], actual = row.actual[field];
      const present = (value) => value !== null && value !== "";
      if (expected === actual) { correct++; if (present(expected)) tp++; }
      else { if (present(actual)) fp++; if (present(expected)) fn++; }
    }
    return [field, { exact: correct, n, accuracy: round(correct / n), tp, fp, fn,
      precision: tp + fp ? round(tp / (tp + fp)) : null, recall: tp + fn ? round(tp / (tp + fn)) : null }];
  }));
  const times = rows.map((row) => row.latencyMs).sort((a, b) => a - b);
  return { count: rows.length, fullDraftExact: rows.filter((row) => row.exact).length, fields,
    latencyMs: { median: round((times[Math.floor((times.length - 1) / 2)] + times[Math.ceil((times.length - 1) / 2)]) / 2),
      p95: times[Math.ceil(times.length * 0.95) - 1] }, rows };
}
for (const fixture of receipts) {
  const image = await receiptImage(fixture);
  const start = performance.now();
  try {
    const scan = await recognizeReceipt(image);
    receiptRows.push(evaluate(fixture.label, fixture.expected, parseReceipt(scan.text, "INR", zone, scan.confidence), performance.now() - start));
  } catch (error) {
    receiptRows.push({ ...evaluate(fixture.label, fixture.expected, null, performance.now() - start), failure: error.message });
  }
}
for (const [text, expected] of descriptions) {
  const start = performance.now();
  descriptionRows.push(evaluate(text, expected, parseDescription(text, "INR", zone, descriptionClock), performance.now() - start));
}
console.log(JSON.stringify({ dataset: "Synthetic receipt images and deterministic text fixtures; no real customer data",
  receipt: report(receiptRows), description: report(descriptionRows),
  duplicateEvaluation: "Run npm --prefix backend test with TEST_MONGO_URL to evaluate same-image, similar purchases, concurrent retry and account isolation." }, null, 2));
