import { Bill } from "../models/billModel.js";
import Budget from "../models/budgetModel.js";
import Category from "../models/categoryModel.js";
import SpendingReview from "../models/spendingReviewModel.js";
import Transaction from "../models/transactionModel.js";
import { addMonths, billSchedule } from "./bills.js";
import { budgetRisk, detectUnusual, modelLabels, project, selectModel } from "./spendingModels.js";
import { DAY, dateKey, dateStart, eligibleLedgerPayments, httpError, normalizeMerchant, plusDays, toMinor } from "../utils/ledger.js";

const forecastDays = 30;
const historyDays = 168;
const unassigned = "unassigned";
const billCategoryNames = new Map([
  ["Electricity", "Bills & Utilities"], ["Water", "Bills & Utilities"], ["Internet", "Bills & Utilities"],
  ["Mobile recharge", "Bills & Utilities"], ["Subscription", "Subscriptions"],
]);

function safeSum(values) {
  let total = 0;
  for (const value of values) total += value;
  return Number.isSafeInteger(total) ? total : null;
}

function observedHistory(values) {
  const first = values.findIndex((amount) => amount > 0);
  return first < 0 ? [] : values.slice(first);
}

function daily() {
  return { actualMinor: 0, recordedBillsMinor: 0, scheduledMinor: 0, scheduledVariableMinor: 0,
    recurringMinor: 0, otherBillMinor: 0, predictedMinor: 0 };
}

function summarize(days, forecastAvailable, ambiguous) {
  const actualMinor = safeSum(days.map((day) => day.actualMinor));
  const recordedBillsMinor = safeSum(days.map((day) => day.recordedBillsMinor));
  const recurringMinor = safeSum(days.map((day) => day.recurringMinor));
  const otherBillMinor = safeSum(days.map((day) => day.otherBillMinor));
  const scheduledMinor = safeSum(days.map((day) => day.scheduledMinor));
  const known = [actualMinor, scheduledMinor, recurringMinor, otherBillMinor];
  const knownMinor = ambiguous || known.includes(null) ? null : safeSum(known);
  const predictedMinor = forecastAvailable ? safeSum(days.map((day) => day.predictedMinor)) : null;
  const projectedMinor = knownMinor === null || predictedMinor === null ? null : safeSum([knownMinor, predictedMinor]);
  return { actualMinor, recordedBillsMinor, recurringMinor, otherBillMinor, scheduledMinor, knownMinor, predictedMinor, projectedMinor };
}

function summarizeUpcoming(days, todayIndex, horizon, forecastAvailable, ambiguous) {
  const [today, ...rest] = days.slice(todayIndex, todayIndex + horizon);
  return summarize([{ ...today, actualMinor: 0, recordedBillsMinor: 0 }, ...rest], forecastAvailable, ambiguous);
}

