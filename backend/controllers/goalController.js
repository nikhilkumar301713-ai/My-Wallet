import Goal from "../models/goalModel.js";
import { requireId } from "../services/bills.js";
import { endpoint, httpError, isDay, major, parseMoneyInput, toMinor } from "../utils/ledger.js";

function goalFields(body, currency, editing) {
  const { title, targetAmount, targetDate, icon } = body || {};
  if (Object.keys(body || {}).some((key) => !["title", "targetAmount", "targetDate", "icon"].includes(key))) {
    throw httpError(400, "Choose editable goal fields.");
  }
  const amount = parseMoneyInput(targetAmount, currency);
  if ((!editing || title !== undefined) && (typeof title !== "string" || !title.trim() || title.trim().length > 120) ||
    (!editing || targetAmount !== undefined) && !amount ||
    (targetDate != null && targetDate !== "" && !isDay(targetDate)) ||
    (icon !== undefined && (typeof icon !== "string" || icon.length > 40))) {
    throw httpError(400, "Enter a goal name, positive target, and a valid date.");
  }
  return { ...(title !== undefined && { title: title.trim() }), ...(amount && { targetAmount: major(amount, currency) }),
    ...(targetDate !== undefined && { targetDate: targetDate || null }), ...(icon !== undefined && { icon }) };
}

export const createGoal = endpoint(async (req, res) => {
  const currency = req.user.currency || "USD";
  const fields = goalFields(req.body, currency, false);
  res.status(201).json({ goal: await Goal.create({ user: req.userId, currency, ...fields }) });
});

export const getGoals = endpoint(async (req, res) => res.json({
  goals: await Goal.find({ user: req.userId }).sort({ createdAt: -1 }),
}));

async function updateOwnedGoal(req, modify) {
  const query = { _id: requireId(req.params.id), user: req.userId };
  for (let attempt = 0; attempt < 15; attempt++) {
    const goal = await Goal.findOne(query).lean();
    if (!goal) throw httpError(404, "Goal not found.");
    const currency = goal.currency || req.user.currency || "USD";
    const changes = modify(goal, currency);
    const result = await Goal.findOneAndUpdate({ ...query, targetAmount: goal.targetAmount,
      savedAmount: goal.savedAmount, updatedAt: goal.updatedAt }, { $set: changes }, { returnDocument: "after" });
    if (result) return result;
  }
  throw httpError(409, "The goal is being updated. Please try again.");
}

export const contributeToGoal = endpoint(async (req, res) => {
  const goal = await updateOwnedGoal(req, (row, currency) => {
    const contribution = parseMoneyInput(req.body?.amount, currency);
    if (!contribution) throw httpError(400, "Enter a positive contribution using this currency's precision.");
    const target = toMinor(row.targetAmount, currency);
    const saved = toMinor(row.savedAmount ?? 0, currency);
    const next = saved >= target ? saved : Math.min(target, saved + contribution);
    return { savedAmount: major(next, currency), status: next >= target ? "completed" : "active" };
  });
  res.json({ goal });
});

export const updateGoal = endpoint(async (req, res) => {
  const goal = await updateOwnedGoal(req, (row, currency) => {
    const fields = goalFields(req.body, currency, true);
    const status = toMinor(row.savedAmount ?? 0, currency) >= toMinor(fields.targetAmount ?? row.targetAmount, currency) ?
      "completed" : "active";
    return { ...fields, status };
  });
  res.json({ goal });
});

export const deleteGoal = endpoint(async (req, res) => {
  const goal = await Goal.findOneAndDelete({ _id: requireId(req.params.id), user: req.userId });
  if (!goal) throw httpError(404, "Goal not found.");
  res.json({ message: "Goal deleted." });
});
