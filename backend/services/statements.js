import Transaction from "../models/transactionModel.js";
import Budget from "../models/budgetModel.js";
import { addMonths, forecastBills } from "./bills.js";
import { completedLedger, dateKey, httpError, isDay, plusDays, toMinor } from "../utils/ledger.js";

export const periodNames = ["daily", "weekly", "monthly", "quarterly", "yearly", "custom"];
export const statementDisclaimer = "Personal wallet records only. This statement is not issued or verified by a bank.";
export function statementRange(query = {}) {
  const period = query.period ?? "monthly";
  const anchor = query.anchor ?? dateKey();
  if (!periodNames.includes(period) || !isDay(anchor)) throw httpError(400, "Invalid statement period or date.");
  if (period === "custom") {
    if (!isDay(query.start) || !isDay(query.end) || query.start > query.end) {
      throw httpError(400, "Provide a valid inclusive custom start and end date.");
    }
    return { period, start: query.start, end: query.end };
  }
  const month = anchor.slice(0, 7) + "-01";
  let start = anchor;
  let end = anchor;
  if (period === "weekly") {
    start = plusDays(anchor, -((new Date(anchor).getUTCDay() + 6) % 7));
    end = plusDays(start, 6);
  }
  if (["monthly", "quarterly", "yearly"].includes(period)) {
    const offset = Number(month.slice(5, 7)) - 1;
    start = period === "monthly" ? month : addMonths(month, -(period === "quarterly" ? offset % 3 : offset));
    end = plusDays(addMonths(start, { monthly: 1, quarterly: 3, yearly: 12 }[period]), -1);
  }
  return { period, start, end };
}

const median = (values) => values.slice().sort((a, b) => a - b)[Math.floor(values.length / 2)];
const accumulate = (map, label, amountMinor) => map.set(label, (map.get(label) || 0) + amountMinor);
const breakdown = (map) => [...map].map(([label, amountMinor]) => ({ label, amountMinor }))
  .sort((a, b) => b.amountMinor - a.amountMinor || a.label.localeCompare(b.label));

export function summarize(transactions, budgets, range, budgetCurrency, billForecast) {
  const currencies = new Map();
  const actualByBudget = new Map();
  for (const tx of transactions) {
    const unit = currencies.get(tx.currency) || { currency: tx.currency, incomeMinor: 0, expenseMinor: 0,
      categories: new Map(), apps: new Map() };
    if (tx.type === "income") unit.incomeMinor += tx.amountMinor;
    if (tx.type === "expense") {
      unit.expenseMinor += tx.amountMinor;
      accumulate(unit.categories, tx.category, tx.amountMinor);
      accumulate(unit.apps, tx.paymentApp || "Manual / other", tx.amountMinor);
      accumulate(actualByBudget, tx.date.slice(0, 7) + "/" + tx.categoryId + "/" + tx.currency, tx.amountMinor);
    }
    currencies.set(tx.currency, unit);
  }
  const totals = [...currencies.values()].sort((a, b) => a.currency.localeCompare(b.currency)).map((row) => ({
    currency: row.currency, incomeMinor: row.incomeMinor, expenseMinor: row.expenseMinor,
    savingsMinor: row.incomeMinor - row.expenseMinor, categories: breakdown(row.categories), apps: breakdown(row.apps),
  }));
  const firstMonth = range.start.slice(0, 7);
  const lastMonth = range.end.slice(0, 7);
  const performance = budgets.map((budget) => {
    const month = budget.year + "-" + String(budget.month).padStart(2, "0");
    const currency = budget.currency || budgetCurrency;
    const actualMinor = actualByBudget.get(month + "/" + (budget.category?._id || "") + "/" + currency) || 0;
    const limitMinor = toMinor(budget.limitAmount, currency);
    return { month, category: budget.category?.name || "Archived category", currency, limitMinor, actualMinor,
      remainingMinor: limitMinor - actualMinor };
  }).filter((row) => row.month >= firstMonth && row.month <= lastMonth);
  const insights = totals.flatMap((row) => {
    const largest = row.categories[0];
    const concentration = largest && row.expenseMinor > 0 ?
      Math.round(100 * largest.amountMinor / row.expenseMinor) : 0;
    const insights = [];
    if (largest) insights.push(row.currency + " spending was concentrated in " + largest.label +
      " (" + concentration + "% of recorded expenses).");
    const samples = transactions.filter((tx) => tx.currency === row.currency && tx.type === "expense");
    if (samples.length >= 6) {
      const center = median(samples.map((tx) => tx.amountMinor));
      const deviation = median(samples.map((tx) => Math.abs(tx.amountMinor - center)));
      const unusual = samples.filter((tx) => tx.amountMinor > Math.max(3 * center, center + 4 * deviation));
      if (unusual.length) insights.push(unusual.length + " " + row.currency +
        " expense(s) were unusually large relative to typical payments in this range.");
    }
    if (row.expenseMinor > row.incomeMinor) insights.push(row.currency + " recorded expenses exceeded recorded income.");
    return insights;
  });
  const exceeded = performance.filter((row) => row.remainingMinor < 0).length;
  if (exceeded) insights.push(exceeded + " category budget(s) exceeded their full monthly limit within this range.");
  if (!totals.length) insights.push("Add transactions to generate spending-pattern insights.");
  return { totals, performance, insights, bills: billForecast, transactionCount: transactions.length };
}