export function buildSpendingProjections({ transactions, occurrences, definitions = [], categories, budgets, preferredCurrency, asOf }) {
  const today = dateKey(asOf);
  const monthStart = today.slice(0, 7) + "-01";
  const lastMonthDay = plusDays(addMonths(monthStart, 1), -1);
  const monthDays = Math.round((+dateStart(lastMonthDay) - +dateStart(today)) / DAY) + 1;
  const start = plusDays(today, -historyDays);
  const indexFor = (day) => Math.round((+dateStart(day) - +dateStart(start)) / DAY);
  const length = historyDays + Math.max(forecastDays, monthDays);
  const monthIndex = indexFor(monthStart);
  const categoriesById = new Map(categories.map((row) => [String(row._id), row.name]));
  const categoriesByName = new Map(categories.map((row) => [normalizeMerchant(row.name), String(row._id)]));
  const currencies = new Map();
  const recurringByKey = new Map();
  for (const row of definitions) {
    if (!row.merchantKey) continue;
    const key = row.currency + "/" + row.merchantKey + "/" + row.expectedMinor;
    const createdAt = row.createdAt ? +new Date(row.createdAt) : 0;
    if (!recurringByKey.has(key) || createdAt < recurringByKey.get(key)) recurringByKey.set(key, createdAt);
  }
  function bucket(currency, category) {
    if (!currencies.has(currency)) currencies.set(currency, new Map());
    const groups = currencies.get(currency);
    if (!groups.has(category)) groups.set(category, Array.from({ length }, daily));
    return groups.get(category);
  }

  const unlinkedTransactions = [];
  for (const tx of transactions) {
    const currency = tx.currency || "USD";
    const amount = tx.amountMinor ?? toMinor(tx.amount, currency);
    if (!Number.isSafeInteger(amount) || amount <= 0) continue;
    const timestamp = +new Date(tx.date);
    const completed = timestamp <= +asOf;
    const index = indexFor(dateKey(timestamp));
    if (index < 0 || index >= length) continue;
    const category = categoriesById.has(String(tx.category)) ? String(tx.category) : unassigned;
    const day = bucket(currency, category)[index];
    const key = currency + "/" + normalizeMerchant(tx.merchant || tx.note);
    const inferredBill = recurringByKey.get(key + "/" + amount) <= timestamp;
    const bill = Boolean(tx.billOccurrence) || inferredBill;
    if (completed) {
      day.actualMinor += amount;
      if (bill) day.recordedBillsMinor += amount;
    } else {
      day.scheduledMinor += amount;
      if (!bill) day.scheduledVariableMinor += amount;
    }
    if (!tx.billOccurrence && index >= monthIndex) {
      unlinkedTransactions.push({ amount, currency, key, index, day, inferredBill, completed });
    }
  }
  const reserves = occurrences.filter((row) => row.remainingMinor > 0 && !row.definition.archivedAt)
    .map((row) => ({ row, openMinor: Math.max(0, row.remainingMinor - (row.scheduledMinor || 0)) }));
  const ambiguousCurrencies = new Set();
  // Cover an outstanding bill with an unlinked ledger entry only when there is one exact match.
  for (const tx of unlinkedTransactions) {
    const matches = reserves.filter(({ row, openMinor }) => openMinor === tx.amount && row.definition.merchantKey &&
      tx.key === row.currency + "/" + row.definition.merchantKey && Math.abs(tx.index - indexFor(row.due)) <= 10);
    if (matches.length > 1) ambiguousCurrencies.add(tx.currency);
    if (matches.length === 1) {
      matches[0].openMinor = 0;
      if (tx.completed && !tx.inferredBill) tx.day.recordedBillsMinor += tx.amount;
      if (!tx.completed && !tx.inferredBill) tx.day.scheduledVariableMinor -= tx.amount;
    }
  }
  for (const { row, openMinor } of reserves) {
    if (!openMinor) continue;
    const categoryName = billCategoryNames.get(row.definition.category) || row.definition.category;
    const category = categoriesByName.get(normalizeMerchant(categoryName)) || unassigned;
    const day = bucket(row.currency, category)[Math.max(historyDays, indexFor(row.due))];
    if (!day) continue;
    if (row.definition.recurrence === "once") day.otherBillMinor += openMinor;
    else day.recurringMinor += openMinor;
  }
  for (const budget of budgets) bucket(budget.currency || preferredCurrency, String(budget.category));

  const projections = [];
  const risks = [];
  for (const [currency, groups] of currencies) {
    const ambiguous = ambiguousCurrencies.has(currency);
    const wallet = Array.from({ length }, daily);
    const profiles = [];
    const sparseHistory = Array(historyDays).fill(0);
    const sparseGroups = [];
    let sparseObserved = false;
    let fitted = false;
    for (const [category, days] of groups) {
      const history = days.slice(0, historyDays).map((day) => day.actualMinor - day.recordedBillsMinor);
      const samples = observedHistory(history);
      const method = samples.every(Number.isSafeInteger) ? selectModel(samples) : null;
      if (method) {
        fitted = true;
        const forecast = project(method, samples, length - historyDays);
        // Leave the partially observed day alone. Forecast complete days beginning tomorrow.
        for (let index = historyDays + 1; index < length; index++) {
          days[index].predictedMinor = Math.max(0, forecast[index - historyDays] - days[index].scheduledVariableMinor);
        }
      } else {
        sparseGroups.push(days);
        for (let index = 0; index < historyDays; index++) sparseHistory[index] += history[index];
        sparseObserved ||= history.some((amount) => amount > 0);
      }
      const currentMonth = summarize(days.slice(monthIndex, historyDays + monthDays), Boolean(method) || monthDays === 1, ambiguous);
      profiles.push({ category, name: categoriesById.get(category) || "Unassigned", model: modelLabels[method] || null,
        month: currentMonth, next7: summarizeUpcoming(days, historyDays, 7, Boolean(method), ambiguous),
        next30: summarizeUpcoming(days, historyDays, forecastDays, Boolean(method), ambiguous) });
      for (let index = 0; index < length; index++) {
        for (const key of Object.keys(wallet[index])) wallet[index][key] += days[index][key];
      }
    }
    const pooledHistory = observedHistory(sparseHistory);
    const pooled = pooledHistory.every(Number.isSafeInteger) ? selectModel(pooledHistory) : null;
    if (pooled) {
      const estimates = project(pooled, pooledHistory, length - historyDays);
      for (let index = historyDays + 1; index < length; index++) {
        const scheduled = sparseGroups.reduce((total, days) => total + days[index].scheduledVariableMinor, 0);
        wallet[index].predictedMinor += Math.max(0, estimates[index - historyDays] - scheduled);
      }
    }
    const forecastAvailable = fitted || Boolean(pooled);
    projections.push({ currency, ambiguous, forecastAvailable, partial: forecastAvailable && sparseObserved && !pooled,
      month: summarize(wallet.slice(monthIndex, historyDays + monthDays), forecastAvailable || monthDays === 1, ambiguous),
      next7: summarizeUpcoming(wallet, historyDays, 7, forecastAvailable, ambiguous),
      next30: summarizeUpcoming(wallet, historyDays, forecastDays, forecastAvailable, ambiguous),
      categories: profiles.filter((row) => row.month.actualMinor || row.month.knownMinor || row.next30.knownMinor || row.model),
      chart: wallet.slice(historyDays - 29, historyDays + forecastDays).map((day, index) => {
        const offset = index - 29;
        const known = safeSum([day.scheduledMinor, day.recurringMinor, day.otherBillMinor]);
        return { date: plusDays(today, offset), actualMinor: offset <= 0 ? safeSum([day.actualMinor]) : null,
          scheduledMinor: offset >= 0 && !ambiguous ? known : null,
          predictedMinor: offset > 0 && forecastAvailable ? safeSum([day.predictedMinor]) : null };
      }) });
    for (const budget of budgets.filter((row) => (row.currency || preferredCurrency) === currency)) {
      const projection = profiles.find((item) => item.category === String(budget.category))?.month;
      if (!projection || (projection.knownMinor === null && !ambiguous)) continue;
      const limitMinor = toMinor(budget.limitAmount, currency);
      risks.push({ budget: String(budget._id), limitMinor, currency, ...projection,
        status: ambiguous && !(projection.actualMinor > limitMinor) ? "review-bills" :
          budgetRisk({ spentMinor: projection.actualMinor, ...projection }, limitMinor) });
    }
  }
  return { today, lastMonthDay, projections, risks };
}

