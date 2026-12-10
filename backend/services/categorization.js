import { createHash } from "node:crypto";
import { Types } from "mongoose";
import Category from "../models/categoryModel.js";
import Transaction from "../models/transactionModel.js";
import { CURRENCIES, httpError, normalizeMerchant } from "../utils/ledger.js";
import { activeCategoryModel, scoreCategory } from "./categoryModelRuntime.js";

const merchantHints = [
  [/\b(zomato|swiggy|restaurant|cafe|pizza)\b/, "Food & Dining"],
  [/\b(uber|ola|rapido|metro|irctc)\b/, "Transportation"],
  [/\b(amazon|flipkart|myntra|ajio)\b/, "Shopping"],
  [/\b(netflix|spotify|hotstar|prime video)\b/, "Entertainment"],
  [/\b(electricity|water|airtel|jio|broadband|rent)\b/, "Bills & Utilities"],
  [/\b(pharmacy|hospital|apollo)\b/, "Healthcare"],
];
const hash = (value) => createHash("sha256").update(value).digest("hex");
const merchantKey = (user, merchant) => {
  const normalized = normalizeMerchant(merchant);
  return normalized ? hash(String(user) + "/" + normalized) : undefined;
};

export function predictionInput(body) {
  if (body != null && (typeof body !== "object" || Array.isArray(body))) throw httpError(400, "Invalid prediction body.");
  const { merchant = "", description = "", method = "", amount = 0, currency = "INR" } = body ?? {};
  if (typeof merchant !== "string" || merchant.length > 100 ||
    typeof description !== "string" || description.length > 1000 ||
    typeof method !== "string" || method.length > 60 ||
    !Number.isFinite(amount) || amount < 0 || amount > 100_000_000_000 || !CURRENCIES.includes(currency)) {
    throw httpError(400, "Invalid expense prediction details.");
  }
  return { merchant: merchant.trim(), description: description.trim(), currency, amount, method };
}

async function categoryFor(user, name, persist = true) {
  const existing = await Category.findOne({ user, name, type: "expense" }).collation({ locale: "en", strength: 2 }).lean();
  if (existing || !persist) return existing ?? { name };
  const _id = hash("wallet-expense/" + user + "/" + name).slice(0, 24);
  const identity = { _id, user, type: "expense" };
  try {
    return await Category.findOneAndUpdate(identity, { $setOnInsert: { name, isDefault: true, color: "#64748b" } },
      { upsert: true, returnDocument: "after" }).lean();
  } catch (error) {
    if (error.code === 11000) {
      const concurrent = await Category.findOne(identity).lean();
      if (concurrent) return concurrent;
    }
    throw error;
  }
}

function correctionRows(user, key) {
  const filter = { user: new Types.ObjectId(user), source: { $ne: "simulation" } };
  if (key) filter["categoryCorrections.merchantKey"] = key;
  return [{ $match: filter }, { $unwind: "$categoryCorrections" },
    ...(key ? [{ $match: { "categoryCorrections.merchantKey": key } }] : []),
    { $sort: { "categoryCorrections.at": -1, _id: -1, "categoryCorrections._id": -1 } }];
}

async function personalizedCategory(user, key) {
  if (!key) return null;
  const [recent] = await Transaction.aggregate([
    ...correctionRows(user, key), { $limit: 1 }, { $project: { category: "$categoryCorrections.to" } },
  ]);
  return recent ? Category.findOne({ _id: recent.category, user, type: "expense" }).lean() : null;
}

async function fallbackSuggestion(user, merchant, persist) {
  const normalized = normalizeMerchant(merchant);
  const history = normalized ? await Transaction.find({ user, type: "expense", source: { $ne: "simulation" },
    $or: [{ categoryReview: "confirmed" }, { categoryReview: null }] })
    .sort("-date").limit(250).select("merchant category").lean() : [];
  const votes = new Map();
  for (const row of history) {
    if (normalizeMerchant(row.merchant) !== normalized) continue;
    const id = String(row.category);
    votes.set(id, (votes.get(id) ?? 0) + 1);
  }
  const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1]);
  if (ranked[0] && ranked[0][1] > (ranked[1]?.[1] ?? 0)) {
    const prior = await Category.findOne({ _id: ranked[0][0], user, type: "expense" }).lean();
    if (prior) return { category: prior, reason: "Your previous transactions at this merchant used this category." };
  }
  const rule = merchantHints.find(([pattern]) => pattern.test(normalized));
  if (rule) return { category: await categoryFor(user, rule[1], persist), reason: "An existing merchant rule matched." };
  return { category: await categoryFor(user, "Other", persist), reason: "There was too little information to suggest a category." };
}

