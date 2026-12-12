import express from "express";
import { createHash, createHmac, randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { manualTransactionValues } from "../controllers/transactionController.js";
import isAuth from "../middlewares/isAuth.js";
import Transaction from "../models/transactionModel.js";
import { defaultEntryZone, entryInstant, parseDescription, parseReceipt } from "../services/entryParsing.js";
import { maxReceiptBytes, recognizeReceipt } from "../services/receiptOcr.js";
import { CURRENCIES, DAY, eligibleLedgerPayments, endpoint, httpError, normalizeMerchant, toMinor } from "../utils/ledger.js";

const router = express.Router();
const audience = "wallet-entry-draft";
const scans = new Map();
let uploads = 0;

router.use(isAuth, (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });

function reserveUpload(req, res, next) {
  if (!req.is("application/octet-stream") || req.get("Content-Encoding") && req.get("Content-Encoding") !== "identity") {
    return next(httpError(415, "Upload an uncompressed receipt image."));
  }
  if (uploads >= 3) return next(httpError(503, "Receipt scanning is busy. Try again shortly."));
  const now = Date.now();
  if (scans.size >= 4096) {
    for (const [key, bucket] of scans) if (bucket.until <= now) scans.delete(key);
    if (scans.size >= 4096) return next(httpError(503, "Receipt scanning is busy. Try again shortly."));
  }
  const key = String(req.userId);
  const prior = scans.get(key);
  const bucket = prior?.until > now ? prior : { count: 0, until: now + 60_000 };
  if (bucket.count >= 8) return next(httpError(429, "Too many receipt scans. Try again in a minute."));
  bucket.count++;
  scans.set(key, bucket);
  uploads++;
  const deadline = setTimeout(() => req.destroy(), 30_000);
  res.once("close", () => { clearTimeout(deadline); uploads--; });
  next();
}

const proofKey = () => createHmac("sha256", process.env.JWT_SECRET).update(audience).digest();

function proof(user, source, timezone, fingerprint) {
  return jwt.sign({ source, timezone, fingerprint }, proofKey(), {
    audience, subject: String(user), jwtid: randomUUID(), expiresIn: "2h",
  });
}

function verifiedProof(token, user) {
  if (typeof token !== "string" || token.length > 2048) throw httpError(400, "Extract a new draft before saving.");
  try {
    return jwt.verify(token, proofKey(), { audience, subject: String(user), algorithms: ["HS256"] });
  } catch { throw httpError(400, "This draft has expired or belongs to a different account. Extract it again."); }
}

async function duplicateKind(user, fields, fingerprint) {
  if (fingerprint && await Transaction.exists({ user, receiptFingerprint: fingerprint })) return "same-image";
  if (!fields.date || !fields.amountMinor || !normalizeMerchant(fields.merchant)) return null;
  const { type, currency, amountMinor, amount, date } = fields;
  const candidates = await Transaction.find({ user, type, currency, ...eligibleLedgerPayments(),
    $or: [{ amountMinor }, { amountMinor: null, amount }],
    date: { $gte: new Date(+date - DAY), $lte: new Date(+date + DAY) } })
    .select("merchant").sort({ date: -1 }).limit(100).lean();
  return candidates.some((row) => normalizeMerchant(row.merchant) === normalizeMerchant(fields.merchant)) ? "similar-purchase" : null;
}

async function extracted(req, res, result, source, fingerprint) {
  const { draft, timezone } = result;
  const fields = { ...draft, date: entryInstant(draft.date, timezone) };
  if (draft.amount && CURRENCIES.includes(draft.currency)) {
    fields.amountMinor = toMinor(draft.amount, draft.currency);
  }
  const duplicate = await duplicateKind(req.userId, fields, fingerprint);
  res.json({ ...result, source, duplicate, proof: proof(req.userId, source, timezone, fingerprint) });
}

router.post("/text", endpoint(async (req, res) => {
  const text = req.body?.text;
  if (typeof text !== "string" || !text.trim() || text.trim().length > 600) throw httpError(400, "Enter a description of 1 to 600 characters.");
  const result = parseDescription(text, req.user.currency || "INR", req.user.timezone || defaultEntryZone);
  await extracted(req, res, result, "description");
}));

router.post("/receipt", reserveUpload, express.raw({ type: "application/octet-stream", limit: maxReceiptBytes, inflate: false }),
  endpoint(async (req, res) => {
    const { text, confidence } = await recognizeReceipt(req.body);
    const fingerprint = createHash("sha256").update(req.body).digest("hex");
    const result = parseReceipt(text, req.user.currency || "INR", req.user.timezone || defaultEntryZone, confidence);
    await extracted(req, res, result, "receipt", fingerprint);
  }));

router.post("/confirm", endpoint(async (req, res) => {
  const body = req.body || {};
  const token = verifiedProof(body.proof, req.userId);
  if (body.confirmed !== true) throw httpError(400, "Review and explicitly confirm the transaction before saving.");
  const identity = { user: req.userId, entryDraftId: token.jti };
  const existing = await Transaction.findOne(identity).populate("category");
  if (existing) return res.json({ transaction: existing });
  const date = entryInstant(body.date, token.timezone);
  if (!date) throw httpError(400, "Choose a valid, unambiguous date and time in " + token.timezone + ".");
  if (!CURRENCIES.includes(body.currency) || !body.paymentMethod) throw httpError(400, "Choose a currency and payment method.");
  const values = await manualTransactionValues(req.user, { ...body, date });
  const duplicate = await duplicateKind(req.userId, values, token.fingerprint);
  const duplicateMessage = "A matching transaction already exists. Confirm that this is a separate purchase.";
  if (duplicate && body.allowDuplicate !== true) {
    return res.status(409).json({ message: duplicateMessage, duplicate });
  }
  try {
    const transaction = await Transaction.create({ ...values, entryDraftId: token.jti, entrySource: token.source,
      receiptFingerprint: token.fingerprint, receiptFingerprintClaim: token.fingerprint && duplicate !== "same-image" ? token.fingerprint : undefined });
    await transaction.populate("category");
    const { entryDraftId, receiptFingerprint, receiptFingerprintClaim, ...publicFields } = transaction.toObject();
    res.status(201).json({ transaction: publicFields });
  } catch (error) {
    if (error.code !== 11000) throw error;
    const replay = await Transaction.findOne(identity).populate("category");
    if (replay) return res.json({ transaction: replay });
    if (token.fingerprint && await Transaction.exists({ user: req.userId, receiptFingerprint: token.fingerprint })) {
      return res.status(409).json({ message: duplicateMessage, duplicate: "same-image" });
    }
    throw error;
  }
}));

export default router;
