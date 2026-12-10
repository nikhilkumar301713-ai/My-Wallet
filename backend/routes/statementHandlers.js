import User from "../models/userModel.js";
import { FinanceNotice, MonthlyStatement } from "../models/financeNoticeModel.js";
import { buildStatement, statementRange } from "../services/statements.js";
import { statementCsv, statementPdf } from "../services/statementExport.js";
import { CURRENCIES, endpoint, httpError } from "../utils/ledger.js";

function statementCurrency(value) {
  if (value !== undefined && !CURRENCIES.includes(value)) throw httpError(400, "Invalid statement currency.");
  return value;
}

const writeExport = (res, format, range, data, currency) => {
  const filename = "my-wallet-" + range.start + "-to-" + range.end + (currency ? "-" + currency : "") + "." + format;
  res.set("Cache-Control", "no-store");
  res.attachment(filename).type(format === "pdf" ? "application/pdf" : "text/csv; charset=utf-8").send(data);
};

export function addStatementRoutes(router, isAuth) {
  router.get("/statement", isAuth, endpoint(async (req, res) =>
    res.set("Cache-Control", "no-store").json(await buildStatement(req.user, statementRange(req.query),
      new Date(), statementCurrency(req.query.currency)))));
  router.get("/statement/:format", isAuth, endpoint(async (req, res) => {
    const { format } = req.params;
    if (!["pdf", "csv"].includes(format)) throw httpError(404, "Export format not supported.");
    const range = statementRange(req.query);
    const currency = statementCurrency(req.query.currency);
    const report = await buildStatement(req.user, range, new Date(), currency);
    const data = format === "pdf" ? await statementPdf(report) : statementCsv(report);
    writeExport(res, format, range, data, currency);
  }));
  router.get("/monthly", isAuth, endpoint(async (req, res) => {
    const statements = await MonthlyStatement.find({ user: req.userId }).select("month range summary createdAt")
      .sort("-month").limit(120).lean();
    res.json({ statements, preferences: req.user.statementPreferences });
  }));
  router.put("/monthly/preferences", isAuth, endpoint(async (req, res) => {
    const { enabled, notify } = req.body;
    if (typeof enabled !== "boolean" || typeof notify !== "boolean") throw httpError(400, "Invalid preferences.");
    const preferences = { enabled, notify };
    await User.updateOne({ _id: req.userId }, { $set: { statementPreferences: preferences } });
    res.json({ preferences });
  }));
  router.get("/monthly/:month/:format", isAuth, endpoint(async (req, res) => {
    const { month, format } = req.params;
    if (!["pdf", "csv"].includes(format)) throw httpError(404, "Export format not supported.");
    const archived = await MonthlyStatement.findOne({ user: req.userId, month }).select("range " + format);
    if (!archived) throw httpError(404, "Archived statement not found.");
    let data = archived[format];
    if (!data) {
      const report = await buildStatement(req.user, archived.range);
      data = format === "pdf" ? await statementPdf(report) : statementCsv(report);
    }
    writeExport(res, format, archived.range, data);
  }));
  router.get("/notifications", isAuth, endpoint(async (req, res) =>
    res.json({ notifications: await FinanceNotice.find({ user: req.userId }).sort("-createdAt").limit(50).lean() })));
  router.put("/notifications/read", isAuth, endpoint(async (req, res) => {
    await FinanceNotice.updateMany({ user: req.userId, read: false }, { $set: { read: true } });
    res.sendStatus(204);
  }));
}
