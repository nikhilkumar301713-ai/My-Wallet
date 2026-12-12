import Budget from "../models/budgetModel.js";
import Transaction from "../models/transactionModel.js";
import { billSchedule } from "./bills.js";
import { spendingIntelligence } from "./spendingIntelligence.js";
import { readStatementTransactions, summarize } from "./statements.js";
import { CURRENCIES, DAY, dateKey, eligibleLedgerPayments, httpError, isDay, normalizeMerchant, toMinor } from "../utils/ledger.js";

const cap = 5000;
const cardLimit = 12;
const objectId = (value) => typeof value === "string" && /^[0-9a-f]{24}$/i.test(value);
const horizonKeys = ["month", "next7", "next30"];
const validateRange = (range, maxDays = 366) => range && Object.keys(range).every((key) => ["start", "end", "period"].includes(key)) &&
  (range.period === undefined || ["daily", "weekly", "monthly", "quarterly", "yearly", "custom"].includes(range.period)) &&
  isDay(range.start) && isDay(range.end) && range.start <= range.end && Date.parse(range.end) - Date.parse(range.start) <= maxDays * DAY;
const aggregateSafe = (value) => {
  if (!Number.isSafeInteger(value)) throw httpError(422, "The amount is too large to summarize safely.");
  return value;
};
const selectCurrency = (rows, currency) => currency ? rows.filter((row) => row.currency === currency) : rows;
const rowsFor = (ctx, range) => ctx.readRows(ctx.user._id, range, ctx.now, { limit: cap, details: false });
const source = (id, label, href, range, kind) => ({ id, label, href, range, kind });
const ledger = (range) => source("completed-ledger", "Recorded wallet statement", "/reports", range, "recorded");
const forecastSource = (range) => source("spending-intelligence", "Spending forecast", "/analytics", range, "forecast");
const actualExpenses = (rows) => rows.filter((row) => row.type === "expense");

function moneyRows(rows) {
  const totals = summarize(rows, [], { start: "1900-01-01", end: "2199-12-31" }, "INR", []).totals;
  return totals.map((row) => ({ currency: row.currency, amountMinor: aggregateSafe(row.expenseMinor),
    count: rows.filter((tx) => tx.currency === row.currency).length }));
}

function ranked(rows, key, count) {
  const sums = new Map();
  for (const tx of rows) {
    const label = key === "merchant" ? normalizeMerchant(tx.merchant) : tx.categoryId || tx.category;
    if (!label) continue;
    const id = tx.currency + "/" + label;
    const item = sums.get(id) || { currency: tx.currency, label: tx[key], amountMinor: 0, count: 0 };
    item.amountMinor = aggregateSafe(item.amountMinor + tx.amountMinor);
    item.count++;
    sums.set(id, item);
  }
  const byCurrency = new Map();
  for (const row of sums.values()) {
    if (!byCurrency.has(row.currency)) byCurrency.set(row.currency, []);
    byCurrency.get(row.currency).push(row);
  }
  return [...byCurrency.values()].flatMap((items) => items.sort((a, b) => b.amountMinor - a.amountMinor ||
    a.label.localeCompare(b.label)).slice(0, count));
}

