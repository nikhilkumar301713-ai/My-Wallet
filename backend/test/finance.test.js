import test from "node:test";
import assert from "node:assert/strict";
import { billDates, predictBills } from "../services/bills.js";
import { normalizePayment, paymentApps } from "../services/payments.js";
import { statementRange, summarize } from "../services/statements.js";
import { statementCsv, statementPdf } from "../services/statementExport.js";
import { dateKey, dateStart } from "../utils/ledger.js";

test("statement periods, inclusive dates and Asia/Kolkata rollover", () => {
  const anchor = "2024-02-29";
  const results = {
    daily: ["2024-02-29", "2024-02-29"],
    weekly: ["2024-02-26", "2024-03-03"],
    monthly: ["2024-02-01", "2024-02-29"],
    quarterly: ["2024-01-01", "2024-03-31"],
    yearly: ["2024-01-01", "2024-12-31"],
  };
  for (const [period, [start, end]] of Object.entries(results)) {
    assert.deepEqual(statementRange({ period, anchor }), { period, start, end });
  }
  assert.deepEqual(statementRange({ period: "custom", start: anchor, end: anchor }),
    { period: "custom", start: anchor, end: anchor });
  assert.throws(() => statementRange({ period: "custom", start: "2024-02-30", end: anchor }));
  assert.equal(dateStart(anchor).toISOString(), "2024-02-28T18:30:00.000Z");
  assert.equal(dateKey("2024-02-29T18:29:59.999Z"), anchor);
  assert.equal(dateKey("2024-02-29T18:30:00Z"), "2024-03-01");
});

test("returns calendar dates for each supported recurrence with an end-of-month anchor", () => {
  const startDue = "2024-01-31";
  const from = "2024-01-01";
  const through = "2025-02-01";
  function dates(recurrence, end = through, customDays) {
    return [...billDates({ startDue, recurrence, customDays }, from, end)];
  }
  assert.deepEqual(dates("once"), [startDue]);
  assert.deepEqual(dates("weekly", "2024-02-14"), [startDue, "2024-02-07", "2024-02-14"]);
  assert.deepEqual(dates("monthly", "2024-03-31"), [startDue, "2024-02-29", "2024-03-31"]);
  assert.deepEqual(dates("quarterly", "2024-08-01"), [startDue, "2024-04-30", "2024-07-31"]);
  assert.deepEqual(dates("annual"), [startDue, "2025-01-31"]);
  assert.deepEqual(dates("custom", "2024-03-01", 10), [startDue, "2024-02-10", "2024-02-20", "2024-03-01"]);
});

test("recurrence requires multiple observations and uses a robust amount estimate", () => {
  const rows = ["2024-01-30", "2024-02-29", "2024-03-30"].map((date, i) =>
    ({ date, merchant: "Example ISP", currency: "INR", amountMinor: [49900, 49900, 89900][i], type: "expense" }));
  assert.deepEqual(predictBills(rows.slice(0, 2), "2024-04-01"), []);
  const [item] = predictBills(rows, "2024-04-01");
  assert.equal(item.expectedMinor, 49900);
  assert.equal(item.startDue, "2024-04-30");
  assert.equal(item.recurrence, "monthly");
  assert.ok(item.confidence > 50);
});

test("payment identity distinguishes separate no-reference payments and separates simulations", () => {
  const defaultEvent = { eventId: "synthetic-event-0001", packageName: Object.keys(paymentApps)[0],
    status: "successful", observedAt: Date.now(), amountMinor: 25000 };
  const first = normalizePayment(defaultEvent);
  assert.equal(first.ingestionKey, normalizePayment(defaultEvent).ingestionKey);
  assert.notEqual(first.ingestionKey, normalizePayment({ ...defaultEvent, eventId: "synthetic-event-0002" }).ingestionKey);
  assert.notEqual(first.ingestionKey, normalizePayment(defaultEvent, true).ingestionKey);
  const referenced = { ...defaultEvent, reference: "123456789012" };
  assert.equal(normalizePayment(referenced).ingestionKey,
    normalizePayment({ ...referenced, packageName: Object.keys(paymentApps)[1] }).ingestionKey);
  assert.throws(() => normalizePayment({ ...defaultEvent, packageName: "__proto__" }));
  assert.throws(() => normalizePayment({ ...defaultEvent, amountMinor: 150.5 }));
});

test("statement sums currencies separately, exports valid PDF and escapes CSV cells", async () => {
  const range = statementRange({ anchor: "2024-01-15" });
  const common = { date: "2024-01-15", category: "Dining", categoryId: "1", type: "expense",
    note: '=HYPERLINK("a","b")\nmultiline', status: "recorded", source: "manual" };
  const transactions = [{ ...common, currency: "INR", amountMinor: 15005, paymentApp: "PhonePe" },
    { ...common, currency: "USD", amountMinor: 75 }, { ...common, type: "income", currency: "INR", amountMinor: 22000 }];
  const budgets = [{ year: 2024, month: 1, category: { _id: "1", name: "Dining" }, limitAmount: 100, currency: "INR" }];
  const statement = { range, ...summarize(transactions, budgets, range, "INR", []), transactions };
  assert.equal(statement.totals[0].savingsMinor, 6995);
  assert.equal(statement.totals[1].savingsMinor, -75);
  assert.equal(statement.performance[0].actualMinor, 15005);
  assert.match(statementCsv(statement), /"'=HYPERLINK\(""a"",""b""\)\nmultiline"/);
  assert.equal((await statementPdf(statement)).subarray(0, 4).toString(), "%PDF");
});
