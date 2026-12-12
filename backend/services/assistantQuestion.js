import { addMonths } from "./bills.js";
import { statementRange } from "./statements.js";
import { CURRENCIES, DAY, dateKey, isDay, normalizeMerchant, plusDays } from "../utils/ledger.js";

const names = "january february march april may june july august september october november december".split(" ");
const months = new RegExp("\\b(?:" + names.join("|") + ")(?:\\s+(\\d{4}))?\\b", "gi");
const rangeOf = (period, anchor) => statementRange({ period, anchor });
const shortRange = (start, end) => ({ period: "custom", start, end });
const daysApart = (start, end) => Math.round((Date.parse(end) - Date.parse(start)) / DAY);

function spokenRange(question, now, upcoming) {
  const today = dateKey(now);
  if (/\b\d{1,2}[/.]\d{1,2}[/.]\d{2,4}\b/.test(question)) return null;
  const yearToken = question.match(/\b(?:during|in|for)\s+(\d{4})(?![-\d])/);
  const explicit = [...question.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)].map((item) => item[0]);
  const monthTokens = [...question.matchAll(months)].filter((item) => item[0].toLowerCase() !== "may" ||
    /\b(?:in|during|for)\s+may\b/i.test(question) || item[1]);
  const relative = [...question.matchAll(/\b(?:(?:this|last|previous|next)\s+(?:week|month|quarter|year)|today|yesterday|tomorrow|(?:last|past|next)\s+\d+\s+days)\b/gi)].map((hit) => hit[0]);
  if ((explicit.length ? 1 : 0) + monthTokens.length + relative.length + Number(Boolean(yearToken && !monthTokens.length)) > 1 || explicit.length > 2) return null;
  if (explicit.length) {
    if (explicit.some((day) => !isDay(day)) || (explicit.length === 2 && !/\b(?:through|to|and)\b/.test(question))) return null;
    return shortRange(explicit[0], explicit[1] || explicit[0]);
  }
  if (yearToken && !monthTokens.length) {
    const anchor = yearToken[1] + "-01-01";
    return isDay(anchor) ? rangeOf("yearly", anchor) : null;
  }
  if (monthTokens.length) {
    const [, specifiedYear] = monthTokens[0];
    const month = names.indexOf(monthTokens[0][0].toLowerCase().split(/\s/)[0]) + 1;
    const currentMonth = Number(today.slice(5, 7));
    const year = specifiedYear || Number(today.slice(0, 4)) + (upcoming && month < currentMonth ? 1 :
      !upcoming && month > currentMonth ? -1 : 0);
    const anchor = year + "-" + String(month).padStart(2, "0") + "-01";
    return isDay(anchor) ? rangeOf("monthly", anchor) : null;
  }
  if (!relative.length && /\b(?:ago|between|past \w+ (?:weeks?|months?|years?))\b/.test(question)) return null;
  if (!relative.length) return upcoming ? shortRange(today, plusDays(today, 6)) : rangeOf("monthly", today);
  const [word, unit, trailing] = relative[0].toLowerCase().split(/\s+/);
  const offset = word === "next" ? 1 : word === "this" ? 0 : -1;
  if (!unit) return shortRange(plusDays(today, word === "yesterday" ? -1 : word === "tomorrow" ? 1 : 0),
    plusDays(today, word === "yesterday" ? -1 : word === "tomorrow" ? 1 : 0));
  if (trailing === "days") {
    const count = Number(unit);
    if (count < 1 || count > 366) return null;
    return offset === 1 ? shortRange(plusDays(today, 1), plusDays(today, count)) : shortRange(plusDays(today, 1 - count), today);
  }
  const period = { week: "weekly", month: "monthly", quarter: "quarterly", year: "yearly" }[unit];
  const base = rangeOf(period, today);
  const anchor = unit === "week" ? plusDays(base.start, offset * 7) :
    addMonths(base.start, offset * { month: 1, quarter: 3, year: 12 }[unit]);
  return rangeOf(period, anchor);
}

function categoryMatches(value, categories) {
  const text = " " + normalizeMerchant(value) + " ";
  const aliases = new Map([["Food & Dining", ["food", "dining"]], ["Transportation", ["transport", "travel costs"]],
    ["Bills & Utilities", ["utilities", "utility"]]]);
  return categories.filter((row) => [row.name, ...(aliases.get(row.name) || [])]
    .some((term) => text.includes(" " + normalizeMerchant(term) + " ")));
}

