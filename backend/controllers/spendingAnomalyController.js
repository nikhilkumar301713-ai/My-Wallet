import Transaction from "../models/transactionModel.js";
import { DAY_MS, detectSpendingAnomalies } from "../utils/spendingAnomalies.js";

export async function getSpendingAnomalies(req, res) {
  try {
    const now = new Date();
    const expenses = await Transaction.find({
      user: req.userId,
      type: "expense",
      date: { $gte: new Date(now.getTime() - 120 * DAY_MS), $lte: now },
    })
      .select("amount category currency date")
      .populate("category", "name")
      .lean();

    return res.json(detectSpendingAnomalies(
      expenses.filter((expense) => expense.category).map((expense) => ({
        id: expense._id,
        categoryId: String(expense.category._id),
        category: expense.category.name,
        currency: expense.currency,
        date: expense.date,
        amount: expense.amount,
      })),
      now
    ));
  } catch {
    return res.status(500).json({ message: "Failed to check for unusual expenses." });
  }
}
