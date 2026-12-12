export const baselineDays = 84;
const sum = (values) => values.reduce((total, value) => total + value, 0);
const average = (values) => values.length ? sum(values) / values.length : 0;

const methods = {
  baseline: (history) => sum(history.slice(-baselineDays)) / baselineDays,
  recentMean: (history) => average(history.slice(-28)),
  weighted: (history) => {
    const window = history.slice(-baselineDays);
    const weights = window.map((_, index) => 2 ** ((index + 1 - window.length) / 14));
    return sum(window.map((value, index) => value * weights[index])) / (sum(weights) || 1);
  },
  weekday: (history, offset) => {
    const window = history.slice(-56);
    const weekday = window.filter((_, index) => (window.length + offset - index) % 7 === 0);
    return average(weekday) * 0.75 + average(window) * 0.25;
  },
};
export const modelNames = Object.keys(methods);
export const modelLabels = {
  baseline: "84-day average",
  recentMean: "28-day average",
  weighted: "Recency-weighted average",
  weekday: "Weekday pattern with a pooled average",
};

export function activeWeeks(history) {
  let count = 0;
  for (let end = history.length; end > 0; end -= 7) {
    if (history.slice(Math.max(0, end - 7), end).some((amount) => amount > 0)) count++;
  }
  return count;
}

export function hasHistory(history) {
  return history.length >= 28 && activeWeeks(history.slice(-baselineDays)) >= 4;
}

export function project(model, history, days) {
  const method = methods[model];
  return Array.from({ length: days }, (_, index) => Math.round(method(history, index)));
}

export function baselineTotal(history, days = 30) {
  return hasHistory(history) ? Math.round(methods.baseline(history) * days) : null;
}

export function selectModel(history) {
  if (!hasHistory(history)) return null;
  const origins = [28, 21, 14, 7].map((length) => history.length - length)
    .filter((origin) => hasHistory(history.slice(0, origin)));
  if (origins.length < 2) return "recentMean";
  let best = "baseline";
  let bestError = Infinity;
  for (const name of modelNames) {
    const error = sum(origins.map((origin) => Math.abs(sum(project(name, history.slice(0, origin), 7)) -
      sum(history.slice(origin, origin + 7)))));
    if (error < bestError) {
      best = name;
      bestError = error;
    }
  }
  return best;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function amountSignal(value, history, basis, method) {
  if (history.length < 8) return null;
  const middle = median(history);
  const mad = median(history.map((amount) => Math.abs(amount - middle)));
  const threshold = Math.ceil(middle + Math.max(4 * 1.4826 * mad, middle * 0.75));
  return value > threshold ? { kind: "amount", basis, method, typical: Math.round(middle), threshold, samples: history.length } : null;
}

function frequencySignal(date, previous) {
  const week = 7 * 86_400_000;
  const weeks = Array(8).fill(0);
  let priorCount = 0;
  for (const row of previous) {
    const index = Math.floor((date - row.at) / week);
    if (index === 0) priorCount++;
    if (index > 0 && index <= weeks.length) weeks[index - 1]++;
  }
  if (weeks.filter(Boolean).length < 4) return null;
  const typical = median(weeks);
  const mad = median(weeks.map((count) => Math.abs(count - typical)));
  const threshold = Math.floor(typical + Math.max(4 * 1.4826 * mad, 2, typical)) + 1;
  if (priorCount + 1 !== threshold) return null;
  return { kind: "frequency", basis: "merchant", method: "weekly-median-mad", typical, threshold, samples: weeks.length, count: threshold };
}

// Callers pass only eligible expenses, sorted by date and then transaction ID.
export function detectUnusual(rows, since, method = "combined") {
  const byCategory = new Map();
  const byMerchant = new Map();
  const result = [];
  const lookback = 84 * 86_400_000;
  for (const row of rows) {
    const categoryKey = row.currency + "/" + row.category;
    const merchantKey = row.currency + "/" + row.merchantKey;
    const category = byCategory.get(categoryKey) || [];
    const merchant = row.merchantKey ? byMerchant.get(merchantKey) || [] : [];
    if (row.at >= since) {
      const recent = (group) => group.filter((entry) => row.at - entry.at <= lookback && entry.at < row.at);
      const categoryRows = recent(category);
      const merchantRows = recent(merchant);
      const signals = [];
      if (method !== "merchant") {
        signals.push(amountSignal(row.amountMinor, categoryRows.map((entry) => entry.amountMinor), "category", "median-mad"));
      }
      if (method !== "category") {
        signals.push(amountSignal(row.amountMinor, merchantRows.map((entry) => entry.amountMinor), "merchant", "median-mad"));
      }
      if (method === "combined" && row.merchantKey) signals.push(frequencySignal(row.at, merchantRows));
      const reasons = signals.filter(Boolean);
      if (reasons.length) result.push({ ...row, reasons });
    }
    category.push(row);
    byCategory.set(categoryKey, category);
    if (row.merchantKey) {
      merchant.push(row);
      byMerchant.set(merchantKey, merchant);
    }
  }
  return result;
}

export function budgetRisk({ spentMinor, knownMinor, projectedMinor }, limitMinor) {
  if (spentMinor > limitMinor) return "exceeded";
  if (knownMinor > limitMinor || projectedMinor > limitMinor) return "likely";
  if (projectedMinor === null) return "insufficient";
  return projectedMinor >= limitMinor * 0.85 ? "approaching" : "on-track";
}
