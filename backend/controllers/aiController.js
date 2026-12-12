import Category from "../models/categoryModel.js";
import { answerWalletQuestion } from "../services/groundedAssistant.js";
import { walletReaders } from "../services/assistantTools.js";
import { predictExpenses } from "../services/expenseForecast.js";
import { buildStatement, statementRange } from "../services/statements.js";
import { CURRENCIES, dateKey, endpoint, httpError, plusDays } from "../utils/ledger.js";

const accounts = new Map();
let active = 0;

function rateLimit(user) {
  const now = Date.now();
  if (accounts.size >= 4096) {
    for (const [key, value] of accounts) if (value.until <= now) accounts.delete(key);
    if (accounts.size >= 4096) throw httpError(503, "The assistant is busy. Try again shortly.");
  }
  const id = String(user);
  const previous = accounts.get(id);
  const window = previous?.until > now ? previous : { until: now + 60_000, count: 0 };
  if (window.count >= 24) throw httpError(429, "Too many assistant requests. Try again in a minute.");
  window.count++;
  accounts.set(id, window);
}

export const getAiInsights = endpoint(async (req, res) => {
  rateLimit(req.userId);
  const now = new Date();
  const today = dateKey(now);
  const range = statementRange({ period: "custom", start: plusDays(today, -29), end: today });
  const [{ scheduled: upcomingBills, expenseForecast }, statement] = await Promise.all([
    predictExpenses(req.userId, today, now), buildStatement(req.user, range, now),
  ]);
  res.set("Cache-Control", "no-store").json({ insights: statement.insights.join("\n"), upcomingBills, expenseForecast });
});

export const askAi = endpoint(async (req, res) => {
  const { question, currency, allowExternalAI } = req.body || {};
  if (typeof question !== "string" || !question.trim() || question.length > 500 ||
    (currency != null && !CURRENCIES.includes(currency)) ||
    (allowExternalAI !== undefined && typeof allowExternalAI !== "boolean") ||
    Object.keys(req.body || {}).some((key) => !["question", "currency", "allowExternalAI"].includes(key))) {
    throw httpError(400, "Ask a question of up to 500 characters and choose a supported currency if needed.");
  }
  rateLimit(req.userId);
  if (active >= 8) throw httpError(503, "The assistant is busy. Try again shortly.");
  active++;
  res.set("Cache-Control", "no-store");
  try {
    const categories = await Category.find({ user: req.userId, type: "expense" }).select("name").limit(501).maxTimeMS(5000).lean();
    if (categories.length > 500) throw httpError(422, "The assistant cannot safely resolve this many categories.");
    const ctx = { ...walletReaders, user: req.user, now: new Date(), categories };
    res.json(await answerWalletQuestion(ctx, { question, currency, allowExternalAI }));
  } catch (error) {
    if ([400, 422].includes(error.status)) throw error;
    console.error("Wallet assistant unavailable:", error.name);
    throw httpError(503, "Wallet records could not be loaded. Try again shortly or open Reports.");
  } finally {
    active--;
  }
});
