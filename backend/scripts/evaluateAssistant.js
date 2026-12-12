import { performance } from "node:perf_hooks";
import { fixtureContext, scenarios } from "./fixtures/assistantFixtures.js";
import { answerWalletQuestion } from "../services/groundedAssistant.js";

const report = [];
for (const [question, tool, range, expected, status = "answered"] of scenarios) {
  const start = performance.now();
  const answer = await answerWalletQuestion(fixtureContext(), { question });
  const actual = answer.facts?.rows || [];
  const matches = expected.every((row) => actual.some((candidate) =>
    Object.entries(row).every(([key, value]) => candidate[key] === value)));
  const expectedCurrencies = new Set(expected.map((row) => row.currency));
  const actualCurrencies = new Set(actual.map((row) => row.currency));
  const currency = expectedCurrencies.size === actualCurrencies.size && [...expectedCurrencies].every((code) => actualCurrencies.has(code));
  report.push({ question, tool: (answer.facts?.tool || null) === tool,
    date: !range || (answer.facts?.range.start === range[0] && answer.facts?.range.end === range[1]),
    currency, numerical: matches && (expected.length > 0 || !actual.length), status: answer.status === status,
    unsupportedClaim: answer.answer.includes("99999999") || answer.answer.includes("99,99,999") || answer.answer.includes("9,99,999.99"),
    latencyMs: performance.now() - start });
}

const request = { question: "How much did I spend last month?", allowExternalAI: true };
const baseline = await answerWalletQuestion(fixtureContext(), { question: request.question });
const adapter = [];
for (const [name, simulate] of [
  ["valid", async () => '{"guidance":"currencies"}'],
  ["fabricated figures", async () => '{"guidance":"99999999","amount":99999999}'],
  ["failure", async () => { throw Error("Provider unavailable"); }],
]) {
  const value = await answerWalletQuestion(fixtureContext(), request, simulate);
  const wallet = value.blocks.filter((block) => block.type !== "suggestion");
  adapter.push({ condition: name, mode: value.mode, preservesWalletFacts: JSON.stringify(wallet) === JSON.stringify(baseline.blocks),
    unsupportedClaim: value.answer.includes("99999999") });
}
const count = (key) => report.filter((row) => row[key]).length;
const times = report.map((row) => row.latencyMs).sort((a, b) => a - b);
const round = (value) => Math.round(value * 100) / 100;
console.log(JSON.stringify({
  dataset: "synthetic wallet slices; independent expected minor units; no customer data",
  deterministic: { count: report.length, toolSelection: count("tool"), dates: count("date"), currency: count("currency"),
    numerical: count("numerical"), correctFallback: count("status"), unsupportedClaims: count("unsupportedClaim"),
    latencyMs: { p50: round(times[Math.floor((times.length - 1) / 2)]), p95: round(times[Math.ceil(times.length * 0.95) - 1]) }, rows: report },
  gemini: { mode: "adapter simulation; no live provider calls by default", adapter },
}, null, 2));