export async function spendingIntelligence(user, preferredCurrency, asOf = new Date(), { limit } = {}) {
  const today = dateKey(asOf);
  const monthStart = today.slice(0, 7) + "-01";
  const through = plusDays(today, forecastDays - 1);
  const lastMonthDay = plusDays(addMonths(monthStart, 1), -1);
  const end = through > lastMonthDay ? through : lastMonthDay;
  const activity = Transaction.find({ user, type: "expense", ...eligibleLedgerPayments(),
    date: { $gte: dateStart(plusDays(today, -historyDays)), $lt: dateStart(plusDays(end, 1)) } })
    .select("date currency amount amountMinor merchant note category billOccurrence").sort({ date: 1, _id: 1 });
  if (limit) activity.limit(limit + 1).maxTimeMS(5000);
  const [transactions, occurrences, definitions, categories, budgets] = await Promise.all([
    activity.lean(),
    billSchedule(user, monthStart, end, { asOf }),
    Bill.find({ user, archivedAt: null, recurrence: { $ne: "once" } }).select("currency merchantKey expectedMinor createdAt").lean(),
    Category.find({ user, type: "expense" }).select("name").lean(),
    Budget.find({ user, year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) })
      .select("limitAmount currency category").lean(),
  ]);
  if (limit && transactions.length > limit) throw httpError(422, "The assistant cannot forecast safely for this volume of records. Open Spending Forecast.");
  const result = buildSpendingProjections({ transactions, occurrences, definitions, categories, budgets, preferredCurrency, asOf });
  const names = new Map(categories.map((row) => [String(row._id), row.name]));
  const eligible = transactions.filter((row) => row.date <= asOf).map((row) => {
    const currency = row.currency || "USD";
    return { id: String(row._id), category: String(row.category), currency, date: row.date, at: +row.date,
      merchant: row.merchant || "Expense", merchantKey: normalizeMerchant(row.merchant),
      amountMinor: row.amountMinor ?? toMinor(row.amount, currency) };
  }).filter((row) => Number.isSafeInteger(row.amountMinor) && row.amountMinor > 0);
  const detected = detectUnusual(eligible, +dateStart(plusDays(today, -29)));
  const reviewed = await SpendingReview.find({ user, transaction: { $in: detected.map((row) => row.id) } })
    .select("transaction").lean();
  const feedback = new Set(reviewed.map((row) => String(row.transaction)));
  const alerts = detected.filter((item) => !feedback.has(item.id)).reverse().slice(0, 30)
    .map(({ id, category, currency, date, merchant, amountMinor, reasons }) =>
      ({ id, category: names.get(category) || "Unassigned", currency, date, merchant, amountMinor, reasons }));
  return { ...result, alerts };
}
