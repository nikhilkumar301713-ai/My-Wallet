import { CURRENCIES, currencyDigits, isDay, plusDays } from "../utils/ledger.js";

export const defaultEntryZone = "Asia/Kolkata";
const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const weekdays = "sunday monday tuesday wednesday thursday friday saturday".split(" ");
const currencyPattern = "(?:₹|€|£|¥|[$]|\\bRs\\.?|\\b[A-Z]{3}\\b)";
const moneyPattern = new RegExp("(" + currencyPattern + ")?\\s*(?<![\\p{L}\\d])(?<!\\d[.,])(\\d+(?:,\\d+)*(?:\\.\\d+)?)(?![\\p{L}\\d]|[.,]\\d)\\s*(" + currencyPattern + ")?", "gu");
const timePattern = /\b(?:at\s+)?(\d{1,2}):([0-5]\d)(?:\s*(am|pm))?\b/i;
const datePattern = /\b(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}|\d{1,2}[\s-]+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)[\s,-]+\d{2,4})\b/i;

export function validEntryZone(value) {
  if (typeof value !== "string" || value.length > 100 || !/^[A-Za-z][A-Za-z_+\-/0-9]+$/.test(value)) return false;
  try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; }
}

function zonedParts(instant, zone) {
  const format = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return Object.fromEntries(format.formatToParts(instant).map(({ type, value }) => [type, value]));
}

export function entryLocalTime(instant, zone) {
  const { year, month, day, hour, minute } = zonedParts(instant, zone);
  return year + "-" + month + "-" + day + "T" + hour + ":" + minute;
}

export function entryInstant(local, zone) {
  if (typeof local !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local) ||
    !isDay(local.slice(0, 10)) || !validEntryZone(zone)) return null;
  const target = Date.parse(local + ":00Z");
  if (!Number.isFinite(target)) return null;
  const candidates = new Set();
  for (const hours of [-36, 0, 36]) {
    const probe = target + hours * 3600000;
    const offset = Date.parse(entryLocalTime(probe, zone) + ":00Z") - probe;
    const match = target - offset;
    if (entryLocalTime(match, zone) === local) candidates.add(match);
  }
  return candidates.size === 1 ? new Date([...candidates][0]) : null;
}

function normalizedDay(raw) {
  const parts = raw.match(/\d+|[A-Za-z]+/g);
  if (!parts || parts.length !== 3) return null;
  let [day, month, year] = parts;
  if (day.length === 4) [year, month, day] = parts;
  if (/[a-z]/i.test(month)) month = String(months.indexOf(month.slice(0, 3).toLowerCase()) + 1);
  if (year.length === 2) year = "20" + year;
  const result = year + "-" + month.padStart(2, "0") + "-" + day.padStart(2, "0");
  return isDay(result) ? result : null;
}

function currencyCode(raw) {
  if (!raw) return null;
  if (raw === "₹" || /^rs\.?$/i.test(raw)) return "INR";
  if (raw === "€") return "EUR";
  if (raw === "£") return "GBP";
  if (raw === "$" || raw === "¥") return "ambiguous";
  return CURRENCIES.includes(raw) ? raw : null;
}

function money(text, fallback) {
  return [...text.matchAll(moneyPattern)].flatMap((match) => {
    const [, prefix, raw, suffix] = match;
    if (text.slice(0, match.index).trimEnd().endsWith("-")) return [];
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d+)?$/.test(raw)) return [];
    const left = currencyCode(prefix), right = currencyCode(suffix);
    const currency = left && right && left !== right ? "ambiguous" : left || right;
    const digits = raw.split(".")[1]?.length || 0;
    const amount = Number(raw.replaceAll(",", ""));
    if (!Number.isFinite(amount) || amount <= 0 || digits > (currency === "ambiguous" ? 3 : currencyDigits(currency || fallback))) return [];
    return [{ amount, currency }];
  });
}

function blank(zone, type) {
  return { draft: { type, amount: null, currency: "", merchant: "", date: "", paymentMethod: "", note: "" },
    timezone: zone, warnings: [], fields: {} };
}

