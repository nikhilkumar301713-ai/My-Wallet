import Budget from "../models/budgetModel.js";
import Category from "../models/categoryModel.js";
import Transaction from "../models/transactionModel.js";
import { forecastBills, requireId } from "../services/bills.js";
import { statementRange } from "../services/statements.js";
import { completedLedger, dateKey, endpoint, httpError, major, parseMoneyInput, toMinor } from "../utils/ledger.js";

export const createBudget = endpoint(async (req, res) => {
  const { category, limitAmount, month, year } = req.body;
  const key = { user: req.userId, category: requireId(category), month, year };
  const existing = Number.isInteger(month) && Number.isInteger(year) ? await Budget.findOne(key).select("currency").lean() : null;
  const currency = existing?.currency || req.user.currency || "USD";
  const minor = parseMoneyInput(limitAmount, currency);
  if (!Number.isSafeInteger(minor) || minor <= 0 || !Number.isInteger(month) || month < 1 || month > 12 ||
    !Number.isInteger(year) || year < 1900 || year > 2199 ||
    !await Category.exists({ _id: requireId(category), user: req.userId, type: "expense" })) {
    throw httpError(400, "Choose a valid budget month, category and amount.");
  }
  const budget = await Budget.findOneAndUpdate(key,
    { limitAmount: major(minor, currency), currency }, { returnDocument: "after", upsert: true }).populate("category");
  res.status(201).json({ budget });
});

export const getBudgets = endpoint(async (req, res) => {
  const asOf = new Date();
  const today = dateKey(asOf);
  const month = Number(req.query.month) || Number(today.slice(5, 7));
  const year = Number(req.query.year) || Number(today.slice(0, 4));
  const range = statementRange({ period: "monthly", anchor: String(year) + "-" + String(month).padStart(2, "0") + "-01" });
  const [budgets, transactions, forecast] = await Promise.all([
    Budget.find({ user: req.userId, month, year }).populate({ path: "category", match: { user: req.userId } }).lean(),
    Transaction.find({ user: req.userId, type: "expense", ...completedLedger(asOf, range) })
      .select("category currency amount amountMinor").lean(),
    forecastBills(req.userId, range.start, range.end, asOf),
  ]);
  const totals = new Map();
  for (const tx of transactions) {
    const currency = tx.currency || "USD";
    const key = tx.category + "/" + currency;
    totals.set(key, (totals.get(key) || 0) + (tx.amountMinor ?? toMinor(tx.amount, currency)));
  }
  const results = budgets.map((budget) => {
    const currency = budget.currency || req.user.currency || "USD";
    const spentMinor = totals.get(budget.category?._id + "/" + currency) || 0;
    const limit = toMinor(budget.limitAmount, currency);
    const remaining = limit - spentMinor;
    const forecastValue = forecast.forecasts.find((item) => item.currency === currency);
    const reserve = budget.category?.name === "Bills & Utilities" ? ["Electricity", "Water", "Internet", "Mobile recharge"]
      .reduce((sum, key) => sum + (forecastValue?.byCategory[key] || 0), 0) : 0;
    return { ...budget, currency, spent: major(spentMinor, currency), remaining: major(remaining, currency),
      percentUsed: limit > 0 ? Math.min(Math.round(spentMinor / limit * 100), 999) : 0,
      upcomingCommitment: major(reserve, currency),
      recommendedIncrease: major(Math.max(0, reserve - remaining), currency) };
  });
  res.json({ budgets: results, upcomingBillReserves: forecast.forecasts });
});

export const deleteBudget = endpoint(async (req, res) => {
  const budget = await Budget.findOneAndDelete({ _id: requireId(req.params.id), user: req.userId });
  if (!budget) throw httpError(404, "Budget not found.");
  res.json({ message: "Budget deleted." });
});
