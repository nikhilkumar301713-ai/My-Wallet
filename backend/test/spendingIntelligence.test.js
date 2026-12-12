import assert from "node:assert/strict";
import test from "node:test";
import { buildSpendingProjections } from "../services/spendingIntelligence.js";
import { baselineTotal, budgetRisk, detectUnusual, project, selectModel } from "../services/spendingModels.js";
import { dateKey, dateStart, plusDays } from "../utils/ledger.js";

const DAY = 86_400_000;

test("forecast candidates learn only from earlier complete periods and abstain when sparse", () => {
  assert.equal(selectModel(Array(27).fill(100)), null);
  assert.equal(selectModel(Array.from({ length: 84 }, (_, i) => i % 30 ? 0 : 100)), null);
  const history = Array.from({ length: 168 }, (_, i) => i % 7 === 0 ? 70000 : 0);
  assert.equal(baselineTotal(history), 300000);
  assert.equal(selectModel(history), "baseline"); // The seven-day totals tie; retain the simpler benchmark.
  const rising = Array.from({ length: 168 }, (_, i) => 1000 + i * 350);
  const expected = Array.from({ length: 30 }, (_, i) => 1000 + (168 + i) * 350).reduce((a, b) => a + b);
  const selected = project(selectModel(rising), rising, 30).reduce((a, b) => a + b);
  assert.ok(Math.abs(selected - expected) < Math.abs(baselineTotal(rising) - expected));
  assert.ok(project("weighted", [...rising.slice(0, -1), 10 ** 11], 7).every(Number.isSafeInteger));
});

test("explicit thresholds distinguish observed and projected budget overspending", () => {
  const risk = (spentMinor, projectedMinor, knownMinor = spentMinor) =>
    budgetRisk({ spentMinor, knownMinor, projectedMinor }, 100);
  assert.equal(risk(101, null), "exceeded");
  assert.equal(risk(80, 101), "likely");
  assert.equal(risk(80, null, 105), "likely");
  assert.equal(risk(80, null), "insufficient");
  assert.equal(risk(75, 85), "approaching");
  assert.equal(risk(75, 84), "on-track");
});

test("month boundaries, currencies, scheduled payments and bill balances stay separate", () => {
  const today = "2026-01-31";
  const cutoff = new Date(+dateStart(today) + DAY - 1000);
  const categories = [{ _id: "groceries", name: "Groceries" }, { _id: "bills", name: "Bills & Utilities" }];
  const transactions = Array.from({ length: 100 }, (_, index) => ({
    category: "groceries", date: dateStart(plusDays(today, -1 - index)), currency: "INR", amountMinor: 100,
  }));
  transactions.push({ category: "groceries", currency: "INR", date: cutoff, amountMinor: 20 });
  transactions.push({ category: "bills", currency: "INR", date: new Date(+cutoff + 200), amountMinor: 70, billOccurrence: "one" });
  transactions.push({ category: "groceries", currency: "INR", date: dateStart("2026-02-01"), amountMinor: 50 });
  transactions.push({ category: "groceries", currency: "JPY", date: cutoff, amountMinor: 123 });
  transactions.push({ category: "groceries", currency: "KWD", date: cutoff, amountMinor: 1234 });
  const occurrences = [{ _id: "one", definition: { category: "Internet", recurrence: "monthly", merchantKey: "net" },
    currency: "INR", remainingMinor: 100, scheduledMinor: 70, due: today }];
  const build = (asOf) => buildSpendingProjections({ transactions, occurrences, categories, budgets: [],
    preferredCurrency: "INR", asOf });
  const result = build(cutoff);
  const inr = result.projections.find((row) => row.currency === "INR");
  assert.equal(inr.month.actualMinor, 3020);
  assert.equal(inr.month.recurringMinor, 30);
  assert.equal(inr.month.scheduledMinor, 70);
  assert.equal(inr.month.projectedMinor, 3120);
  assert.equal(inr.next7.actualMinor, 0);
  assert.equal(inr.next30.actualMinor, 0);
  const feb1 = inr.chart.find((day) => day.date === "2026-02-01");
  assert.equal(feb1.scheduledMinor, 50);
  assert.equal(feb1.predictedMinor, 50);
  assert.equal(result.projections.find((row) => row.currency === "JPY").month.actualMinor, 123);
  assert.equal(result.projections.find((row) => row.currency === "KWD").month.actualMinor, 1234);
  assert.equal(dateKey(new Date(+cutoff + 1000)), "2026-02-01");
  assert.equal(build(new Date(+cutoff + 1000)).lastMonthDay, "2026-02-28");
});

test("robust anomaly comparison uses only earlier same-currency samples", () => {
  const category = "market";
  const make = (at, amountMinor, currency = "INR", merchantKey = "shop") =>
    ({ id: String(at) + currency, at, amountMinor, category, merchantKey, currency });
  const rows = Array.from({ length: 12 }, (_, i) => make(i * 5 * DAY, 98 + i % 4));
  rows.push(make(60 * DAY, 199, "JPY"));
  const prior = make(61 * DAY, 130);
  const extreme = make(62 * DAY, 750);
  rows.push(prior, extreme);
  rows.push(...Array.from({ length: 9 }, (_, i) => make((63 + i) * DAY, 700)));
  const alerts = detectUnusual(rows, 60 * DAY);
  assert.deepEqual(alerts.find((row) => row.id === extreme.id).reasons.map((reason) => reason.basis), ["category", "merchant"]);
  assert.ok(!alerts.some((row) => row.id === prior.id || row.currency === "JPY"));
  assert.ok(alerts[0].reasons.every((reason) => reason.samples <= 13));
});

test("a uniquely matched unlinked expense covers its bill only in the projection", () => {
  const today = "2026-02-10";
  const cutoff = dateStart(today);
  const expense = { category: "bills", currency: "USD", amountMinor: 1800, merchant: "Example Broadband" };
  const categories = [{ _id: "bills", name: "Bills & Utilities" }];
  const definition = { category: "Internet", recurrence: "monthly", merchantKey: "example broadband" };
  const occurrence = { currency: "USD", remainingMinor: 1800, scheduledMinor: 0, due: today, definition };
  const projectOne = (date, occurrences = [occurrence]) => buildSpendingProjections({
    transactions: [{ ...expense, date }], occurrences, categories, budgets: [], preferredCurrency: "USD", asOf: cutoff,
  }).projections[0].month;
  const completed = projectOne(cutoff);
  assert.equal(completed.actualMinor, 1800);
  assert.equal(completed.recordedBillsMinor, 1800);
  assert.equal(completed.knownMinor, 1800);
  const scheduled = projectOne(new Date(+cutoff + 1));
  assert.equal(scheduled.scheduledMinor, 1800);
  assert.equal(scheduled.knownMinor, 1800);
  const ambiguous = projectOne(cutoff, [occurrence, { ...occurrence }]);
  assert.equal(ambiguous.actualMinor, 1800);
  assert.equal(ambiguous.knownMinor, null);
  assert.equal(ambiguous.projectedMinor, null);
  assert.equal(occurrence.remainingMinor, 1800);
});
