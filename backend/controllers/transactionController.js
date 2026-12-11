import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import Transaction from "../models/transactionModel.js";
import Category from "../models/categoryModel.js";
import { requireId } from "../services/bills.js";
import { csvCell } from "../services/statementExport.js";
import { statementRange } from "../services/statements.js";
import { CURRENCIES, completedLedger, dateStart, endpoint, httpError, incompletePaymentStatuses, isDay, major, plusDays, toMinor } from "../utils/ledger.js";
import { categorize, categoryMetadata, correctionFor } from "../services/categorization.js";
import { getExchangeRates } from "../utils/currency.js";

async function transactionFields(user, body, current = {}, suggest = false) {
  const type = body.type ?? current.type;
  const amount = body.amount ?? current.amount;
  const currency = body.currency ?? current.currency ?? user.currency ?? "USD";
  const category = body.category ?? current.category;
  const note = body.note ?? current.note ?? "";
  const rawTags = body.tags ?? current.tags ?? [];
  if (!Array.isArray(rawTags) || rawTags.length > 12 ||
    rawTags.some((tag) => typeof tag !== "string" || tag.trim().length > 28)) {
    throw httpError(400, "Use up to 12 tags with at most 28 characters each.");
  }
  const tags = [...new Set(rawTags.map((tag) => tag.trim()).filter(Boolean))];
  const merchant = body.merchant ?? current.merchant ?? "";
  const paymentMethod = body.paymentMethod ?? current.paymentMethod ?? "cash";
  const date = new Date(body.date ?? current.date ?? Date.now());
  const amountMinor = CURRENCIES.includes(currency) ? toMinor(amount, currency) : NaN;
  if (!["expense", "income"].includes(type) || !Number.isSafeInteger(amountMinor) ||
    amountMinor <= 0 || amountMinor > 100_000_000_000 || !Number.isFinite(+date) ||
    typeof note !== "string" || note.length > 1000 || typeof merchant !== "string" || merchant.length > 100 ||
    typeof paymentMethod !== "string" || paymentMethod.length > 60) throw httpError(400, "Invalid transaction details.");
  if (!(suggest && type === "expense" && !category) &&
    !await Category.exists({ _id: requireId(category), user: user._id, type })) {
    throw httpError(400, "Choose a category for this transaction type.");
  }
  return { type, amount: major(amountMinor, currency), currency, amountMinor, category, note, merchant, paymentMethod, date, tags };
}

export async function manualTransactionValues(user, body, source = "manual") {
  const fields = await transactionFields(user, body, {}, true);
  const values = { ...fields, user: user._id, source };
  if (fields.type === "expense") {
    const suggestion = await categorize(user._id, { merchant: fields.merchant, description: fields.note,
      amount: fields.amount, currency: fields.currency, method: fields.paymentMethod });
    values.category = fields.category || suggestion.category._id;
    values.categorization = { ...categoryMetadata(suggestion, values.category), applied: !fields.category };
    if (!fields.category && suggestion.confidence === "review") values.categoryReview = "pending";
    if (fields.category && body.reviewedSuggestion === true &&
      (source !== "widget" || String(suggestion.category._id) === body.suggestedCategory)) {
      const correction = correctionFor(values, fields.category, fields.merchant, suggestion.category._id);
      if (correction) values.categoryCorrections = [correction];
    }
  }
  return values;
}

export const createTransaction = endpoint(async (req, res) => {
  const transaction = await Transaction.create(await manualTransactionValues(req.user, req.body));
  res.status(201).json({ transaction: await transaction.populate("category") });
});

