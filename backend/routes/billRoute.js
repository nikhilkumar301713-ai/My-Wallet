import express from "express";
import { withBillWrite } from "../services/billWrites.js";
import isAuth from "../middlewares/isAuth.js";
import { Bill, Occurrence } from "../models/billModel.js";
import Transaction from "../models/transactionModel.js";
import Budget from "../models/budgetModel.js";
import { billDates, billInput, billSchedule, forecastBills, getPredictions, paymentCandidates, requireId, addMonths } from "../services/bills.js";
import { dateKey, endpoint, httpError, isDay, plusDays, toMinor } from "../utils/ledger.js";

import { predictExpenses } from "../services/expenseForecast.js";

const router = express.Router();
router.use(isAuth);
const billWrite = (handler) => endpoint((req, res) => withBillWrite(req.userId, () => handler(req, res)));

router.get("/", endpoint(async (req, res) => {
  const asOf = new Date();
  const today = dateKey(asOf);
  const month = today.slice(0, 7) + "-01";
  const year = today.slice(0, 4) + "-01-01";
  const from = req.query.from || month;
  const through = req.query.through || plusDays(addMonths(month, 1), -1);
  if (!isDay(from) || !isDay(through) || through < from || through > plusDays(from, 366)) {
    throw httpError(400, "Select a valid calendar range up to one year.");
  }
  const [bills, occurrences, monthly, annual, forecast, budgets] = await Promise.all([
    Bill.find({ user: req.userId, archivedAt: null }).sort("name").lean(),
    billSchedule(req.userId, from, through, { materialize: true, asOf }),
    forecastBills(req.userId, month, plusDays(addMonths(month, 1), -1), asOf),
    forecastBills(req.userId, year, plusDays(addMonths(year, 12), -1), asOf),
    predictExpenses(req.userId, today, asOf),
    Budget.find({ user: req.userId, year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) })
      .populate("category").lean(),
  ]);
  const recommendations = monthly.forecasts.map((row) => {
    const currency = req.user.currency || "USD";
    const billsBudgeted = budgets.filter((b) => b.category?.name === "Bills & Utilities" && (b.currency || currency) === row.currency);
    const budgetedMinor = billsBudgeted.reduce((sum, b) => sum + toMinor(b.limitAmount, row.currency), 0);
    const utilityMinor = ["Electricity", "Water", "Internet", "Mobile recharge"].reduce(
      (sum, category) => sum + (row.byCategory[category] || 0), 0);
    return { currency: row.currency, reserveMinor: row.remainingMinor,
      utilityShortfallMinor: Math.max(0, utilityMinor - budgetedMinor) };
  });
  res.json({ bills, occurrences, forecasts: forecast.scheduled, expenseForecast: forecast.expenseForecast, recommendations,
    subscriptions: { monthly: monthly.subscriptions, annual: annual.subscriptions } });
}));

router.post("/", endpoint(async (req, res) => {
  const fields = billInput(req.body);
  const predictionKey = req.body.predictionKey;
  if (predictionKey) {
    const existing = await Bill.findOne({ user: req.userId, predictionKey });
    if (existing) return res.json({ bill: existing });
    const prediction = (await getPredictions(req.userId)).find((item) => item.key === predictionKey);
    if (!prediction) throw httpError(409, "This recurring prediction is no longer available.");
    try {
      const bill = await Bill.create({ ...fields, user: req.userId, predictionKey: prediction.key });
      return res.status(201).json({ bill });
    } catch (error) {
      if (error.code !== 11000) throw error;
      return res.json({ bill: await Bill.findOne({ user: req.userId, predictionKey: prediction.key }) });
    }
  }
  const bill = await Bill.create({ ...fields, user: req.userId });
  res.status(201).json({ bill });
}));

