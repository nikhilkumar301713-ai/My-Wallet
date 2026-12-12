import mongoose from "mongoose";
import { withBillWrite } from "./billWrites.js";
import { Bill, Occurrence, billCategories, intervals } from "../models/billModel.js";
import Transaction from "../models/transactionModel.js";
import { CURRENCIES, DAY, completedLedger, dateKey, eligibleLedgerPayments, httpError, incompletePaymentStatuses, isDay, normalizeMerchant, plusDays, toMinor } from "../utils/ledger.js";

const monthSteps = { monthly: 1, quarterly: 3, annual: 12 };

export function addMonths(day, months) {
  const [year, month, anchor] = day.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(anchor, lastDay))).toISOString().slice(0, 10);
}

export function* billDates(bill, from, through) {
  const { startDue, recurrence, customDays } = bill;
  if (recurrence === "once") {
    if (startDue >= from && startDue <= through) yield startDue;
    return;
  }
  const stepDays = recurrence === "weekly" ? 7 : customDays;
  const stepMonths = monthSteps[recurrence];
  const monthDelta = (Number(from.slice(0, 4)) - Number(startDue.slice(0, 4))) * 12 +
    Number(from.slice(5, 7)) - Number(startDue.slice(5, 7));
  let n = Math.max(0, Math.floor(stepMonths ? monthDelta / stepMonths :
    (+new Date(from) - +new Date(startDue)) / (DAY * stepDays)));
  while (true) {
    const due = stepMonths ? addMonths(startDue, n * stepMonths) : plusDays(startDue, n * stepDays);
    if (due > through) return;
    if (due >= from) yield due;
    n++;
  }
}

export function billInput(body) {
  const { name, merchant = "", category, currency, expectedMinor, startDue, recurrence, customDays, reminderOffsets = [] } = body;
  if (typeof name !== "string" || !name.trim() || name.length > 100 || typeof merchant !== "string" ||
    merchant.length > 100 || !billCategories.includes(category) || !CURRENCIES.includes(currency) ||
    !Number.isSafeInteger(expectedMinor) || expectedMinor < 1 || expectedMinor > 100_000_000_000 ||
    !isDay(startDue) || !intervals.includes(recurrence) ||
    (recurrence === "custom" && (!Number.isInteger(customDays) || customDays < 1 || customDays > 3650)) ||
    !Array.isArray(reminderOffsets) || reminderOffsets.length > 20 ||
    !reminderOffsets.every((n) => Number.isInteger(n) && n >= -60 && n <= 60)) {
    throw httpError(400, "Provide valid bill details, amount and reminder offsets between -60 and 60 days.");
  }
  return { name: name.trim(), merchant: merchant.trim(), merchantKey: normalizeMerchant(merchant),
    category, currency, expectedMinor, startDue, recurrence, customDays: recurrence === "custom" ? customDays : null,
    identity: JSON.stringify([normalizeMerchant(name), normalizeMerchant(merchant), currency, startDue, recurrence,
      recurrence === "custom" ? customDays : 0]),
    reminderOffsets: [...new Set(reminderOffsets)].sort((a, b) => a - b) };
}

