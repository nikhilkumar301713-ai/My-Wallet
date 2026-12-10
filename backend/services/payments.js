import { createHash } from "node:crypto";
import Category from "../models/categoryModel.js";
import Transaction from "../models/transactionModel.js";
import { Detection } from "../models/detectionModel.js";
import { autoMatch, requireId } from "./bills.js";
import { DAY, httpError, major } from "../utils/ledger.js";
import { categorize, categoryMetadata, correctionFor } from "./categorization.js";

export const paymentApps = {
  "com.google.android.apps.nbu.paisa.user": "Google Pay",
  "com.phonepe.app": "PhonePe",
  "net.one97.paytm": "Paytm",
  "in.org.npci.upiapp": "BHIM",
};
export const digest = (value) => createHash("sha256").update(value).digest("hex");
const statuses = ["successful", "pending", "failed", "refunded", "reversed"];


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
      const suggestion = await categorize(user, { merchant, description: "", amount: major(amountMinor, "INR"),
        currency: "INR", method: "UPI" });
      const { category } = suggestion;
      try {
        transaction = await Transaction.create({ user, ingestionKey, amountMinor, amount: major(amountMinor, "INR"),
          currency: "INR", type: "expense", category: category._id, categoryReview: "pending",
          categorization: categoryMetadata(suggestion, category._id),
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
      { upsert: true, returnDocument: "after" });
  } catch (error) {
    if (error.code !== 11000) throw error;
    detection = await Detection.findOne({ user, eventId });
  }
  return { detection, transaction };
}

export async function reviewCategory(user, transactionId, action, categoryId) {
  requireId(transactionId);
  if (!["confirmed", "ignored"].includes(action)) throw httpError(400, "Unknown category action.");
  const filter = { _id: transactionId, user, source: { $in: ["notification", "simulation"] } };
  const current = await Transaction.findOne(filter).lean();
  if (!current) throw httpError(404, "Payment transaction not found.");
  const update = { $set: { categoryReview: action } };
  if (action === "confirmed" && categoryId != null) {
    const category = await Category.exists({ _id: requireId(categoryId), user, type: "expense" });
    if (!category) throw httpError(404, "Expense category not found.");
    update.$set.category = category._id;
    const correction = correctionFor(current, category._id, current.merchant);
    if (correction) update.$push = { categoryCorrections: correction };
  }
  const transaction = await Transaction.findOneAndUpdate(
    { ...filter, category: current.category }, update, { returnDocument: "after" }
  ).populate("category");
  if (!transaction) throw httpError(409, "This payment changed. Reload and try again.");
  return transaction;
}