async function transactionFilter(user, query, asOf) {
  const { search, type, category, startDate, endDate, paymentApp, status, minAmount, maxAmount, currency } = query;
  const filter = { user, source: { $ne: "simulation" } };
  if (type) {
    if (!["income", "expense"].includes(type)) throw httpError(400, "Invalid transaction type.");
    filter.type = type;
  }
  if (category) filter.category = requireId(category);
  if (typeof search === "string" && search.trim()) {
    const pattern = search.trim().slice(0, 100).replace(/[.*+?^$\x24{}()|[\]\\]/g, "\\$&");
    const match = { $regex: pattern, $options: "i" };
    const categories = await Category.distinct("_id", { user, name: match });
    filter.$or = [{ note: match }, { merchant: match }, { reference: match },
      { tags: match }, { category: { $in: categories } }];
  }
  if (paymentApp) {
    if (typeof paymentApp !== "string" || paymentApp.length > 60) throw httpError(400, "Invalid payment app.");
    filter.paymentApp = paymentApp === "none" ? { $in: [null, ""] } : paymentApp;
  }
  if (currency) {
    if (!CURRENCIES.includes(currency)) throw httpError(400, "Invalid currency.");
    filter.currency = currency === "USD" ? { $in: ["USD", null] } : currency;
  }
  if (status) {
    if (!["completed", "scheduled", "recorded", "successful", ...incompletePaymentStatuses].includes(status)) {
      throw httpError(400, "Invalid transaction status.");
    }
    if (status === "completed") Object.assign(filter, completedLedger(asOf));
    else if (status === "scheduled") {
      filter.date = { $gt: asOf };
      filter.paymentStatus = { $nin: incompletePaymentStatuses };
    } else if (status === "recorded" || status === "successful") {
      filter.date = { $lte: asOf };
      filter.paymentStatus = status === "recorded" ? { $in: [null, "", "recorded"] } : status;
    } else filter.paymentStatus = status;
  }
  for (const [value, boundary] of [[startDate, "start"], [endDate, "end"]]) {
    if (!value) continue;
    const day = isDay(value);
    const date = day ? dateStart(boundary === "end" ? plusDays(value, 1) : value) : new Date(value);
    if (typeof value !== "string" || !Number.isFinite(+date)) throw httpError(400, "Invalid transaction date.");
    const comparison = boundary === "start" ? "$gte" : day ? "$lt" : "$lte";
    const cutoff = filter.date?.[comparison];
    filter.date = { ...filter.date, [comparison]: cutoff && cutoff < date ? cutoff : date };
  }
  for (const [amount, boundary] of [[minAmount, "$gte"], [maxAmount, "$lte"]]) {
    if (amount === undefined) continue;
    if (typeof amount !== "string" || !amount.trim() || !Number.isFinite(Number(amount)) || Number(amount) < 0) {
      throw httpError(400, "Invalid transaction amount filter.");
    }
    filter.amount = { ...filter.amount, [boundary]: Number(amount) };
  }
  return filter;
}

const listTransactions = (user, filter, sort) => {
  const field = sort === "amount" || sort === "-amount" ? "amount" : "date";
  const direction = sort === "amount" || sort === "date" ? 1 : -1;
  return Transaction.find(filter).populate({ path: "category", match: { user } })
    .sort({ [field]: direction, _id: direction }).lean();
};

const ledgerStatus = (row, asOf) => incompletePaymentStatuses.includes(row.paymentStatus) ?
  row.paymentStatus : row.date > asOf ? "scheduled" : row.paymentStatus || "recorded";

export const getTransactions = endpoint(async (req, res) => {
  const { page = 1, limit = 20, sort = "-date" } = req.query;
  const asOf = new Date();
  const filter = await transactionFilter(req.userId, req.query, asOf);
  const pageNumber = Math.min(1_000_000, Math.max(1, parseInt(page, 10) || 1));
  const pageSize = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
  const [transactions, total, paymentApps] = await Promise.all([
    listTransactions(req.userId, filter, sort).skip((pageNumber - 1) * pageSize).limit(pageSize),
    Transaction.countDocuments(filter),
    Transaction.distinct("paymentApp", { user: req.userId, source: { $ne: "simulation" } }),
  ]);
  res.json({ transactions: transactions.map((row) => ({ ...row, ledgerStatus: ledgerStatus(row, asOf) })),
    total, page: pageNumber, totalPages: Math.ceil(total / pageSize),
    paymentApps: paymentApps.filter(Boolean).sort() });
});

export const exportTransactions = endpoint(async (req, res) => {
  const asOf = new Date();
  const filter = await transactionFilter(req.userId, req.query, asOf);
  const records = listTransactions(req.userId, filter, req.query.sort).cursor();
  const line = (fields) => fields.map(csvCell).join(",") + "\r\n";
  async function* download() {
    yield "\uFEFF" + line(["Timestamp (UTC)", "Merchant", "Category", "Type", "Amount", "Currency",
      "Method", "App", "Source", "Status", "Reference", "Tags", "Note"]);
    for await (const row of records) {
      const currency = row.currency || "USD";
      yield line([row.date.toISOString(), row.merchant, row.category?.name, row.type,
        major(row.amountMinor ?? toMinor(row.amount, currency), currency), currency, row.paymentMethod,
        row.paymentApp, row.source || "manual", ledgerStatus(row, asOf), row.reference,
        row.tags?.join(", "), row.note]);
    }
  }
  res.set("Cache-Control", "no-store").attachment("my-wallet-transactions.csv").type("text/csv");
  await pipeline(Readable.from(download()), res);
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
  const changedCategory = String(fields.category) !== String(transaction.category);
  const correction = fields.type === "expense" && transaction.type === "expense" ?
    correctionFor(transaction, fields.category, fields.merchant) : undefined;
  if (transaction.categoryReview === "pending" && (changedCategory || req.body.confirmCategory === true)) {
    fields.categoryReview = "confirmed";
  }
  const update = { $set: fields };
  if (correction) update.$push = { categoryCorrections: correction };
  const saved = await Transaction.findOneAndUpdate(
    { _id: transaction._id, user: req.userId, category: transaction.category }, update, { returnDocument: "after", runValidators: true }
  ).populate("category");
  if (!saved) throw httpError(409, "This transaction changed. Reload and try again.");
  res.json({ transaction: saved });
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
  const transactions = await Transaction.find({ user: req.userId, ...completedLedger(new Date(), range) })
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
