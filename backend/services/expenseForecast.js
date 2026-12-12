import Transaction from "../models/transactionModel.js";
import { Bill } from "../models/billModel.js";
import { forecastBills } from "./bills.js";
import { DAY, dateKey, dateStart, eligibleLedgerPayments, normalizeMerchant, plusDays, toMinor } from "../utils/ledger.js";

const historyDays = 84;
const horizon = 30;

export async function predictExpenses(user, today = dateKey(), asOf = new Date()) {
  const start = plusDays(today, -historyDays);
  const [scheduled, definitions, history] = await Promise.all([
    forecastBills(user, today, plusDays(today, horizon - 1), asOf),
    Bill.find({ user, archivedAt: null, recurrence: { $ne: "once" } }).select("merchantKey currency").lean(),
    Transaction.find({ user, type: "expense", ...eligibleLedgerPayments(), billOccurrence: null,
      date: { $gte: dateStart(start), $lt: dateStart(today), $lte: asOf } })
      .select("amount amountMinor currency date merchant note").lean(),
  ]);
  const known = new Set(definitions.filter((row) => row.merchantKey)
    .map((row) => row.currency + "/" + row.merchantKey));
  const historyByCurrency = new Map();
  for (const item of history) {
    const currency = item.currency || "USD";
    if (known.has(currency + "/" + normalizeMerchant(item.merchant || item.note))) continue;
    const buckets = historyByCurrency.get(currency) || Array(12).fill(0);
    const week = Math.floor((+dateStart(dateKey(item.date)) - +dateStart(start)) / (DAY * 7));
    buckets[week] += item.amountMinor ?? toMinor(item.amount, currency);
    historyByCurrency.set(currency, buckets);
  }
  const currencies = new Set([...historyByCurrency.keys(), ...scheduled.forecasts.map((row) => row.currency)]);
  const expenseForecast = [...currencies].sort().map((currency) => {
    const weeks = historyByCurrency.get(currency) || [];
    const observedWeeks = weeks.filter((value) => value > 0).length;
    const variableMinor = observedWeeks < 4 ? null :
      Math.round(weeks.reduce((sum, value) => sum + value, 0) * horizon / historyDays);
    const billsMinor = scheduled.forecasts.find((row) => row.currency === currency)?.remainingMinor ?? 0;
    return { currency, variableMinor, billsMinor, totalMinor: (variableMinor ?? 0) + billsMinor,
      observedWeeks, horizonDays: horizon };
  });
  return { expenseForecast, scheduled: scheduled.forecasts };
}
