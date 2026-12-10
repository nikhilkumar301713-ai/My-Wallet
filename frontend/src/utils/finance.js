export const supportedCurrencies = Intl.supportedValuesOf("currency");

export const indiaDay = (date = new Date()) => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
}).format(date);
export const moneyDigits = (currency) => new Intl.NumberFormat("en-IN", { style: "currency", currency })
  .resolvedOptions().maximumFractionDigits;
export const toMinor = (value, currency) => Math.round(Number(value) * 10 ** moneyDigits(currency));
export const fromMinor = (value, currency) => value / 10 ** moneyDigits(currency);
export const formatMoney = (value, currency, options) => new Intl.NumberFormat("en-IN", { style: "currency", currency, ...options })
  .format(fromMinor(value, currency));
export const errorMessage = (error) =>
  typeof error.response?.data?.message === "string" ? error.response.data.message : "Could not complete the request.";
export function downloadFile(blob, filename) {
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