function currencyFrom(question, selected) {
  const currencies = new Set([...question.matchAll(/\b[A-Z]{3}\b/g)].map((hit) => hit[0]).filter((code) => CURRENCIES.includes(code)));
  for (const match of question.matchAll(/\b(?:in|currency)\s+([a-z]{3})\b/gi)) {
    if (CURRENCIES.includes(match[1].toUpperCase())) currencies.add(match[1].toUpperCase());
  }
  for (const [pattern, code] of [[/₹|\brupees?\b/i, "INR"], [/€|\beuros?\b/i, "EUR"], [/£|\bpounds? sterling\b/i, "GBP"]]) {
    if (pattern.test(question)) currencies.add(code);
  }
  if (currencies.size > 1 || (!currencies.size && !selected && /[$¥]|\bdollars?\b/i.test(question))) return false;
  return [...currencies][0] || selected || null;
}

const kind = (tool, params) => ({ tool, params });
const clarify = (message) => ({ clarify: message });
export function planWalletQuestion(question, { now = new Date(), currency, categories = [] } = {}) {
  const value = question.trim().replace(/\s+/g, " ");
  const text = value.toLowerCase();
  if (/\b(?:another|other|different|someone else's)\s+(?:(?:user|person)\s+)?(?:account|wallet)\b|\b(?:user|account)[ _-]?id\b|\b(?:show|fetch|dump)\s+(?:all users|every account)\b/.test(text)) {
    return { refuse: "This assistant can only read financial information from your signed-in wallet." };
  }
  if (/^(?:(?:please|can you|could you)\s+)*(?:pay|delete|edit|create|add|transfer|buy|sell|invest|change|execute|write|modify)\b|\b(?:which|what)\s+(?:stock|fund|investment)\s+(?:should|to)\b/.test(text)) {
    return { refuse: "The assistant can explain your wallet records. It cannot make changes, move money, or recommend investments." };
  }
  const unquoted = value.replace(/["“][^"”]+["”]/g, " ");
  const unit = currencyFrom(unquoted, currency);
  if (unit === false) return clarify("Which currency should I use? Give a code such as INR, USD, or JPY.");
  const today = dateKey(now);
  const bill = /\bbills?\b.*\b(?:due|upcoming|next|scheduled)\b|\b(?:upcoming|scheduled)\b.*\bbills?\b/.test(text);
  const comparison = /\bcompar(?:e|ison)\b|\b(?:increase|decrease|higher|lower)\b.*\b(?:spend|expense)|\b(?:spend|expense).*?\b(?:increase|decrease|higher|lower)\b/.test(text);
  const matches = categoryMatches(value, categories);
  if (matches.length > 1) return clarify("Which single expense category should I use?");
  const category = matches[0];
  if (comparison) {
    const comparisonText = unquoted.toLowerCase();
    const clean = comparisonText.replace(/\b(?:this|last|previous) month\b/g, "");
    if (/\b(?:week|quarter|year|days|tomorrow|yesterday)\b|\d{4}|\b(?:january|february|march|april|june|july|august|september|october|november|december)\b/.test(clean)) {
      const parts = comparisonText.split(/\s+(?:with|versus|vs\.?)\s+/);
      const mentioned = /\b(?:last|this|previous|past|next|today|yesterday|january|february|march|april|may|june|july|august|september|october|november|december)\b|\d{4}/;
      const windows = parts.length === 2 && parts.every((part) => mentioned.test(part)) ? parts.map((part) => spokenRange(part, now, false)) : [];
      if (windows.length !== 2 || windows.some((range) => !range || range.start > today || range.end < range.start || daysApart(range.start, range.end) > 366)) {
        return clarify("Which two periods should I compare? Try “this month with last month” or “November 2026 versus October 2026”.");
      }
      const [range, prior] = windows.map((period) => shortRange(period.start, period.end > today ? today : period.end));
      return kind("compare_periods", { range, prior, currency: unit, ...(category && { category: String(category._id) }) });
    }
    const start = today.slice(0, 7) + "-01";
    const prior = addMonths(start, -1);
    const priorEnd = plusDays(prior, Math.min(daysApart(prior, plusDays(start, -1)), Number(today.slice(8)) - 1));
    const end = plusDays(start, daysApart(prior, priorEnd));
    if (/\b(?:at|merchant)\s+["“]/.test(text)) return clarify("Ask about one period at a time to compare an individual merchant’s totals.");
    const common = { range: shortRange(start, end), prior: shortRange(prior, priorEnd), currency: unit,
      ...(category && { category: String(category._id) }) };
    return kind("compare_periods", common);
  }
  let range = spokenRange(unquoted.toLowerCase(), now, bill);
  if (!range || range.start > range.end) return clarify("Which date range should I use? Try “last month” or use two ISO dates such as 2026-01-01 through 2026-01-31.");
  if (daysApart(range.start, range.end) > 366) return clarify("Choose a period of one year or less.");
  const params = { range, currency: unit };
  if (bill) {
    if (range.end < today) return clarify("For upcoming bills, choose a range that includes today or future dates.");
    if (range.start < today) range = shortRange(today, range.end);
    if (daysApart(range.start, range.end) > 30) return clarify("Choose an upcoming bill window of at most 31 days.");
    return kind("get_upcoming_bills", { ...params, range });
  }
  if (/\b(?:unusual|anomal(?:y|ies)|flagged)\b/.test(text)) {
    const earliest = plusDays(today, -29);
    const hasPeriod = /\b(?:week|month|year|quarter|days|today|yesterday|tomorrow)\b|\d{4}|\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\b/.test(text);
    const requested = hasPeriod ? range : shortRange(earliest, today);
    if (requested.start < earliest || requested.start > today) return clarify("The review queue covers the most recent 30 days. Choose a date in that window.");
    return kind("get_unusual_expenses", { ...params, range: shortRange(requested.start, requested.end > today ? today : requested.end) });
  }

  const budget = /\bbudgets?\b/.test(text);
  const forecast = /\b(?:forecast|projected|projection|likely to exceed|overspend)\b/.test(text);
  if (budget) {
    if (!category) return clarify("Which budget category should I use? For example, Food & Dining or Shopping.");
    if (range.start.slice(0, 7) !== range.end.slice(0, 7)) return clarify("Which one calendar month should I use for the budget?");
    if (forecast && range.start.slice(0, 7) !== today.slice(0, 7)) return clarify("Budget projections are available for the current month.");
    return kind("get_budget_status", { ...params, range: rangeOf("monthly", range.start), category: String(category._id), forecast });
  }
  if (forecast) {
    const horizon = /\b(?:next (?:7 days|week)|7.day)\b/.test(text) ? "next7" :
      /\b(?:next 30 days|30.day)\b/.test(text) ? "next30" : "month";
    if (/\b(?:last|previous|past)\b|\bnext (?:month|quarter|year)\b|\d{4}-/.test(text)) return clarify("Choose a current forecast: month-end, next 7 days, or next 30 days.");
    const end = horizon === "month" ? rangeOf("monthly", today).end : plusDays(today, horizon === "next7" ? 6 : 29);
    return kind("get_spending_forecast", { range: shortRange(horizon === "month" ? today.slice(0, 7) + "-01" : today, end),
      currency: unit, horizon, ...(category && { category: String(category._id) }) });
  }

  const id = value.match(/\btransaction\s+(?:#|id[: ]+)?([0-9a-f]{24})\b/i);
  if (id) return kind("get_transaction_details", { range, currency: unit, id: id[1].toLowerCase() });
  if (range.start > today) return clarify("That period has not started. Ask about a completed period, upcoming bills, or a forecast.");
  if (range.end > today) range = shortRange(range.start, today);
  const top = text.match(/\btop\s+(one|two|three|four|five|six|seven|eight|nine|ten|\d{1,3})\b/)?.[1];
  const numeric = top ? Number(top) || "one two three four five six seven eight nine ten".split(" ").indexOf(top) + 1 : 5;
  if (numeric < 1 || numeric > 10) return clarify("Choose between 1 and 10 ranked results.");
  if (/\b(?:top|highest|largest|most)\b/.test(text) && /\bmerchants?\b/.test(text))
    return kind("get_merchant_breakdown", { range, currency: unit, count: numeric, ...(category && { category: String(category._id) }) });
  if (/\b(?:category|categories)\b/.test(text) && /\b(?:largest|highest|which|top|breakdown|by|most)\b/.test(text))
    return kind("get_category_breakdown", { range, currency: unit, count: /\b(?:which|highest|largest|most)\b/.test(text) ? 1 : numeric });
  const merchant = value.match(/\b(?:at|with|from|merchant)\s+["“]([^"”]+)["”]/i)?.[1] ||
    value.match(/\b(?:spent|spend|spending|expenses?|paid)\b.*?\b(?:at|with)\s+(.+?)(?=\s+(?:in|during|on|last|this|yesterday|today|between)\b|[?]?$)/i)?.[1]?.trim();
  if (/\b(?:spend|spent|spending|expense|expenses|paid|outflow)\b/.test(text)) {
    if (!category && !merchant && /\b(?:on|for)\s+(?!\d{4}-|today\b|yesterday\b|this\b|last\b|the\b|a\b|an\b)\p{L}/u.test(text))
      return clarify("Which wallet category do you mean? You can also ask about a merchant by putting its exact name in quotes after “at”.");
    const scoped = { range, currency: unit, ...(category && { category: String(category._id) }),
      ...(merchant && { merchant: normalizeMerchant(merchant).slice(0, 100) }) };
    return kind("get_spending_summary", scoped);
  }
  return clarify("Ask about recorded spending, a category or merchant, a budget, an upcoming bill, or a wallet forecast.");
}
