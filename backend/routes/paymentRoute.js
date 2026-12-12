import express from "express";
import { randomBytes, randomUUID } from "node:crypto";
import isAuth from "../middlewares/isAuth.js";
import { requestLimit } from "../middlewares/requestLimit.js";
import { Detection, PaymentDevice } from "../models/detectionModel.js";
import Category from "../models/categoryModel.js";
import User from "../models/userModel.js";
import { addWidgetDeviceRoutes } from "./widgetDeviceRoutes.js";
import Transaction from "../models/transactionModel.js";
import { digest, ingestPayment, normalizePayment, paymentApps, reviewCategory } from "../services/payments.js";
import { requireId } from "../services/bills.js";
import { DAY, dateKey, endpoint, httpError, plusDays } from "../utils/ledger.js";

import { reminderSchedule } from "../services/financeWorker.js";

const router = express.Router();
const deviceAuth = endpoint(async (req, res, next) => {
  const token = req.get("Authorization")?.match(/^Bearer (mw_[a-f0-9]{64})$/)?.[1];
  if (!token) throw httpError(401, "Pair this Android device in Link Payment Apps.");
  const device = await PaymentDevice.findOne({ digest: digest(token), expiresAt: { $gt: new Date() } }).lean();
  if (!device) throw httpError(401, "Device access expired or was revoked.");
  const owner = await User.findById(device.user).select("sessionVersion currency").lean();
  if (!owner || (owner.sessionVersion ?? 0) !== (device.sessionVersion ?? 0)) {
    throw httpError(401, "Device access expired or was revoked.");
  }
  if (!device.lastSeenAt || Date.now() - +device.lastSeenAt > 60_000) {
    await PaymentDevice.updateOne({ _id: device._id }, { $max: { lastSeenAt: new Date() } });
  }
  req.userId = device.user;
  req.deviceId = device._id;
  req.deviceOwner = owner;
  next();
});

router.use("/device", requestLimit({ capacity: 240, intervalMs: 60000 }), deviceAuth,
  requestLimit({ capacity: 120, intervalMs: 60000 }, (req) => String(req.deviceId)));
addWidgetDeviceRoutes(router);

router.get("/device/session", endpoint(async (req, res) => {
  await PaymentDevice.updateOne({ _id: req.deviceId, pairedAt: null }, { $set: { pairedAt: new Date() } });
  res.set("Cache-Control", "no-store").json({ userId: req.userId, currency: req.deviceOwner.currency });
}));
router.delete("/device/session", endpoint(async (req, res) => {
  await PaymentDevice.deleteOne({ _id: req.deviceId, user: req.userId });
  res.sendStatus(204);
}));
router.post("/device/events", endpoint(async (req, res) =>
  res.json(await ingestPayment(req.userId, normalizePayment(req.body)))));
router.post("/device/simulate", endpoint(async (req, res) =>
  res.json(await ingestPayment(req.userId, normalizePayment(req.body, true)))));
router.get("/device/reminders", endpoint(async (req, res) => {
  const today = dateKey();
  res.json({ reminders: await reminderSchedule(req.userId, today, plusDays(today, 30)) });
}));
router.get("/device/review/:id", endpoint(async (req, res) => {
  const transaction = await Transaction.findOne({ _id: requireId(req.params.id), user: req.userId,
    source: { $in: ["notification", "simulation"] } }).select("category").lean();
  if (!transaction) throw httpError(404, "Payment transaction not found.");
  const categories = await Category.find({ user: req.userId, type: "expense" }).sort("name").select("name").lean();
  categories.sort((a, b) => Number(String(b._id) === String(transaction.category)) -
    Number(String(a._id) === String(transaction.category)));
  res.json({ categories });
}));
router.put("/device/review/:id", endpoint(async (req, res) =>
  res.json({ transaction: await reviewCategory(req.userId, req.params.id, req.body.action, req.body.category) })));

router.use(isAuth);

router.get("/", endpoint(async (req, res) => {
  const before = req.query.before;
  const filter = { user: req.userId };
  if (req.query.view === "demo") filter.simulated = true;
  if (req.query.view === "history" || req.query.view === "reviews") filter.simulated = false;
  if (req.query.view === "reviews") {
    filter.outcome = "recorded";
    filter.transaction = { $in: await Transaction.distinct("_id", {
      user: req.userId, source: "notification", categoryReview: "pending",
    }) };
  }
  if (before) filter._id = { $lt: requireId(before) };
  const [history, devices, apps, demo] = await Promise.all([
    Detection.find(filter).sort({ _id: -1 }).limit(51)
      .populate({ path: "transaction", populate: { path: "category" } }).lean(),
    PaymentDevice.find({ user: req.userId, expiresAt: { $gt: new Date() }, sessionVersion: (req.user.sessionVersion ?? 0) || { $in: [null, 0] } }).select("createdAt expiresAt pairedAt lastSeenAt").lean(),
    Detection.aggregate([{ $match: { user: req.userId, simulated: false } }, {
      $group: { _id: "$app", latest: { $max: "$observedAt" }, detections: { $sum: 1 },
        recorded: { $sum: { $cond: [{ $eq: ["$outcome", "recorded"] }, 1, 0] } } },
    }]),
    Transaction.aggregate([{ $match: { user: req.userId, source: "simulation" } },
      { $group: { _id: null, count: { $sum: 1 }, expenseMinor: { $sum: "$amountMinor" } } }]),
  ]);
  res.json({
    apps: Object.values(paymentApps).map((name) => ({ name, ...apps.find((app) => app._id === name) })),
    history: history.slice(0, 50), next: history.length > 50 ? history[49]._id : null, devices, demo: demo[0],
  });
}));

router.post("/devices", requestLimit({ capacity: 12, intervalMs: 60000 }, (req) => String(req.userId)), endpoint(async (req, res) => {
  const token = "mw_" + randomBytes(32).toString("hex");
  const device = await PaymentDevice.create({ user: req.userId, digest: digest(token), sessionVersion: req.user.sessionVersion ?? 0,
    expiresAt: new Date(Date.now() + 180 * DAY) });
  res.set("Cache-Control", "no-store").status(201).json({ id: device._id, token, expiresAt: device.expiresAt });
}));

router.delete("/devices/:id", endpoint(async (req, res) => {
  await PaymentDevice.deleteOne({ _id: requireId(req.params.id), user: req.userId });
  res.sendStatus(204);
}));

router.put("/review/:id", endpoint(async (req, res) =>
  res.json({ transaction: await reviewCategory(req.userId, req.params.id, req.body.action, req.body.category) })));

router.post("/simulate", endpoint(async (req, res) => {
  const raw = { ...req.body, eventId: req.body.eventId || randomUUID(), observedAt: Date.now() };
  res.status(201).json(await ingestPayment(req.userId, normalizePayment(raw, true)));
}));

export default router;
