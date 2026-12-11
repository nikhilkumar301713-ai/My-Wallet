import { createHash } from "node:crypto";
import User from "../models/userModel.js";
import Category from "../models/categoryModel.js";
import Budget from "../models/budgetModel.js";
import Transaction from "../models/transactionModel.js";
import { manualTransactionValues } from "../controllers/transactionController.js";
import { categorize, predictionInput } from "../services/categorization.js";
import { autoMatch } from "../services/bills.js";
import { CURRENCIES, completedLedger, dateKey, endpoint, httpError, major, toMinor } from "../utils/ledger.js";

const windows = new Map();
function limit(device, bucket, maximum) {
  const now = Date.now();
  const key = bucket + "/" + device;
  let window = windows.get(key);
  if (!window || window.until <= now) {
    if (windows.size >= 2048) {
      for (const [id, state] of windows) if (state.until <= now) windows.delete(id);
      if (windows.size >= 2048) throw httpError(429, "Device sync is busy. Try again shortly.");
    }
    window = { count: 0, until: now + 60_000 };
    windows.set(key, window);
  }
  if (++window.count > maximum) throw httpError(429, "Try again in a minute.");
}

async function account(id) {
  const user = await User.findById(id).select("currency").lean();
  if (!user) throw httpError(401, "Device account is unavailable.");
  return user;
}

async function defaultCategory(user, type) {
  const existing = await Category.findOne({ user, type, name: "Other" }).select("_id").lean();
  if (existing) return existing._id;
  const _id = createHash("sha256").update("widget-other/" + user + "/" + type).digest("hex").slice(0, 24);
  try {
    await Category.updateOne({ _id }, { $setOnInsert: { user, type, name: "Other", isDefault: true } }, { upsert: true });
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
  return _id;
}

export async function ingestWidgetExpense(user, body) {
  const { owner, clientId, date, amountMinor, currency, type, category, suggestedCategory,
    merchant = "", note = "", paymentMethod = "cash" } = body ?? {};
  if (owner !== String(user._id)) throw httpError(403, "This draft belongs to another wallet.");
  if (typeof clientId !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(clientId) ||
    !["income", "expense"].includes(type) || !CURRENCIES.includes(currency) || !Number.isSafeInteger(amountMinor) ||
    amountMinor < 1 || amountMinor > 100_000_000_000 || !Number.isSafeInteger(date) ||
    date < Date.UTC(1900, 0, 1) || date >= Date.UTC(2200, 0, 1) ||
    (category != null && (typeof category !== "string" || !/^[a-f0-9]{24}$/.test(category))) ||
    typeof merchant !== "string" || merchant.length > 100 || typeof note !== "string" || note.length > 1000 ||
    typeof paymentMethod !== "string" || !["cash", "UPI", "card", "bank transfer", "other"].includes(paymentMethod)) {
    throw httpError(400, "Invalid Android transaction.");
  }
  const ingestionKey = "widget:" + clientId;
  const fingerprint = createHash("sha256").update(JSON.stringify(
    [type, date, currency, amountMinor, category ?? null, merchant, note, paymentMethod]
  )).digest("hex");
  const filter = { user: user._id, ingestionKey };
  const existing = () => Transaction.findOne(filter).select("+widgetFingerprint");
  let transaction = await existing();
  let replay = Boolean(transaction);
  if (!transaction) {
    const selected = category ?? await defaultCategory(user._id, type);
    const values = await manualTransactionValues(user, { date, type, currency, amount: major(amountMinor, currency),
      category: selected, merchant, note, paymentMethod, suggestedCategory,
      reviewedSuggestion: Boolean(category && suggestedCategory) }, "widget");
    // An explicit uncategorized choice can be resolved in the existing review queue.
    if (!category && type === "expense") values.categoryReview = "pending";
    try {
      transaction = await Transaction.create({ ...values, ingestionKey, widgetFingerprint: fingerprint });
    } catch (error) {
      if (error.code !== 11000) throw error;
      transaction = await existing();
      if (!transaction) throw error;
      replay = true;
    }
  }
  if (transaction.widgetFingerprint !== fingerprint) throw httpError(409, "This draft identifier was already used.");
  await autoMatch(transaction);
  return { id: transaction._id, replay };
}

async function widgetSnapshot(user, asOf = new Date()) {
  const today = dateKey(asOf);
  const monthStart = today.slice(0, 7) + "-01";
  const year = +today.slice(0, 4);
  const month = +today.slice(5, 7);
  const currency = CURRENCIES.includes(user.currency) ? user.currency : "INR";
  const [categories, ledger, limits, recent] = await Promise.all([
    Category.find({ user: user._id }).select("name type").sort("name").lean(),
    Transaction.find({ user: user._id, type: "expense", ...completedLedger(asOf, { start: monthStart, end: today }),
      currency: currency === "USD" ? { $in: ["USD", null] } : currency })
      .select("date amount amountMinor category").lean(),
    Budget.find({ user: user._id, year, month,
      $or: [{ currency }, { currency: null }] }).select("category limitAmount").lean(),
    Transaction.find({ user: user._id, ...completedLedger(asOf) }).sort("-date")
      .select("category").limit(150).lean(),
  ]);
  const usage = new Map();
  for (const [index, row] of recent.entries()) {
    const id = String(row.category);
    const prior = usage.get(id);
    usage.set(id, { count: (prior?.count ?? 0) + 1, latest: prior?.latest ?? index });
  }
  categories.sort((a, b) => {
    const left = usage.get(String(a._id));
    const right = usage.get(String(b._id));
    return (right?.count ?? 0) - (left?.count ?? 0) ||
      (left?.latest ?? recent.length) - (right?.latest ?? recent.length);
  });
  const budgeted = new Set(limits.map((row) => String(row.category)));
  let todayMinor = 0;
  let monthMinor = 0;
  let budgetSpent = 0;
  for (const row of ledger) {
    const amount = row.amountMinor ?? toMinor(row.amount, currency);
    monthMinor += amount;
    if (dateKey(row.date) === today) todayMinor += amount;
    if (budgeted.has(String(row.category))) budgetSpent += amount;
  }
  const budgetMinor = limits.length ? limits.reduce((sum, row) => sum + toMinor(row.limitAmount, currency), 0) - budgetSpent : null;
  return { currency, asOf: +asOf, today, todayMinor, monthMinor, budgetMinor, categories };
}

export function addWidgetDeviceRoutes(router) {
  router.get("/device/widget", endpoint(async (req, res) => {
    limit(req.deviceId, "snapshot", 12);
    res.set("Cache-Control", "no-store").json(await widgetSnapshot(await account(req.userId)));
  }));
  router.post("/device/widget/suggest", endpoint(async (req, res) => {
    limit(req.deviceId, "suggest", 20);
    const suggestion = await categorize(req.userId, predictionInput(req.body), { persistCategory: false });
    res.set("Cache-Control", "no-store").json({ category: suggestion.category._id,
      name: suggestion.category.name, confidence: suggestion.confidence, reason: suggestion.reason });
  }));
  router.post("/device/widget/transactions", endpoint(async (req, res) => {
    limit(req.deviceId, "write", 90);
    const item = await ingestWidgetExpense(await account(req.userId), req.body);
    res.set("Cache-Control", "no-store").status(item.replay ? 200 : 201).json(item);
  }));
}
