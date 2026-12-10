import Transaction from "../models/transactionModel.js";
import Category from "../models/categoryModel.js";
import { requireId } from "../services/bills.js";
import { statementRange } from "../services/statements.js";
import { CURRENCIES, dateStart, endpoint, httpError, major, plusDays, toMinor } from "../utils/ledger.js";
import { getExchangeRates } from "../utils/currency.js";

async function transactionFields(user, body, current = {}) {
  const type = body.type ?? current.type;
  const amount = body.amount ?? current.amount;
  const currency = body.currency ?? current.currency ?? user.currency ?? "USD";
  const category = body.category ?? current.category;
  const note = body.note ?? current.note ?? "";
  const merchant = body.merchant ?? current.merchant ?? "";
  const paymentMethod = body.paymentMethod ?? current.paymentMethod ?? "cash";
  const date = new Date(body.date ?? current.date ?? Date.now());
  const amountMinor = CURRENCIES.includes(currency) ? toMinor(amount, currency) : NaN;
  if (!["expense", "income"].includes(type) || !Number.isSafeInteger(amountMinor) ||
    amountMinor <= 0 || amountMinor > 100_000_000_000 || !Number.isFinite(+date) ||
    typeof note !== "string" || note.length > 1000 || typeof merchant !== "string" || merchant.length > 100 ||
    typeof paymentMethod !== "string" || paymentMethod.length > 60) throw httpError(400, "Invalid transaction details.");
  if (!await Category.exists({ _id: requireId(category), user: user._id, type })) {
    throw httpError(400, "Choose a category for this transaction type.");
  }
  return { type, amount: major(amountMinor, currency), currency, amountMinor, category, note, merchant, paymentMethod, date };
}

export const createTransaction = endpoint(async (req, res) => {
  const fields = await transactionFields(req.user, req.body);
  const transaction = await Transaction.create({ ...fields, user: req.userId, source: "manual" });
  res.status(201).json({ transaction: await transaction.populate("category") });
});

export const getTransactions = endpoint(async (req, res) => {
  const { search, type, category, startDate, endDate, minAmount, maxAmount, page = 1, limit = 20,
    sort = "-date" } = req.query;
  const filter = { user: req.userId, source: { $ne: "simulation" } };
  const pageNumber = Math.min(1_000_000, Math.max(1, parseInt(page, 10) || 1));
  const pageSize = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
  if (type) filter.type = type;
  if (category) filter.category = requireId(category);
  if (typeof search === "string" && search.trim()) {
    const pattern = search.trim().slice(0, 100).replace(/[.*+?^$\x24{}()|[\]\\]/g, "\\$&");
    filter.$or = [{ note: { $regex: pattern, $options: "i" } }, { merchant: { $regex: pattern, $options: "i" } }];
  }
  if (startDate) filter.date = { $gte: new Date(startDate) };
  if (endDate) filter.date = { ...filter.date, $lte: new Date(endDate) };
  if (minAmount) filter.amount = { $gte: Number(minAmount) };
  if (maxAmount) filter.amount = { ...filter.amount, $lte: Number(maxAmount) };
  const order = ["date", "-date", "amount", "-amount"].includes(sort) ? sort : "-date";
  const [transactions, total] = await Promise.all([
    Transaction.find(filter).populate({ path: "category", match: { user: req.userId } })
      .sort(order).skip((pageNumber - 1) * pageSize).limit(pageSize),
    Transaction.countDocuments(filter),
  ]);
  res.json({ transactions, total, page: pageNumber, totalPages: Math.ceil(total / pageSize) });
});

export const updateTransaction = endpoint(async (req, res) => {
  const transaction = await Transaction.findOne({ _id: requireId(req.params.id), user: req.userId });
  if (!transaction) throw httpError(404, "Transaction not found.");
  const fields = await transactionFields(req.user, req.body, transaction);
  if (transaction.source === "notification" || transaction.billOccurrence) {
    for (const key of ["amount", "currency", "type"]) {
      if (fields[key] !== transaction[key]) throw httpError(409, "Recorded payment amount, currency and direction are fixed.");
    }
  }
  if (String(fields.category) !== String(transaction.category) && transaction.source === "notification") {
    transaction.categoryReview = "confirmed";
  }
  Object.assign(transaction, fields);
  await transaction.save();
  res.json({ transaction: await transaction.populate("category") });
});

export const deleteTransaction = endpoint(async (req, res) => {
  const transaction = await Transaction.findOneAndDelete({ _id: requireId(req.params.id), user: req.userId });
  if (!transaction) throw httpError(404, "Transaction not found.");
  res.json({ message: "Transaction deleted." });
});

export const getSummary = endpoint(async (req, res) => {
  const target = req.user.currency || "USD";
  const { month, year } = req.query;
  const anchor = month && year ? String(year) + "-" + String(month).padStart(2, "0") + "-01" : undefined;
  const range = statementRange({ period: "monthly", anchor });
  const transactions = await Transaction.find({ user: req.userId, source: { $ne: "simulation" },
    date: { $gte: dateStart(range.start), $lt: dateStart(plusDays(range.end, 1)) } })
    .populate({ path: "category", match: { user: req.userId } });
  const byCurrency = new Map();
  const byCategory = new Map();
  const rates = transactions.some((row) => (row.currency || "USD") !== target) ?
    await getExchangeRates(target).catch(() => ({})) : {};
  let income = 0;
  let expense = 0;
  let unconverted = false;
  for (const tx of transactions) {
    const currency = tx.currency || "USD";
    const sourceMinor = tx.amountMinor ?? toMinor(tx.amount, currency);
    const bucket = byCurrency.get(currency) || { currency, incomeMinor: 0, expenseMinor: 0 };
    if (tx.type === "income") bucket.incomeMinor += sourceMinor;
    else bucket.expenseMinor += sourceMinor;
    byCurrency.set(currency, bucket);
    const rate = currency === target ? 1 : rates[currency];
    if (!rate) { unconverted = true; continue; }
    const amount = toMinor(major(sourceMinor, currency) * rate, target);
    if (tx.type === "income") { income += amount; continue; }
    expense += amount;
    const name = tx.category?.name || "Uncategorized";
    const item = byCategory.get(name) || { name, minor: 0, color: tx.category?.color || "#64748b" };
    item.minor += amount;
    byCategory.set(name, item);
  }
  res.json({
    income: major(income, target), expense: major(expense, target), balance: major(income - expense, target),
    categoryBreakdown: [...byCategory.values()].map(({ minor, ...row }) => ({ ...row, value: major(minor, target) })),
    transactionCount: transactions.length, currency: target, byCurrency: [...byCurrency.values()], unconverted,
  });
});