router.put("/:id", billWrite(async (req, res) => {
  const bill = await Bill.findOneAndUpdate({ _id: requireId(req.params.id), user: req.userId, archivedAt: null },
    billInput(req.body), { returnDocument: "after" });
  if (!bill) throw httpError(404, "Bill not found.");
  const today = dateKey();
  const scheduled = await Occurrence.find({ user: req.userId, bill: bill._id,
    due: { $gte: today }, manualPaidMinor: 0 });
  const linked = await Transaction.distinct("billOccurrence", { user: req.userId,
    billOccurrence: { $in: scheduled.map((row) => row._id) } });
  const linkedIds = new Set(linked.map(String));
  await Promise.all(scheduled.filter((row) => !linkedIds.has(String(row._id))).map((row) => {
    const valid = [...billDates(bill, row.due, row.due)].length > 0;
    return Occurrence.updateOne({ _id: row._id, manualPaidMinor: 0 }, valid ?
      { $set: { expectedMinor: bill.expectedMinor, currency: bill.currency, voided: false } } :
      { $set: { voided: true } });
  }));
  res.json({ bill });
}));

router.delete("/:id", billWrite(async (req, res) => {
  const id = requireId(req.params.id);
  const bill = await Bill.findOneAndUpdate({ _id: id, user: req.userId, archivedAt: null },
    { $set: { archivedAt: new Date() }, $unset: { identity: "", predictionKey: "" } });
  if (!bill && !await Bill.exists({ _id: id, user: req.userId })) throw httpError(404, "Bill not found.");
  res.sendStatus(204);
}));

router.get("/predictions", endpoint(async (req, res) => res.json({ predictions: await getPredictions(req.userId) })));

router.put("/occurrences/:id/paid", billWrite(async (req, res) => {
  const { manualPaidMinor } = req.body;
  const item = await Occurrence.findOne({ _id: requireId(req.params.id), user: req.userId, voided: false });
  if (!item) throw httpError(404, "Bill occurrence not found.");
  if (!await Bill.exists({ _id: item.bill, user: req.userId, archivedAt: null })) {
    throw httpError(409, "This bill schedule has been removed.");
  }
  if (!Number.isSafeInteger(manualPaidMinor) || manualPaidMinor < 0 || manualPaidMinor > item.expectedMinor) {
    throw httpError(400, "Enter a paid amount between zero and the expected amount.");
  }
  const schedule = await billSchedule(req.userId, item.due, item.due);
  const due = schedule.find((row) => String(row._id) === String(item._id));
  const linkedMinor = due ? due.paidMinor - due.manualPaidMinor + due.scheduledMinor : 0;
  const maximum = Math.max(0, item.expectedMinor - linkedMinor);
  if (manualPaidMinor > maximum) throw httpError(409, "This occurrence already has a linked payment.");
  item.manualPaidMinor = manualPaidMinor;
  await item.save();
  res.json({ occurrence: item });
}));

router.get("/matches/:id", endpoint(async (req, res) => {
  const tx = await Transaction.findOne({ _id: requireId(req.params.id), user: req.userId });
  if (!tx) throw httpError(404, "Transaction not found.");
  res.json({ linked: tx.billOccurrence, candidates: tx.billOccurrence ? [] : await paymentCandidates(tx) });
}));

router.put("/matches/:id", billWrite(async (req, res) => {
  const occurrence = requireId(req.body.occurrence);
  const transaction = { _id: requireId(req.params.id), user: req.userId };
  const tx = await Transaction.findOne(transaction);
  if (!tx) throw httpError(404, "Transaction not found.");
  if (String(tx.billOccurrence) === occurrence) return res.json({ linked: occurrence });
  const linked = { ...transaction, billOccurrence: occurrence };
  if (tx.billOccurrence || !(await paymentCandidates(tx)).some((row) => String(row._id) === occurrence)) {
    // A concurrent retry can reserve the amount before this request calculates candidates.
    if (!tx.billOccurrence && await Transaction.exists(linked)) return res.json({ linked: occurrence });
    throw httpError(409, "This payment match is no longer available.");
  }
  const result = await Transaction.updateOne({ ...transaction, billOccurrence: null },
    { $set: { billOccurrence: occurrence } });
  if (!result.modifiedCount && !await Transaction.exists(linked)) {
    throw httpError(409, "This payment was already linked.");
  }
  res.json({ linked: occurrence });
}));

export default router;
