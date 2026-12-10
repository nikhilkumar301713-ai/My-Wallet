import { indiaDay } from "./finance.js";

function calendarDay(year, month, day) {
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
}
export function offsetDays(day, offset) {
  const [year, month, date] = day.split("-").map(Number);
  return calendarDay(year, month, date + offset);
}
export function dashboardRange(preset, custom, today = indiaDay()) {
  const [year, month, day] = today.split("-").map(Number);
  const previousEnd = calendarDay(year, month, 0);
  const previousDay = Math.min(day, Number(previousEnd.slice(8)));
  const previousStart = previousEnd.slice(0, 7) + "-01";
  switch (preset) {
    case "previous": {
      const beforePreviousEnd = offsetDays(previousStart, -1);
      return { start: previousStart, end: previousEnd,
        comparison: { start: beforePreviousEnd.slice(0, 7) + "-01", end: beforePreviousEnd } };
    }
    case "quarter": return { start: offsetDays(today, -89), end: today };
    case "year": return { start: String(year) + "-01-01", end: today };
    case "custom": return custom.start && custom.end && custom.start <= custom.end ? custom : null;
    default: return { start: today.slice(0, 7) + "-01", end: today,
      comparison: { start: previousStart, end: calendarDay(year, month - 1, previousDay) } };
  }
}
export function statementPath(range) {
  if (!range) return null;
  return "/reports/statement?" + new URLSearchParams({ period: "custom", start: range.start, end: range.end });
}
export function trendBins(transactions, currency, start, end) {
  const days = (Date.parse(end) - Date.parse(start)) / 86_400_000;
  const monthly = days > 60;
  const yearly = days > 730;
  const rows = new Map();
  const bucket = (day) => yearly ? day.slice(0, 4) : monthly ? day.slice(0, 7) : day;
  const dateLabel = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", ...(yearly ? { year: "numeric" } :
    monthly ? { month: "short", year: "2-digit" } : { month: "short", day: "numeric" }) });
  if (monthly) {
    const [year, month] = start.split("-").map(Number);
    for (let index = 0; ; index++) {
      const day = yearly ? calendarDay(year + index, 1, 1) : calendarDay(year, month + index, 1);
      if (day > end) break;
      rows.set(bucket(day), { label: dateLabel.format(new Date(day)), income: 0, expense: 0 });
    }
  } else {
    for (let day = start; day <= end; day = offsetDays(day, 1)) {
      rows.set(day, { label: dateLabel.format(new Date(day)), income: 0, expense: 0 });
    }
  }
  for (const row of transactions) {
    if (row.currency !== currency) continue;
    const key = bucket(row.date);
    if (!rows.has(key)) rows.set(key, { label: dateLabel.format(new Date(row.date)), income: 0, expense: 0 });
    rows.get(key)[row.type] += row.amountMinor;
  }
  return [...rows.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, node]) => node);
}
export function percentChange(amount, previous, hasHistory) {
  return hasHistory && previous > 0 ? Math.round((amount - previous) / previous * 1000) / 10 : null;
}