export async function readStatementTransactions(user, range, asOf, { limit, details = true } = {}) {
  const fields = "date type currency amount amountMinor category paymentApp paymentMethod source paymentStatus merchant";
  const lookup = Transaction.find({ user, ...completedLedger(asOf, range) })
    .select(fields + (details ? " reference note" : ""))
    .populate({ path: "category", match: { user }, select: "name" }).sort({ date: -1, _id: -1 });
  if (limit) lookup.limit(limit + 1).maxTimeMS(5000);
  const records = await lookup.lean();
  if (limit && records.length > limit) throw httpError(422, "Too many transactions for this range. Ask about a shorter period.");
  return records.map((tx) => ({
    id: String(tx._id), date: dateKey(tx.date), timestamp: tx.date.toISOString(), currency: tx.currency || "USD",
    type: tx.type, amountMinor: tx.amountMinor ?? toMinor(tx.amount, tx.currency || "USD"),
    category: tx.category?.name || "Uncategorized", categoryId: String(tx.category?._id || ""),
    paymentApp: tx.paymentApp || "", paymentMethod: tx.paymentMethod || "", source: tx.source || "manual",
    status: tx.paymentStatus || "recorded", merchant: tx.merchant || "", reference: tx.reference || "", note: tx.note || "",
  }));
}

export async function buildStatement(user, range, asOf = new Date(), currency) {
  const [transactions, budgets, bills] = await Promise.all([
    readStatementTransactions(user._id, range, asOf),
    Budget.find({ user: user._id, $expr: { $and: [
      { $gte: [{ $add: [{ $multiply: ["$year", 100] }, "$month"] }, Number(range.start.slice(0, 7).replace("-", ""))] },
      { $lte: [{ $add: [{ $multiply: ["$year", 100] }, "$month"] }, Number(range.end.slice(0, 7).replace("-", ""))] },
    ] } }).populate({ path: "category", match: { user: user._id }, select: "name" }).sort({ year: 1, month: 1 }).lean(),
    forecastBills(user._id, range.start, range.end, asOf),
  ]);
  const billForecast = bills.rows.map((row) => ({ name: row.definition.name, category: row.definition.category,
    date: row.due, status: row.status, currency: row.currency, expectedMinor: row.expectedMinor,
    paidMinor: row.paidMinor, remainingMinor: row.remainingMinor }));
  const budgetCurrency = user.currency || "USD";
  const availableCurrencies = [...new Set([
    ...transactions.map((row) => row.currency),
    ...budgets.map((row) => row.currency || budgetCurrency),
    ...billForecast.map((row) => row.currency),
  ])].sort();
  const selectedTransactions = currency ? transactions.filter((row) => row.currency === currency) : transactions;
  const selectedBudgets = currency ? budgets.filter((row) => (row.currency || budgetCurrency) === currency) : budgets;
  const selectedBills = currency ? billForecast.filter((row) => row.currency === currency) : billForecast;
  const summary = summarize(selectedTransactions, selectedBudgets, range, budgetCurrency, selectedBills);
  if (currency && !summary.totals.length) {
    summary.totals.push({ currency, incomeMinor: 0, expenseMinor: 0, savingsMinor: 0, categories: [], apps: [] });
  }
  return { range, availableCurrencies, ...summary, transactions: selectedTransactions };
}
