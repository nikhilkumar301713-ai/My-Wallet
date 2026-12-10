import PDFDocument from "pdfkit";
import { fileURLToPath } from "node:url";
import { currencyDigits, major } from "../utils/ledger.js";
import { statementDisclaimer } from "./statements.js";

const decimal = (minor, currency) => major(minor, currency).toFixed(currencyDigits(currency));
const money = (minor, currency) => currency + " " +
  new Intl.NumberFormat("en-IN", { minimumFractionDigits: currencyDigits(currency),
    maximumFractionDigits: currencyDigits(currency) }).format(major(minor, currency));
const regularFont = fileURLToPath(new URL("../assets/NotoSansDevanagari.ttf", import.meta.url));
const localTime = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour12: false,
  hour: "2-digit", minute: "2-digit", second: "2-digit" });
export const csvCell = (value) => {
  const text = String(value ?? "");
  const safe = /^[\s\uFEFF]*[=+@\-\t\r\n]/.test(text) && typeof value !== "number" && !/^-?\d+(?:\.\d+)?$/.test(text) ?
    "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
};

export function statementCsv(statement) {
  const rows = [
    ["My Wallet financial statement", statementDisclaimer],
    ["Period", statement.range.period, statement.range.start, statement.range.end],
    ["Currency", "Income", "Expenses", "Savings"],
    ...statement.totals.map((row) => [row.currency, decimal(row.incomeMinor, row.currency),
      decimal(row.expenseMinor, row.currency), decimal(row.savingsMinor, row.currency)]),
    [],
    ["Breakdown", "Currency", "Name", "Expense"],
    ...statement.totals.flatMap((row) => [
      ...row.categories.map((item) => ["Category", row.currency, item.label, decimal(item.amountMinor, row.currency)]),
      ...row.apps.map((item) => ["Payment application", row.currency, item.label, decimal(item.amountMinor, row.currency)]),
    ]),
    [],
    ["Budget month", "Category", "Currency", "Monthly limit", "Recorded spending in range", "Remaining"],
    ...statement.performance.map((row) => [row.month, row.category, row.currency, decimal(row.limitMinor, row.currency),
      decimal(row.actualMinor, row.currency), decimal(row.remainingMinor, row.currency)]),
    [],
    ["Bill date", "Bill", "Category", "Status", "Currency", "Expected", "Paid", "Remaining"],
    ...statement.bills.map((row) => [row.date, row.name, row.category, row.status, row.currency,
      decimal(row.expectedMinor, row.currency), decimal(row.paidMinor, row.currency), decimal(row.remainingMinor, row.currency)]),
    [],
    ["AI insights (local spending-pattern analysis)"],
    ...statement.insights.map((insight) => [insight]),
    [],
    ["Date", "Timestamp UTC", "Type", "Currency", "Amount", "Category", "Payment app", "Method",
      "Source", "Status", "Merchant", "Reference", "Note", "Record ID"],
    ...statement.transactions.map((tx) => [tx.date, tx.timestamp, tx.type, tx.currency, decimal(tx.amountMinor, tx.currency),
      tx.category, tx.paymentApp, tx.paymentMethod, tx.source, tx.status, tx.merchant, tx.reference, tx.note, tx.id]),
  ];
  return "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

const navy = "#142338";
const muted = "#45566D";
const accent = "#137362";
const rule = "#D7E0E9";
const left = 42;
const width = 511;
const floor = 777;

export function statementPdf(statement) {
  const doc = new PDFDocument({ size: "A4", margins: { left, right: left, top: 30, bottom: 20 }, bufferPages: true, autoFirstPage: false,
    info: { Title: "My Wallet Financial Statement", Subject: statementDisclaimer } });
  doc.registerFont("StatementText", regularFont);
  let y;
  function page() {
    doc.addPage();
    doc.rect(0, 0, doc.page.width, 8).fill(accent);
    doc.font("Helvetica-Bold").fontSize(12).fillColor(accent).text("MY WALLET", left, 31, { lineBreak: false });
    doc.font("StatementText").fontSize(9).fillColor(muted).text(statement.range.start + "  to  " + statement.range.end,
      left, 32, { width, align: "right", lineBreak: false });
    y = 62;
  }
  const ensure = (height) => { if (y + height > floor) page(); };
  function heading(value) {
    ensure(68);
    doc.font("Helvetica-Bold").fontSize(14).fillColor(navy).text(value, left, y);
    y += 24;
  }
  function paragraph(value) {
    doc.font("StatementText").fontSize(10);
    const height = doc.heightOfString(value, { width });
    ensure(height + 10);
    doc.fillColor(muted).text(value, left, y, { width });
    y += height + 9;
  }
  function table(labels, cols, rows) {
    function draw(values, head, index, height) {
      doc.rect(left, y, width, height).fill(head ? navy : index % 2 ? "#F1F5F8" : "#FAFCFD");
      doc.font(head ? "Helvetica-Bold" : "StatementText").fontSize(9).fillColor(head ? "#FFFFFF" : navy);
      let x = left;
      for (let col = 0; col < cols.length; col++) {
        doc.text(String(values[col] ?? ""), x + 6, y + 6,
          { width: cols[col] - 12, height: height - 9, ellipsis: true });
        x += cols[col];
      }
      y += height;
    }
    ensure(48);
    draw(labels, true, 0, 24);
    rows.forEach((values, index) => {
      doc.font("StatementText").fontSize(9);
      const height = Math.max(24, Math.min(650, 16 + Math.max(
        ...cols.map((col, i) => doc.heightOfString(String(values[i] ?? ""), { width: col - 12 }))
      )));
      if (y + height > floor) {
        page();
        draw(labels, true, 0, 24);
      }
      draw(values, false, index, height);
    });
    if (!rows.length) paragraph("No records in this section.");
    y += 15;
  }
  function bars(label, currency, rows) {
    heading(label + "  /  " + currency);
    const max = Math.max(1, ...rows.map((item) => item.amountMinor));
    rows.slice(0, 8).forEach((item) => {
      ensure(25);
      doc.font("StatementText").fontSize(9).fillColor(navy).text(item.label, left, y + 2,
        { width: 150, height: 14, ellipsis: true });
      doc.rect(left + 155, y + 2, 205, 10).fill("#E7F0EE");
      if (item.amountMinor > 0) doc.rect(left + 155, y + 2, 205 * item.amountMinor / max, 10).fill(accent);
      doc.fillColor(navy).text(money(item.amountMinor, currency), left + 369, y + 1,
        { width: 142, align: "right" });
      y += 20;
    });
    y += 9;
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    page();
    doc.font("Helvetica-Bold").fontSize(27).fillColor(navy).text("Financial statement", left, y);
    y += 37;
    paragraph(statementDisclaimer);
    paragraph(statement.range.period[0].toUpperCase() + statement.range.period.slice(1) +
      " statement  /  " + statement.transactionCount + " recorded transactions  /  Asia/Kolkata");
    table(["Currency", "Income", "Expenses", "Savings"], [82, 143, 143, 143],
      statement.totals.map((row) => [row.currency, money(row.incomeMinor, row.currency),
        money(row.expenseMinor, row.currency), money(row.savingsMinor, row.currency)]));
    for (const row of statement.totals) {
      bars("Largest spending categories", row.currency, row.categories);
      bars("Payment application breakdown", row.currency, row.apps);
      heading("Expense breakdown");
      table(["Dimension", "Name", "Recorded expenses"], [111, 260, 140],
        [...row.categories.map((item) => ["Category", item.label, money(item.amountMinor, row.currency)]),
          ...row.apps.map((item) => ["Payment app", item.label, money(item.amountMinor, row.currency)])]);
    }
    heading("Budget performance");
    paragraph("Spending within the selected dates is shown against each full monthly category limit.");
    table(["Month", "Category", "Limit", "Spent in range", "Remaining"], [62, 135, 103, 105, 106],
      statement.performance.map((row) => [row.month, row.category, money(row.limitMinor, row.currency),
        money(row.actualMinor, row.currency), money(row.remainingMinor, row.currency)]));
    heading("Bills and subscriptions");
    table(["Due date", "Bill / status", "Expected", "Paid", "Remaining"], [72, 151, 96, 96, 96],
      statement.bills.map((bill) => [bill.date, bill.name + "\n" + bill.category + " / " + bill.status,
        money(bill.expectedMinor, bill.currency), money(bill.paidMinor, bill.currency), money(bill.remainingMinor, bill.currency)]));
    heading("AI insights");
    for (const insight of statement.insights) paragraph(insight);
    heading("Transaction history");
    table(["Date / type", "Category / merchant", "Amount", "Payment / record details"], [91, 132, 95, 193],
      statement.transactions.map((tx) => [tx.date + "\n" + (tx.timestamp ? localTime.format(new Date(tx.timestamp)) + "\n" : "") + tx.type,
        [tx.category, tx.merchant].filter(Boolean).join("\n"), money(tx.amountMinor, tx.currency),
        [tx.paymentApp || tx.paymentMethod, tx.source + " / " + tx.status, tx.reference, tx.note].filter(Boolean).join("\n")]));
    const pages = doc.bufferedPageRange().count;
    for (let n = 0; n < pages; n++) {
      doc.switchToPage(n);
      doc.moveTo(left, 785).lineTo(left + width, 785).strokeColor(rule).stroke();
      doc.font("StatementText").fontSize(8).fillColor(muted)
        .text("My Wallet  /  Personal records", left, 795, { width, lineBreak: false });
      doc.text("Page " + (n + 1) + " of " + pages, left, 795, { width, align: "right", lineBreak: false });
    }
    doc.end();
  });
}