export async function billSchedule(user, from, through, { materialize = false, asOf = new Date() } = {}) {
  const [bills, stored] = await Promise.all([
    Bill.find({ user }).lean(),
    Occurrence.find({ user, due: { $gte: from, $lte: through }, voided: false }).lean(),
  ]);
  const byKey = new Map(stored.map((item) => [item.bill + "/" + item.due, item]));
  const pending = [];
  for (const bill of bills) {
    const archiveDay = bill.archivedAt && dateKey(bill.archivedAt);
    const lastDay = archiveDay && archiveDay <= through ? plusDays(archiveDay, -1) : through;
    for (const due of billDates(bill, from, lastDay)) {
      const key = bill._id + "/" + due;
      if (byKey.has(key)) continue;
      const item = { user, bill: bill._id, due, currency: bill.currency, expectedMinor: bill.expectedMinor, manualPaidMinor: 0 };
      byKey.set(key, item);
      pending.push({ updateOne: { filter: { bill: bill._id, due },
        update: { $setOnInsert: item, $set: { voided: false } }, upsert: true } });
    }
  }
  if (materialize && pending.length) {
    try { await Occurrence.bulkWrite(pending, { ordered: false }); }
    catch (error) { if (error.code !== 11000 || error.writeErrors?.some((item) => item.code !== 11000)) throw error; }
    return billSchedule(user, from, through, { asOf });
  }
  const billsById = new Map(bills.map((bill) => [String(bill._id), bill]));
  const storedById = new Map(stored.map((row) => [String(row._id), row]));
  const linked = await Transaction.find({ user, ...eligibleLedgerPayments(), type: "expense",
    billOccurrence: { $in: stored.map((row) => row._id) } }).select("billOccurrence amount amountMinor currency date").lean();
  const payments = new Map();
  for (const tx of linked) {
    const key = String(tx.billOccurrence);
    const currency = tx.currency || "USD";
    if (storedById.get(key)?.currency !== currency) continue;
    const amount = tx.amountMinor ?? toMinor(tx.amount, currency);
    const total = payments.get(key) ?? { completed: 0, scheduled: 0 };
    if (tx.date <= asOf) total.completed += amount;
    else total.scheduled += amount;
    payments.set(key, total);
  }
  const today = dateKey(asOf);
  return [...byKey.values()].filter((row) => billsById.has(String(row.bill))).map((row) => {
    const linked = payments.get(String(row._id));
    const paidMinor = row.manualPaidMinor + (linked?.completed ?? 0);
    const scheduledMinor = linked?.scheduled ?? 0;
    const remainingMinor = Math.max(0, row.expectedMinor - paidMinor);
    const overdue = remainingMinor > 0 && row.due < today;
    const status = remainingMinor === 0 ? "paid" : paidMinor > 0 ? "partially paid" : overdue ? "overdue" : "unpaid";
    return { ...row, definition: billsById.get(String(row.bill)), paidMinor, scheduledMinor, remainingMinor, overdue, status };
  }).filter((row) => !row.definition.archivedAt || row.due < dateKey(row.definition.archivedAt) ||
    row.paidMinor > 0 || row.scheduledMinor > 0)
    .sort((a, b) => a.due.localeCompare(b.due) || a.definition.name.localeCompare(b.definition.name));
}

export async function paymentCandidates(tx) {
  if (!tx.merchant || tx.type !== "expense" || tx.source === "simulation" ||
    incompletePaymentStatuses.includes(tx.paymentStatus)) return [];
  const merchant = normalizeMerchant(tx.merchant);
  const day = dateKey(tx.date);
  const amount = tx.amountMinor ?? toMinor(tx.amount, tx.currency || "USD");
  const rows = await billSchedule(tx.user, plusDays(day, -10), plusDays(day, 10), { materialize: true });
  return rows.filter((row) => !row.definition.archivedAt && row.definition.merchantKey === merchant && row.currency === tx.currency &&
    amount <= row.remainingMinor - row.scheduledMinor);
}

