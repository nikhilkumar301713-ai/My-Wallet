import { baselineTotal, detectUnusual, modelNames, project, selectModel } from "../services/spendingModels.js";

const sum = (values) => values.reduce((total, value) => total + value, 0);
const rounded = (value) => Math.round(value * 100) / 100;

function randomSource(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

function fixture() {
  const noise = randomSource(4172026);
  const row = (effect) => Array.from({ length: 370 }, (_, i) =>
    Math.max(0, Math.round(effect(i) * (0.7 + noise() * 0.6))));
  return {
    Groceries: row((i) => (i % 7 === 5 ? 79000 : 10500) + (i >= 190 ? 10000 : 0)),
    Transit: row((i) => i % 7 < 5 ? 9200 + i * 45 : 750),
    Dining: row((i) => i % 7 === 5 || i % 7 === 6 ? 42000 : 4800),
    Shopping: row((i) => i % 17 === 0 ? 75000 : i % 3 === 0 ? 5500 : 0),
  };
}

function scores(pairs) {
  const errors = pairs.map(([expected, forecast]) => forecast - expected);
  const absolute = sum(errors.map(Math.abs));
  const magnitude = sum(pairs.map(([expected]) => Math.abs(expected)));
  return { n: pairs.length, maeMinor: rounded(absolute / pairs.length),
    rmseMinor: rounded(Math.sqrt(sum(errors.map((error) => error ** 2)) / pairs.length)),
    wapePercent: magnitude ? rounded(100 * absolute / magnitude) : null };
}

const dataset = fixture();
const categories = Object.keys(dataset);
const methods = [...modelNames, "selected"];
const origins = [160, 190, 220, 250, 280, 310, 340];
const selectedModels = {};
const forecasting = Object.fromEntries([7, 30].map((horizon) => {
  const categoryResults = Object.fromEntries(categories.map((name) => [name, Object.fromEntries(methods.map((method) => [method, []]))]));
  const walletResults = Object.fromEntries(methods.map((method) => [method, []]));
  for (const origin of origins) {
    const actuals = [];
    const totals = Object.fromEntries(methods.map((method) => [method, 0]));
    for (const name of categories) {
      const input = dataset[name].slice(0, origin);
      const actual = sum(dataset[name].slice(origin, origin + horizon));
      const choice = selectModel(input);
      if (horizon === 7) selectedModels[choice] = (selectedModels[choice] || 0) + 1;
      actuals.push(actual);
      for (const method of methods) {
        const prediction = method === "baseline" ? baselineTotal(input, horizon) :
          sum(project(method === "selected" ? choice : method, input, horizon));
        categoryResults[name][method].push([actual, prediction]);
        totals[method] += prediction;
      }
    }
    for (const method of methods) walletResults[method].push([sum(actuals), totals[method]]);
  }
  const totals = Object.fromEntries(methods.map((method) => [method, scores(walletResults[method])]));
  const byCategory = Object.fromEntries(categories.map((name) => [name,
    Object.fromEntries(methods.map((method) => [method, scores(categoryResults[name][method])]))]));
  return [horizon, { totals, byCategory }];
}));

function anomalyFixture() {
  const noise = randomSource(920);
  const day = 86_400_000;
  const rows = [];
  const labels = new Set();
  function add(merchant, category, time, amount, label = false) {
    const id = "expense-" + rows.length;
    rows.push({ id, merchantKey: merchant, category, currency: "INR", at: time * day, amountMinor: amount });
    if (label) labels.add(id);
  }
  for (let index = 0; index < 16; index++) {
    for (const [merchant, category, scale] of [["market", "Groceries", 15000], ["taxi", "Transit", 8500],
      ["cafe", "Dining", 9000], ["restaurant", "Dining", 32000]]) {
      const amount = Math.round(scale * (0.78 + noise() * 0.44));
      add(merchant, category, index * 7 + 1, amount);
    }
  }
  add("market", "Groceries", 112.25, 95000, true);
  add("cafe", "Dining", 113.3, 72000, true);
  add("restaurant", "Dining", 114, 47000);
  add("taxi", "Transit", 114.2, 8500);
  add("taxi", "Transit", 114.4, 8400);
  add("taxi", "Transit", 114.6, 8300, true);
  add("new bakery", "Dining", 115, 27000);
  add("market", "Groceries", 117, 15200);
  add("travel", "Transit", 118, 58000, true);
  rows.sort((a, b) => a.at - b.at);
  return Object.fromEntries(["category", "merchant", "combined"].map((method) => {
    const predicted = detectUnusual(rows, 97 * day, method);
    const tp = predicted.filter((row) => labels.has(row.id)).length;
    return [method, { tp, fp: predicted.length - tp, fn: labels.size - tp,
      precision: predicted.length ? rounded(tp / predicted.length) : null, recall: rounded(tp / labels.size) }];
  }));
}

const coldStart = Object.fromEntries([0, 7, 14, 21, 28, 35].map((days) => {
  const dense = Array(days).fill(100);
  const selected = selectModel(dense);
  const baseline = baselineTotal(dense, 7);
  return [days, { dense: selected,
    denseBaselineErrorMinor: baseline === null ? null : Math.abs(baseline - 700),
    denseSelectedErrorMinor: selected === null ? null : Math.abs(sum(project(selected, dense, 7)) - 700),
    sparse: selectModel(Array.from({ length: days }, (_, i) => i % 14 === 0 ? 500 : 0)),
  }];
}));
console.log(JSON.stringify({ data: "Deterministic synthetic INR expenses; no real wallet data", origins, forecasting,
  selectedModels, coldStart, anomalies: anomalyFixture() }, null, 2));
