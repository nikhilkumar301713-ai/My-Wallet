import { execFileSync } from "node:child_process";
import { deepEqual } from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { summarize } from "../backend/services/statements.js";

const baseline = process.argv[2] || "origin/main";
if (!/^[\w./-]+$/.test(baseline) || baseline.startsWith("-")) throw new Error("Use a local git revision.");
const original = execFileSync("git", ["show", baseline + ":backend/services/statements.js"], { encoding: "utf8" })
  .replace(/from "(\.{1,2}[/][^"]+)"/g, (_match, path) => 'from "' + new URL(path, new URL("../backend/services/", import.meta.url)).href + '"');
const { summarize: previous } = await import("data:text/javascript;base64," + Buffer.from(original).toString("base64"));

const currencies = Intl.supportedValuesOf("currency").slice(0, 40);
const rows = Array.from({ length: 20_000 }, (_, i) => ({ date: "2026-01-11", currency: currencies[i % currencies.length],
  amountMinor: ((i * 51) % 7000) + 100, category: i % 2 ? "Food" : "Transport", categoryId: "" + i % 2,
  type: i % 9 ? "expense" : "income" }));
const run = (fn) => fn(rows, [], { start: "2026-01-01", end: "2026-01-31" }, "INR", null);
deepEqual(run(previous), run(summarize));
const old = [];
const updated = [];
for (let i = 0; i < 40; i++) {
  for (const [fn, list] of i % 2 ? [[previous, old], [summarize, updated]] : [[summarize, updated], [previous, old]]) {
    const start = performance.now();
    run(fn);
    if (i >= 5) list.push(performance.now() - start);
  }
}
const result = (list) => {
  list.sort((a, b) => a - b);
  return { p50_ms: Number(list[17].toFixed(2)), p95_ms: Number(list[33].toFixed(2)) };
};
console.log(JSON.stringify({ baseline, transactions: rows.length, currencies: currencies.length,
  repetitions: old.length, baseline_result: result(old), revised_result: result(updated) }, null, 2));