function put(result, field, value, source) {
  if (value === null || value === "") return;
  result.draft[field] = value;
  result.fields[field] = source;
}

function putMoney(result, value, preferred, source) {
  if (!value) {
    result.warnings.push("No single reliable amount was found. Enter the amount before saving.");
    return;
  }
  put(result, "amount", value.amount, source);
  if (value.currency === "ambiguous") result.warnings.push("The currency symbol is ambiguous. Choose its currency.");
  else {
    put(result, "currency", value.currency || preferred, value.currency ? source : "Account preference");
    if (!value.currency) result.warnings.push("Currency was prefilled from your account. Confirm it matches this purchase.");
  }
}

function payment(text) {
  const found = [["UPI", /\bupi\b/i], ["card", /\b(?:(?:credit|debit)\s+)?card\b/i],
    ["cash", /\bcash\b/i], ["bank transfer", /\b(?:bank transfer|neft|imps|rtgs)\b/i],
    ["wallet", /\b(?:digital )?wallet\b/i]].filter(([, pattern]) => pattern.test(text));
  return found.length === 1 ? found[0][0] : "";
}

export function parseDescription(input, preferred, zone, now = new Date()) {
  const text = input.trim().replace(/\binr\b/gi, "INR").replace(/\brs\b\.?/gi, (word) => word.endsWith(".") ? "Rs." : "Rs");
  const received = /^(received|earned|got|was paid)\b/i.test(text);
  const spent = /^(spent|paid|bought|purchased)\b/i.test(text);
  const result = blank(zone, received ? "income" : spent ? "expense" : "");
  if (!result.draft.type) result.warnings.push("Choose whether this is an expense or income.");
  else result.fields.type = "Description verb";
  const today = entryLocalTime(now, zone).slice(0, 10);
  const explicit = text.match(datePattern);
  const relative = text.toLowerCase().match(/\b(today|yesterday|(?:last\s+|on\s+)?(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday))\b/g) || [];
  let day = explicit ? normalizedDay(explicit[0]) : null;
  if (!explicit && relative.length === 1) {
    const phrase = relative[0];
    if (phrase === "today" || phrase === "yesterday") day = plusDays(today, phrase === "today" ? 0 : -1);
    else {
      const weekday = weekdays.indexOf(phrase.split(/\s+/).at(-1));
      let distance = (new Date(today).getUTCDay() - weekday + 7) % 7;
      if (distance === 0 && phrase.startsWith("last ")) distance = 7;
      day = plusDays(today, -distance);
    }
  }
  if (relative.length > 1 || (explicit && relative.length)) day = null;
  const time = text.match(timePattern);
  const hour = Number(time?.[1]);
  const meridiem = time?.[3]?.toLowerCase();
  const validHour = meridiem ? hour >= 1 && hour <= 12 : hour <= 23;
  const resolvedHour = meridiem ? hour % 12 + (meridiem === "pm" ? 12 : 0) : hour;
  const clock = time && validHour ? String(resolvedHour).padStart(2, "0") + ":" + time[2] : null;
  put(result, "date", day && (!time || clock) ? day + "T" + (clock || (day === today ? entryLocalTime(now, zone).slice(11) : "12:00")) : "",
    explicit ? "Description date" : "Relative date in " + zone);
  if (!day || (time && !clock)) result.warnings.push("Choose the transaction date and time.");
  else if (!time) result.warnings.push("No time was specified. Review the prefilled time.");
  const withoutDate = text.replace(datePattern, " ").replace(timePattern, " ");
  const amounts = money(withoutDate, preferred);
  putMoney(result, amounts.length === 1 ? amounts[0] : null, preferred, "Description amount");
  const description = text.replace(datePattern, " ").replace(/\b(?:(?:on|last)\s+)?(?:today|yesterday|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/gi, " ")
    .replace(timePattern, " ")
    .replace(/\s+(?:from|with|by|via|using|in)\s+(?:my\s+)?(?:credit card|debit card|card|upi|cash|bank transfer|wallet)\b/gi, " ")
    .replace(/^(received|earned|got|was paid|spent|paid|bought|purchased)\s+/i, "")
    .replace(moneyPattern, (match) => money(match, preferred).length ? " " : match)
    .replace(/^\s*(on|for|at|from)\s+/i, "").replace(/\b(?:on|for|at|from)\s*[.!?]?$/i, "")
    .replace(/[.!?]+$/, "").replace(/\s+/g, " ").trim();
  put(result, "merchant", description.slice(0, 100), "Purchase description");
  put(result, "note", input.trim(), "Original description");
  put(result, "paymentMethod", payment(text), "Description payment method");
  return result;
}

export function parseReceipt(text, preferred, zone, confidence) {
  const result = blank(zone, "expense");
  result.fields.type = "Receipt workflow";
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 160);
  const heading = lines.slice(0, 8).find((line) => /\p{L}/u.test(line) && !/^(?:tax\s+invoice|invoice|receipt|bill|customer copy|date|gstin|tel|phone|welcome|cash memo)\b/i.test(line) &&
    !/\d{3,}|(?:www\.|@)|(?:road|street|pincode)\b/i.test(line));
  put(result, "merchant", heading?.slice(0, 100) || "", "Receipt heading");
  if (!heading) result.warnings.push("Merchant name was not clear.");
  const dates = lines.flatMap((line) => {
    if (/\b(?:due|expiry|valid until|delivery)\b/i.test(line)) return [];
    const token = line.match(datePattern)?.[0];
    return token ? [normalizedDay(token)] : [];
  });
  const days = [...new Set(dates.filter(Boolean))];
  if (days.length === 1) {
    put(result, "date", days[0] + "T12:00", "Receipt date · day/month/year for numeric dates");
    result.warnings.push("Review the receipt date and the prefilled time.");
  } else result.warnings.push("No single reliable receipt date was found.");
  const totals = lines.flatMap((line, index) => {
    const label = line.match(/^(grand total|net (?:amount|total|payable)|amount (?:payable|due|paid)|total payable|total amount|total)\b(.*)/i);
    if (!label || /^(?:\s*(?:items|tax|gst|saving|discount|before|qty|quantity))\b/i.test(label[2])) return [];
    const values = money(label[2], preferred);
    const next = lines[index + 1] || "";
    return [{ priority: /^total$/i.test(label[1]) ? 1 : 2,
      value: values.length === 1 ? values[0] : !values.length && /^\s*(?:₹|Rs\.?|[A-Z]{3})?\s*[\d,.]+\s*$/.test(next) ?
        money(next, preferred)[0] : null }];
  });
  const strongest = totals.filter((row) => row.priority === Math.max(...totals.map((item) => item.priority)));
  const unique = new Set(strongest.map((row) => JSON.stringify(row.value)));
  putMoney(result, confidence >= 50 && unique.size === 1 ? strongest[0].value : null, preferred, "Receipt total label");
  if (confidence < 70) result.warnings.push("The scan quality was low. Compare every field with the receipt.");
  const taxes = lines.flatMap((line) => {
    const label = line.match(/^(?:total tax|tax amount|tax|gst amount|vat amount|vat|gst)\b(.*)/i);
    if (!label) return [];
    const entries = money(label[1].replace(/\d+(?:\.\d+)?\s*%/g, ""), result.draft.currency || preferred);
    return entries.length === 1 ? entries : [];
  });
  result.tax = taxes.length === 1 && taxes[0].currency !== "ambiguous" ? taxes[0].amount : null;
  put(result, "paymentMethod", payment(text), "Receipt payment label");
  result.lineItems = lines.filter((line) => /\p{L}.*\d[.,]\d{2}\s*$/u.test(line) && !/date|total|payable|amount|tax|gst|vat|change|discount|round|cash|card|upi/i.test(line))
    .slice(0, 12).map((line) => line.slice(0, 120));
  return result;
}
