export const DAY = 86_400_000;
export const INDIA_OFFSET = 19_800_000;
export const CURRENCIES = Intl.supportedValuesOf("currency");
export const currencyDigits = (currency) =>
  new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
export const toMinor = (value, currency) => Math.round(Number(value) * 10 ** currencyDigits(currency));
export function parseMoneyInput(value, currency) {
  if (!CURRENCIES.includes(currency) || !["string", "number"].includes(typeof value)) return null;
  const decimal = String(value).trim();
  const digits = currencyDigits(currency);
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(decimal) || decimal.length > 24 || (decimal.split(".")[1]?.length ?? 0) > digits) return null;
  const minor = toMinor(decimal, currency);
  return Number.isSafeInteger(minor) && minor > 0 && minor <= 100_000_000_000 ? minor : null;
}
export const major = (minor, currency) => minor / 10 ** currencyDigits(currency);
export const dateKey = (date = new Date()) => new Date(+new Date(date) + INDIA_OFFSET).toISOString().slice(0, 10);
export const dateStart = (day) => new Date(+new Date(day + "T00:00:00Z") - INDIA_OFFSET);
export const plusDays = (day, n) => new Date(+new Date(day) + n * DAY).toISOString().slice(0, 10);
export const isDay = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(+new Date(s)) && new Date(s).toISOString().slice(0, 10) === s && s >= "1900-01-01" && s <= "2199-12-31";
export const incompletePaymentStatuses = ["pending", "failed", "refunded", "reversed"];
export function eligibleLedgerPayments() {
  return { source: { $ne: "simulation" }, paymentStatus: { $nin: incompletePaymentStatuses } };
}

export function completedLedger(asOf, range) {
  const date = range ? { $gte: dateStart(range.start), $lt: dateStart(plusDays(range.end, 1)) } : {};
  return { ...eligibleLedgerPayments(), date: { ...date, $lte: asOf } };
}
export const normalizeMerchant = (text) => String(text ?? "").normalize("NFKC").toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const httpError = (status, message) => Object.assign(new Error(message), { status, publicMessage: true });
export const endpoint = (handler) => async (req, res, next) => {
  try { await handler(req, res, next); } catch (error) { next(error); }
};