export async function autoMatch(tx) {
  if (!tx?._id || tx.billOccurrence || !["notification", "widget"].includes(tx.source)) return;
  return withBillWrite(tx.user, async () => {
    const candidates = await paymentCandidates(tx);
    if (candidates.length !== 1 || candidates[0].remainingMinor - candidates[0].scheduledMinor !== tx.amountMinor) return;
    try {
      await Transaction.updateOne({ _id: tx._id, user: tx.user, billOccurrence: null },
        { $set: { billOccurrence: candidates[0]._id, autoBillSlot: candidates[0]._id } });
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
  });
}

const median = (items) => [...items].sort((a, b) => a - b)[Math.floor(items.length / 2)];
const patterns = [
  { recurrence: "weekly", days: 7, tolerance: 2 },
  { recurrence: "monthly", days: 30, tolerance: 4 },
  { recurrence: "quarterly", days: 91, tolerance: 8 },
  { recurrence: "annual", days: 365, tolerance: 20 },
];

export function predictBills(transactions, today = dateKey()) {
  const groups = new Map();
  for (const tx of transactions) {
    const merchant = normalizeMerchant(tx.merchant || tx.note);
    if (!merchant || tx.source === "simulation" || tx.type !== "expense") continue;
    const currency = tx.currency || "USD";
    const key = currency + "/" + merchant;
    const group = groups.get(key) || [];
    group.push({ day: dateKey(tx.date), merchant: tx.merchant || tx.note, currency,
      amount: tx.amountMinor ?? toMinor(tx.amount, currency) });
    groups.set(key, group);
  }
  const predictions = [];
  for (const [key, values] of groups) {
    const rows = [...new Map(values.sort((a, b) => a.day.localeCompare(b.day)).map((row) => [row.day, row])).values()].slice(-7);
    if (rows.length < 3) continue;
    const gaps = rows.slice(1).map((row, i) => (+new Date(row.day) - +new Date(rows[i].day)) / DAY);
    const pattern = patterns.find(({ days, tolerance }) => gaps.every((gap) => Math.abs(gap - days) <= tolerance));
    if (!pattern) continue;
    const last = rows.at(-1);
    const next = pattern.recurrence === "weekly" ? plusDays(last.day, 7) :
      addMonths(last.day, monthSteps[pattern.recurrence]);
    if (next < plusDays(today, -pattern.tolerance)) continue;
    const expectedMinor = median(rows.map((row) => row.amount));
    if (expectedMinor <= 0) continue;
    const drift = median(rows.map((row) => Math.abs(row.amount - expectedMinor))) / expectedMinor;
    const confidence = Math.round(Math.max(35, Math.min(98, 64 + gaps.length * 6 -
      median(gaps.map((gap) => Math.abs(gap - pattern.days))) * 2 - Math.min(drift * 40, 30))));
    predictions.push({ key, name: last.merchant.slice(0, 100), merchant: last.merchant.slice(0, 100),
      currency: last.currency, expectedMinor, startDue: next, recurrence: pattern.recurrence,
      confidence, observations: rows.length });
  }
  return predictions.sort((a, b) => b.confidence - a.confidence);
}

export async function getPredictions(user) {
  const asOf = new Date();
  const today = dateKey(asOf);
  const [bills, transactions] = await Promise.all([
    Bill.find({ user, archivedAt: null }).select("predictionKey merchantKey currency recurrence").lean(),
    Transaction.find({ user, type: "expense", ...completedLedger(asOf, { start: plusDays(today, -800), end: today }) })
      .select("type merchant note currency amount amountMinor date").lean(),
  ]);
  return predictBills(transactions, today).filter((p) => !bills.some((bill) => bill.predictionKey === p.key ||
    (bill.currency + "/" + bill.merchantKey === p.key && bill.recurrence === p.recurrence)));
}

export function requireId(id) {
  if (!mongoose.isObjectIdOrHexString(id)) throw httpError(400, "Invalid record identifier.");
  return id;
}

export async function forecastBills(user, from, through, asOf = new Date()) {
  const rows = await billSchedule(user, from, through, { asOf });
  const forecasts = new Map();
  const subscriptions = new Map();
  for (const row of rows) {
    if (row.definition.archivedAt) continue;
    const item = forecasts.get(row.currency) || { currency: row.currency, remainingMinor: 0, byCategory: {} };
    item.remainingMinor += row.remainingMinor;
    item.byCategory[row.definition.category] = (item.byCategory[row.definition.category] || 0) + row.remainingMinor;
    forecasts.set(row.currency, item);
    if (row.definition.category === "Subscription") {
      subscriptions.set(row.currency, (subscriptions.get(row.currency) ?? 0) + row.expectedMinor);
    }
  }
  return { rows, forecasts: [...forecasts.values()],
    subscriptions: [...subscriptions].map(([currency, expectedMinor]) => ({ currency, expectedMinor })) };
}