const tools = {
  get_spending_summary: {
    fields: ["category", "merchant"],
    async run(ctx, p) {
      const rows = actualExpenses(selectCurrency(await rowsFor(ctx, p.range), p.currency))
        .filter((row) => (!p.category || row.categoryId === p.category) && (!p.merchant || normalizeMerchant(row.merchant) === p.merchant));
      return { rows: moneyRows(rows), sources: [ledger(p.range)], count: rows.length,
        scope: [p.category && ctx.categories.find((row) => String(row._id) === p.category)?.name, p.merchant].filter(Boolean).join(" · ") };
    },
  },
  compare_periods: {
    fields: ["prior", "category"],
    async run(ctx, p) {
      const [later, earlier] = await Promise.all([rowsFor(ctx, p.range), rowsFor(ctx, p.prior)]);
      const asExpenses = (rows) => actualExpenses(selectCurrency(rows, p.currency)).filter((row) => !p.category || row.categoryId === p.category);
      const current = asExpenses(later), previous = asExpenses(earlier);
      const currentTotals = new Map(moneyRows(current).map((row) => [row.currency, row.amountMinor]));
      const previousTotals = new Map(moneyRows(previous).map((row) => [row.currency, row.amountMinor]));
      const drivers = new Map();
      for (const [items, sign] of [[current, 1], [previous, -1]]) {
        for (const row of ranked(items, "category", cap)) {
          const key = row.currency + "/" + row.label;
          const entry = drivers.get(key) || { currency: row.currency, label: row.label, deltaMinor: 0 };
          entry.deltaMinor = aggregateSafe(entry.deltaMinor + row.amountMinor * sign);
          drivers.set(key, entry);
        }
      }
      const codes = [...new Set([...currentTotals.keys(), ...previousTotals.keys()])];
      const rows = codes.map((currency) => {
        const currentMinor = currentTotals.get(currency) || 0;
        const priorMinor = previousTotals.get(currency) || 0;
        const deltaMinor = aggregateSafe(currentMinor - priorMinor);
        return { currency, currentMinor, priorMinor, deltaMinor, drivers: [...drivers.values()]
          .filter((row) => row.currency === currency && (deltaMinor >= 0 ? row.deltaMinor > 0 : row.deltaMinor < 0))
          .sort((a, b) => Math.abs(b.deltaMinor) - Math.abs(a.deltaMinor)).slice(0, 2) };
      });
      return { rows, sources: [ledger(p.range), ledger(p.prior)], count: current.length + previous.length,
        scope: p.category ? ctx.categories.find((row) => String(row._id) === p.category)?.name : null };
    },
  },
  get_category_breakdown: { fields: ["count"], run: rankTool("category") },
  get_merchant_breakdown: { fields: ["count", "category"], run: rankTool("merchant") },
  get_budget_status: {
    fields: ["category", "forecast"],
    async run(ctx, p) {
      const [records, budgets] = await Promise.all([rowsFor(ctx, p.range), ctx.budgets(ctx.user._id, p)]);
      const matching = selectCurrency(budgets.map((row) => ({ ...row, currency: row.currency || ctx.user.currency || "USD" })), p.currency);
      const performance = summarize(records, matching, p.range, ctx.user.currency || "USD", []).performance;
      const sources = [source("category-budget", "Monthly category budget", "/budgets", p.range, "recorded"), ledger(p.range)];
      const forecast = p.forecast && matching.length ? await ctx.intelligence(ctx.user._id, ctx.user.currency || "USD", ctx.now, { limit: cap }).catch(() => null) : null;
      if (p.forecast) sources.push(forecastSource(p.range));
      const rows = performance.map((entry) => {
        const budget = matching.find((row) => row.currency === entry.currency);
        const risk = forecast?.risks.find((row) => row.budget === String(budget._id));
        return { ...entry, projectedMinor: risk?.projectedMinor ?? null, risk: risk?.status ?? null };
      });
      return { rows, sources, count: rows.length };
    },
  },
  get_upcoming_bills: {
    fields: [],
    async run(ctx, p) {
      const pending = selectCurrency(await ctx.bills(ctx.user._id, p.range.start, p.range.end, { asOf: ctx.now }), p.currency)
        .filter((row) => row.remainingMinor > 0 && !row.definition.archivedAt);
      return { count: pending.length, rows: pending.slice(0, cardLimit).map((row) => ({ label: row.definition.name,
        date: row.due, currency: row.currency, outstandingMinor: row.remainingMinor,
        scheduledInsideMinor: Math.min(row.remainingMinor, row.scheduledMinor), status: row.status })),
      sources: [source("bill-schedule", "Bill occurrences and linked payments", "/bills", p.range, "scheduled")] };
    },
  },
  get_spending_forecast: {
    fields: ["category", "horizon"],
    async run(ctx, p) {
      const data = await ctx.intelligence(ctx.user._id, ctx.user.currency || "USD", ctx.now, { limit: cap });
      const rows = selectCurrency(data.projections, p.currency).flatMap((row) => {
        const projection = p.category ? row.categories.find((item) => item.category === p.category)?.[p.horizon] : row[p.horizon];
        return projection ? [{ currency: row.currency, ...projection, partial: row.partial, ambiguous: row.ambiguous }] : [];
      });
      return { rows, count: rows.length, sources: [forecastSource(p.range)],
        scope: p.category ? ctx.categories.find((row) => String(row._id) === p.category)?.name : null };
    },
  },
  get_unusual_expenses: {
    fields: [],
    async run(ctx, p) {
      const data = await ctx.intelligence(ctx.user._id, ctx.user.currency || "USD", ctx.now, { limit: cap });
      const alerts = selectCurrency(data.alerts, p.currency).filter((row) => {
        const day = dateKey(row.date);
        return day >= p.range.start && day <= p.range.end;
      });
      return { count: alerts.length, rows: alerts.slice(0, cardLimit).map(({ merchant, category, currency, date, amountMinor, reasons }) =>
        ({ merchant, category, currency, date: dateKey(date), amountMinor, reasons })),
      sources: [source("unusual-expenses", "Unusual spending review queue", "/ai-insights#unusual-spending", p.range, "recorded")] };
    },
  },
  get_transaction_details: {
    fields: ["id"],
    async run(ctx, p) {
      const tx = await ctx.transaction(ctx.user._id, p.id);
      const rows = tx && (!p.currency || (tx.currency || "USD") === p.currency) ? [{
        date: dateKey(tx.date), currency: tx.currency || "USD", label: tx.merchant || "Transaction", type: tx.type,
        amountMinor: aggregateSafe(tx.amountMinor ?? toMinor(tx.amount, tx.currency || "USD")),
        status: tx.date > ctx.now ? "scheduled" : "recorded",
      }] : [];
      const range = rows.length ? { start: rows[0].date, end: rows[0].date } : null;
      return { count: rows.length, rows, sources: [source("transaction", "Wallet transaction", "/transactions", range, rows[0]?.status || "recorded")] };
    },
  },
};