export async function categorize(user, input, { model = activeCategoryModel, persistCategory = true } = {}) {
  const details = predictionInput(input);
  const scored = scoreCategory(model, details);
  const personal = await personalizedCategory(user, merchantKey(user, details.merchant));
  let result;
  let label;
  if (personal) {
    result = { category: personal, source: "personalized", confidence: "preference",
      reason: "You previously corrected this merchant to this category." };
  } else if (scored?.accepted) {
    label = scored.label;
    result = { source: "model", confidence: "supported",
      reason: scored.cues.length ? "Model matched terms such as " + scored.cues.join(", ") + "." :
        "Model matched text patterns seen during training." };
  } else if (!model || model.useRulesBelowThreshold) {
    result = { ...await fallbackSuggestion(user, details.merchant, persistCategory), source: model ? "rule" : "unavailable",
      confidence: "review" };
  } else {
    label = "Other";
    result = { source: "fallback", confidence: "review",
      reason: "The model found too little reliable evidence. Choose a category if you recognize this expense." };
  }

  if (label) {
    result.category = await categoryFor(user, label, persistCategory);
  }
  return { ...result, version: model?.version, globalLabel: scored?.accepted ? scored.label : undefined };
}

export function categoryMetadata(suggestion, chosen) {
  return { source: suggestion.source, confidence: suggestion.confidence, reason: suggestion.reason,
    version: suggestion.version, globalLabel: suggestion.globalLabel, suggestedCategory: suggestion.category._id,
    suggestedLabel: suggestion.category.name, applied: String(suggestion.category._id) === String(chosen) };
}

export function correctionFor(transaction, to, merchant, from = transaction.category) {
  if (transaction.source === "simulation" || String(from) === String(to) || !from || !to) return undefined;
  return { from, to, merchantKey: merchantKey(transaction.user, merchant), merchant, at: new Date() };
}

export async function categorizationActivity(user) {
  const base = { user, type: "expense", source: { $ne: "simulation" } };
  const [recent, pending, corrections, preferences, categories] = await Promise.all([
    Transaction.find({ ...base, "categorization.applied": true }).sort("-date").limit(15)
      .select("merchant date category categorization categoryReview").populate("category", "name").lean(),
    Transaction.find({ ...base, categoryReview: "pending" }).sort("-date").limit(15)
      .populate("category", "name").lean(),
    Transaction.aggregate([...correctionRows(user), { $limit: 20 },
      { $project: { merchant: 1, edit: "$categoryCorrections" } }]),
    Transaction.aggregate([...correctionRows(user), { $match: { "categoryCorrections.merchantKey": { $type: "string" } } },
      { $group: { _id: "$categoryCorrections.merchantKey", merchant: { $first: "$categoryCorrections.merchant" },
        category: { $first: "$categoryCorrections.to" }, updated: { $first: "$categoryCorrections.at" } } },
      { $sort: { updated: -1 } }, { $limit: 20 }]),
    Category.find({ user, type: "expense" }).select("name").lean(),
  ]);
  const names = new Map(categories.map((row) => [String(row._id), row.name]));
  return { recent, pending, corrections: corrections.map(({ _id, merchant, edit }) => ({
    id: String(edit._id), transaction: _id, merchant: edit.merchant || merchant, from: names.get(String(edit.from)),
    to: names.get(String(edit.to)), at: edit.at,
  })), preferences: preferences.filter((row) => names.has(String(row.category))).map(({ _id, merchant, category, updated }) => ({
    id: _id, merchant, category: names.get(String(category)), updated,
  })) };
}

export function categorizationModelInfo() {
  const evaluation = activeCategoryModel?.evaluation;
  if (!evaluation) return { available: false };
  const performance = evaluation.comparison.find((row) => row.approach === evaluation.selected).test;
  return { available: true, version: evaluation.version, approach: evaluation.selected,
    testRows: evaluation.unknownMerchants.rows, performance,
    coverage: evaluation.syntheticScoreCoverage, coveredAccuracy: evaluation.syntheticCoveredAccuracy };
}
