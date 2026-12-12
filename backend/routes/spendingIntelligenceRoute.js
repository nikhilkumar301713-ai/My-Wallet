import express from "express";
import isAuth from "../middlewares/isAuth.js";
import SpendingReview from "../models/spendingReviewModel.js";
import Transaction from "../models/transactionModel.js";
import { requireId } from "../services/bills.js";
import { spendingIntelligence } from "../services/spendingIntelligence.js";
import { completedLedger, endpoint, httpError } from "../utils/ledger.js";

const router = express.Router();
router.use(isAuth);

router.get("/", endpoint(async (req, res) => {
  try {
    const data = await spendingIntelligence(req.userId, req.user.currency || "USD");
    res.set("Cache-Control", "no-store").json(data);
  } catch (error) {
    console.error("Spending intelligence unavailable:", error.name);
    throw httpError(503, "Spending forecasts and alerts are temporarily unavailable.");
  }
}));

router.put("/alerts/:id", endpoint(async (req, res) => {
  const transaction = requireId(req.params.id);
  const { status } = req.body || {};
  if (!["expected", "dismissed"].includes(status)) throw httpError(400, "Choose expected or dismissed.");
  const user = req.userId;
  if (!await Transaction.exists({ _id: transaction, user, type: "expense", ...completedLedger(new Date()) })) {
    throw httpError(404, "Expense not found.");
  }
  const filter = { user, transaction };
  try {
    await SpendingReview.updateOne(filter, { $set: { status } }, { upsert: true });
  } catch (error) {
    if (error.code !== 11000) throw error;
    await SpendingReview.updateOne(filter, { $set: { status } });
  }
  res.json({ id: transaction, status });
}));

export default router;