function rankTool(key) {
  return async (ctx, p) => {
    const rows = actualExpenses(selectCurrency(await rowsFor(ctx, p.range), p.currency)).filter((row) => !p.category || row.categoryId === p.category);
    return { rows: ranked(rows, key, p.count), sources: [ledger(p.range)], count: rows.length,
      scope: p.category ? ctx.categories.find((row) => String(row._id) === p.category)?.name : null };
  };
}

export const walletReaders = {
  readRows: readStatementTransactions,
  bills: billSchedule,
  budgets: (user, p) => Budget.find({ user, category: p.category,
    month: Number(p.range.start.slice(5, 7)), year: Number(p.range.start.slice(0, 4)) })
    .populate({ path: "category", match: { user }, select: "name" }).limit(2).maxTimeMS(5000).lean(),
  intelligence: spendingIntelligence,
  transaction: (user, id) => Transaction.findOne({ user, _id: id, ...eligibleLedgerPayments() })
    .select("type date currency amountMinor amount merchant").maxTimeMS(5000).lean(),
};

export async function runWalletTool(name, params, ctx) {
  if (!Object.hasOwn(tools, name) || !params || typeof params !== "object" || Array.isArray(params)) throw httpError(400, "Invalid wallet tool.");
  const tool = tools[name];
  const validFields = new Set(["range", "currency", ...tool.fields]);
  if (Object.keys(params).some((key) => !validFields.has(key)) ||
    !validateRange(params.range, name === "get_upcoming_bills" ? 30 : 366) ||
    (params.currency != null && !CURRENCIES.includes(params.currency)) ||
    (params.prior !== undefined && !validateRange(params.prior)) ||
    (name === "compare_periods" && !params.prior) ||
    (tool.fields.includes("count") && (!Number.isInteger(params.count) || params.count < 1 || params.count > 10)) ||
    (tool.fields.includes("id") && !objectId(params.id)) ||
    (params.category != null && !ctx.categories.some((row) => String(row._id) === params.category)) ||
    (name === "get_budget_status" && (!objectId(params.category) || typeof params.forecast !== "boolean" ||
      params.range.start.slice(0, 7) !== params.range.end.slice(0, 7))) ||
    (params.merchant !== undefined && (typeof params.merchant !== "string" || params.merchant.length < 1 ||
      params.merchant.length > 100 || params.merchant !== normalizeMerchant(params.merchant))) ||
    (name === "get_spending_forecast" && !horizonKeys.includes(params.horizon))) {
    throw httpError(400, "Invalid wallet tool parameters.");
  }
  if (name !== "get_upcoming_bills" && name !== "get_spending_forecast" && name !== "get_transaction_details" &&
    name !== "get_budget_status" && params.range.start > dateKey(ctx.now)) throw httpError(400, "The requested period has not started.");
  const facts = await tool.run(ctx, params);
  if (facts.rows.length > 30) throw httpError(422, "Choose one currency or ask for fewer results. This answer has too many separate rows.");
  return { ...facts, tool: name, range: params.range, currency: params.currency, coverage: {
    rowCount: facts.count, resultCount: facts.rows.length, asOf: ctx.now.toISOString(), timezone: "Asia/Kolkata",
  } };
}
