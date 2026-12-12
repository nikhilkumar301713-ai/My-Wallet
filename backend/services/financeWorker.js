import User from "../models/userModel.js";
import { FinanceNotice, MonthlyStatement } from "../models/financeNoticeModel.js";
import { billSchedule } from "./bills.js";
import { buildStatement, statementRange } from "./statements.js";
import { statementCsv, statementPdf } from "./statementExport.js";
import { dateKey, dateStart, plusDays } from "../utils/ledger.js";

const nineAm = 9 * 60 * 60 * 1000;
export async function reminderSchedule(user, from, through, asOf = new Date()) {
  const calendar = await billSchedule(user, plusDays(from, -60), plusDays(through, 60), { asOf });
  return calendar.flatMap((row) => !row.remainingMinor || row.definition.archivedAt ? [] : row.definition.reminderOffsets.map((offset) => {
    const day = plusDays(row.due, offset);
    return {
      key: "bill:" + row.bill + ":" + row.due + ":" + offset, day, at: +dateStart(day) + nineAm,
      text: row.definition.name + " • due " + row.due,
    };
  }).filter((item) => item.day >= from && item.day <= through));
}

async function recordNotice(user, notice) {
  await FinanceNotice.updateOne({ user, key: notice.key }, { $setOnInsert: { user, ...notice } }, { upsert: true });
}

export async function runFinanceJobs(now = new Date()) {
  const today = dateKey(now);
  const latestPeriod = statementRange({ period: "monthly", anchor: plusDays(today.slice(0, 7) + "-01", -1) });
  for await (const user of User.find({}).select("currency statementPreferences createdAt").lean().cursor()) {
    try {
      if (user.statementPreferences?.enabled !== false) {
        const month = latestPeriod.start.slice(0, 7);
        const existing = await MonthlyStatement.exists({ user: user._id, month });
        if (!existing && (!user.createdAt || dateKey(user.createdAt) <= latestPeriod.end)) {
          const report = await buildStatement(user, latestPeriod, now);
          const { transactions, ...summary } = report;
          const [pdf, csv] = await Promise.all([statementPdf(report), Promise.resolve(Buffer.from(statementCsv(report)))]);
          const files = pdf.length + csv.length < 8_000_000 ? { pdf, csv } : {};
          await MonthlyStatement.updateOne({ user: user._id, month },
            { $setOnInsert: { range: latestPeriod, summary: {
              totals: summary.totals.map(({ currency, incomeMinor, expenseMinor, savingsMinor }) =>
                ({ currency, incomeMinor, expenseMinor, savingsMinor })),
              transactionCount: transactions.length, insights: summary.insights.slice(0, 50),
            }, ...files } }, { upsert: true });
        }
        if (user.statementPreferences?.notify !== false &&
          (existing || await MonthlyStatement.exists({ user: user._id, month }))) {
          await recordNotice(user._id, { key: "statement:" + month, kind: "statement",
            text: "Your " + month + " wallet statement is ready.", statementMonth: month });
        }
      }
      const reminders = await reminderSchedule(user._id, plusDays(today, -2), today, now);
      for (const item of reminders.filter((item) => item.at <= +now)) {
        await recordNotice(user._id, { key: item.key, kind: "bill", text: item.text });
      }
    } catch (error) {
      console.error("Finance job failed", error.name);
    }
  }
}

export function startFinanceWorker() {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await runFinanceJobs(); }
    catch (error) { console.error("Finance worker failed", error.name); }
    finally { running = false; }
  };
  let current = tick();
  const timer = setInterval(() => { if (!running) current = tick(); }, 15 * 60_000);
  timer.unref();
  return () => { clearInterval(timer); return current; };
}
