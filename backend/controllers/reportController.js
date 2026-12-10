
import Transaction from "../models/transactionModel.js";
import { getExchangeRates } from "../utils/currency.js";
import { addMonths } from "../services/bills.js";
import { statementRange } from "../services/statements.js";
import { CURRENCIES, completedLedger, dateKey, major, toMinor } from "../utils/ledger.js";

export const getTrend = async (req, res) => {
  try {
    const months = Math.min(60, Math.max(1, parseInt(req.query.months, 10) || 6));
    const now = new Date();
    const today = dateKey(now);
    const start = addMonths(today.slice(0, 7) + "-01", 1 - months);
    const { currency } = req.query;
    if (currency !== undefined && !CURRENCIES.includes(currency)) {
      return res.status(400).json({ message: "Invalid trend currency." });
    }
    const targetCurrency = currency || req.user.currency || "USD";
    const rates = currency ? {} : await getExchangeRates(targetCurrency).catch(() => ({}));
    let unconverted = false;

    const transactions = await Transaction.find({
      user: req.userId,
      ...completedLedger(now, { start, end: today }),
      ...(currency ? { currency: currency === "USD" ? { $in: ["USD", null] } : currency } : {}),
    }).select("date currency type amount amountMinor").lean();

    const buckets = {};
    for (let i = 0; i < months; i++) {
      const day = addMonths(start, i);
      buckets[day.slice(0, 7)] = {
        month: new Date(day).toLocaleString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" }),
        income: 0,
        expense: 0,
      };
    }

    transactions.forEach((t) => {
      const key = dateKey(t.date).slice(0, 7);
      if (buckets[key]) {
        const sourceCurrency = t.currency || "USD";
        const rate = sourceCurrency === targetCurrency ? 1 : rates[sourceCurrency];
        if (!rate) { unconverted = true; return; }
        buckets[key][t.type] += sourceCurrency === targetCurrency ?
          t.amountMinor ?? toMinor(t.amount, targetCurrency) : toMinor(t.amount * rate, targetCurrency);
      }
    });

    const trend = Object.values(buckets).map(({ month, income, expense }) =>
      ({ month, income: major(income, targetCurrency), expense: major(expense, targetCurrency) }));
    res.status(200).json({ trend, currency: targetCurrency, unconverted });
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch trend report.", error: error.message });
  }
};


export const convertCurrency = async (req, res) => {
  try {
    const { amount, from = "USD", to = "USD" } = req.query;
    if (from === to) {
      return res.status(200).json({ result: Number(amount), rate: 1 });
    }
    const apiKey = process.env.EXCHANGE_RATE_API_KEY;
    const response = await fetch(
      `https://v6.exchangerate-api.com/v6/${apiKey}/pair/${from}/${to}/${amount}`
    );
    const data = await response.json();
    if (data.result !== "success") {
      return res.status(400).json({ message: "Currency conversion failed.", data });
    }
    res.status(200).json({ result: data.conversion_result, rate: data.conversion_rate });
  } catch (error) {
    res.status(500).json({ message: "Failed to convert currency.", error: error.message });
  }
};

export const getExportData = async (req, res) => {
  try {
    const now = new Date();
    const today = dateKey(now);
    const month = Number(req.query.month) || Number(today.slice(5, 7));
    const year = Number(req.query.year) || Number(today.slice(0, 4));
    const range = statementRange({ period: "monthly", anchor: year + "-" + String(month).padStart(2, "0") + "-01" });

    const transactions = await Transaction.find({ user: req.userId, ...completedLedger(now, range) })
      .populate("category")
      .sort({ date: -1 });

    res.status(200).json({ transactions });
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch export data.", error: error.message });
  }
};