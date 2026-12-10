import { createHash } from "node:crypto";
import Category from "../models/categoryModel.js";
import Transaction from "../models/transactionModel.js";
import { Detection } from "../models/detectionModel.js";
import { autoMatch, requireId } from "./bills.js";
import { DAY, httpError, major, normalizeMerchant } from "../utils/ledger.js";

export const paymentApps = {
  "com.google.android.apps.nbu.paisa.user": "Google Pay",
  "com.phonepe.app": "PhonePe",
  "net.one97.paytm": "Paytm",
  "in.org.npci.upiapp": "BHIM",
};
export const digest = (value) => createHash("sha256").update(value).digest("hex");
const statuses = ["successful", "pending", "failed", "refunded", "reversed"];
const merchantHints = [
  [/\b(zomato|swiggy|restaurant|cafe|pizza)\b/, "Food & Dining"],
  [/\b(uber|ola|rapido|metro|irctc)\b/, "Transportation"],
  [/\b(amazon|flipkart|myntra|ajio)\b/, "Shopping"],
  [/\b(netflix|spotify|hotstar|prime video)\b/, "Entertainment"],
  [/\b(electricity|water|airtel|jio|broadband|rent)\b/, "Bills & Utilities"],
  [/\b(pharmacy|hospital|apollo)\b/, "Healthcare"],
];

export function normalizePayment(raw, simulated = false, now = Date.now()) {
  const { eventId, packageName, status, observedAt, amountMinor, merchant = "", reference = "" } = raw;
  if (typeof eventId !== "string" || !/^[a-zA-Z0-9_-]{15,96}$/.test(eventId) ||
    !Object.hasOwn(paymentApps, packageName) || !statuses.includes(status) ||
    !Number.isSafeInteger(observedAt) || observedAt < now - 90 * DAY || observedAt > now + 300_000 ||
    (status === "successful" && (!Number.isSafeInteger(amountMinor) || amountMinor < 1 || amountMinor > 100_000_000_000)) ||
    typeof merchant !== "string" || merchant.length > 100 || typeof reference !== "string" ||
    (reference && !/^[A-Z0-9]{8,40}$/i.test(reference))) {
    throw httpError(400, "Invalid normalized payment event.");
  }
  const safeMerchant = /\b(?:otp|cvv|pin|password)\b|(?:\d[\s-]*){12,}/i.test(merchant) ? "" : merchant.trim();
  const app = paymentApps[packageName];
  const safeReference = /^\d{13,19}$/.test(reference) ? "" : reference.toUpperCase();
  const namespace = simulated ? "simulation:" : "notification:";
  return { eventId: namespace + eventId, app, status, date: new Date(observedAt), amountMinor, merchant: safeMerchant,
    reference: safeReference, simulated,
    ingestionKey: namespace + digest(safeReference ? "upi:outgoing:INR:" + safeReference : "event:" + eventId) };
}

export async function suggestCategory(user, merchant) {
  const [categories, history] = await Promise.all([
    Category.find({ user, type: "expense" }).sort("name").lean(),
    Transaction.find({ user, type: "expense", source: { $ne: "simulation" },
      $or: [{ categoryReview: "confirmed" }, { categoryReview: null }] })
      .sort("-date").limit(250).select("merchant category").lean(),
  ]);
  const fallback = categories.find((c) => c.name === "Other") ?? categories[0] ??
    await Category.findOneAndUpdate({ user, name: "Other", type: "expense", isDefault: true },
      { $setOnInsert: { color: "#64748b" } }, { upsert: true, new: true });
  const normalized = normalizeMerchant(merchant);
  const votes = new Map();
  for (const previous of history) {
    if (!normalized || normalizeMerchant(previous.merchant) !== normalized) continue;
    const category = String(previous.category);
    votes.set(category, (votes.get(category) ?? 0) + 1);
  }
  const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1]);
  const learned = categories.find((c) => String(c._id) === ranked[0]?.[0]);
  if (learned && ranked[0][1] > (ranked[1]?.[1] ?? 0)) {
    return { category: learned, confidence: Math.min(0.98, 0.82 + ranked[0][1] * 0.04) };
  }
  const hint = merchantHints.find(([pattern]) => pattern.test(normalized));
  const matched = categories.find((c) => c.name === hint?.[1]);
  return { category: matched ?? fallback, confidence: matched ? 0.8 : 0.25 };
}

export async function ingestPayment(user, payment) {
  const { eventId, app, status, date, amountMinor, merchant, reference, simulated, ingestionKey } = payment;
  let transaction;
  let outcome = "not recorded";
  const prior = await Detection.findOne({ user, eventId }).lean();
  if (prior) {
    const record = prior.transaction ? await Transaction.findOne({ _id: prior.transaction, user }).populate("category") : null;
    return { detection: prior, transaction: record, replay: true };
  }
  if (status === "successful") {
    transaction = await Transaction.findOne({ user, ingestionKey });
    outcome = "duplicate";
    if (!transaction) {
      const { category, confidence } = await suggestCategory(user, merchant);
      try {
        transaction = await Transaction.create({ user, ingestionKey, amountMinor, amount: major(amountMinor, "INR"),
          currency: "INR", type: "expense", category: category._id, categoryConfidence: confidence, categoryReview: "pending",
          date, paymentMethod: "UPI", initialEventId: eventId, merchant, paymentStatus: status, reference, paymentApp: app,
          source: simulated ? "simulation" : "notification",
          note: merchant ? "UPI payment to " + merchant : "UPI payment" });
        outcome = "recorded";
      } catch (error) {
        if (error.code !== 11000) throw error;
        transaction = await Transaction.findOne({ user, ingestionKey });
        if (!transaction) throw error;
      }
    }
    if (transaction.initialEventId === eventId) outcome = "recorded";
    await autoMatch(transaction);
    await transaction.populate("category");
  }
  const data = { user, eventId, app, status, observedAt: date, simulated, outcome, transaction: transaction?._id };
  let detection;
  try {
    detection = await Detection.findOneAndUpdate({ user, eventId }, { $setOnInsert: data },
      { upsert: true, new: true });
  } catch (error) {
    if (error.code !== 11000) throw error;
    detection = await Detection.findOne({ user, eventId });
  }
  return { detection, transaction };
}

export async function reviewCategory(user, transactionId, action, categoryId) {
  requireId(transactionId);
  if (!["confirmed", "ignored"].includes(action)) throw httpError(400, "Unknown category action.");
  const update = { categoryReview: action };
  if (categoryId) {
    const category = await Category.exists({ _id: requireId(categoryId), user, type: "expense" });
    if (!category) throw httpError(404, "Expense category not found.");
    update.category = category._id;
  }
  const transaction = await Transaction.findOneAndUpdate(
    { _id: transactionId, user, source: { $in: ["notification", "simulation"] } }, update, { new: true }
  ).populate("category");
  if (!transaction) throw httpError(404, "Payment transaction not found.");
  return transaction;
}
