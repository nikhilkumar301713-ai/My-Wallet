export const DAY_MS = 86_400_000;

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function detectSpendingAnomalies(expenses, now = new Date()) {
  const recentStart = now.getTime() - 30 * DAY_MS;
  const groups = new Map();
  const alerts = [];
  let evaluatedCount = 0;

  for (const expense of [...expenses].sort((a, b) => a.date - b.date)) {
    const timestamp = expense.date.getTime();
    if (timestamp > now.getTime() || !Number.isFinite(expense.amount) || expense.amount <= 0) continue;

    const currency = expense.currency || "USD";
    const key = JSON.stringify([expense.categoryId, currency]);
    const history = groups.get(key) ?? [];
    if (timestamp >= recentStart) {
      const priorAmounts = history
        .filter((entry) => entry.date < expense.date && entry.date >= timestamp - 90 * DAY_MS)
        .map((entry) => entry.amount);
      if (priorAmounts.length >= 5) {
        evaluatedCount++;
        const typicalAmount = median(priorAmounts);
        const deviation = median(priorAmounts.map((amount) => Math.abs(amount - typicalAmount)));
        const threshold = typicalAmount + Math.max(3.5 * 1.4826 * deviation, 0.5 * typicalAmount);
        if (expense.amount > threshold) {
          alerts.push({
            id: expense.id,
            category: expense.category,
            currency,
            date: expense.date,
            amount: expense.amount,
            typicalAmount,
            historyCount: priorAmounts.length,
          });
        }
      }
    }
    history.push(expense);
    groups.set(key, history);
  }

  return { evaluatedCount, alerts: alerts.reverse() };
}
