import { getGeminiModel } from "../configs/gemini.js";
import { planWalletQuestion } from "./assistantQuestion.js";
import { runWalletTool } from "./assistantTools.js";
import { currencyDigits } from "../utils/ledger.js";

const riskNames = {
  exceeded: "already over budget", likely: "projected to exceed the limit", approaching: "approaching the limit",
  insufficient: "insufficient history", "on-track": "on track", "review-bills": "bill matching still needs review",
};
const hints = {
  currencies: "Review each currency separately. This answer does not use exchange rates.",
  records: "Check the wallet statement for details behind these recorded amounts.",
  budget: "Review the category budget alongside upcoming commitments.",
  bills: "Check the bill schedule and its linked payments before making a payment.",
  forecast: "Use the projection for planning and review it again as new expenses are recorded.",
  alerts: "Compare each flagged purchase with your records before deciding whether it is expected.",
};
const hintByTool = {
  get_budget_status: "budget", get_upcoming_bills: "bills", get_spending_forecast: "forecast", get_unusual_expenses: "alerts",
};

const money = (minor, currency) => {
  if (!Number.isSafeInteger(minor)) return "Amount unavailable";
  const digits = currencyDigits(currency);
  const amount = BigInt(Math.abs(minor));
  const base = 10n ** BigInt(digits);
  const decimal = (minor < 0 ? "-" : "") + (amount / base) +
    (digits ? "." + String(amount % base).padStart(digits, "0") : "");
  const formatter = new Intl.NumberFormat("en-IN", { style: "currency", currency,
    minimumFractionDigits: digits, maximumFractionDigits: digits });
  const parts = formatter.formatToParts(decimal);
  const explicit = parts.some((part) => part.type === "currency" && part.value === currency);
  return parts.filter((part) => !explicit || part.type !== "currency").map((part) => part.value).join("").trim() + " " + currency;
};

function changePercent(delta, prior) {
  const denominator = BigInt(prior);
  const rounded = (BigInt(Math.abs(delta)) * 1000n + denominator / 2n) / denominator;
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 })
    .format(String(rounded / 10n) + "." + String(rounded % 10n));
}
const rangeText = ({ start, end }) => start === end ? start : start + " through " + end;
const label = (text) => String(text || "").replace(/[\p{Cc}\p{Cf}]/gu, " ").slice(0, 100);
const line = (type, text) => ({ type, text });
const noResult = (text) => [line("notice", text)];

export function renderWalletFacts(facts) {
  const { rows, tool, range } = facts;
  const period = rangeText(range);
  const unit = facts.currency ? " in " + facts.currency : "";
  if (!rows.length) {
    const message = {
      get_budget_status: "There is no matching category budget" + unit + " for that month.",
      get_upcoming_bills: "There are no unpaid bills in the selected window" + unit + ".",
      get_spending_forecast: "There is not enough matching wallet history for a spending forecast" + unit + ".",
      get_unusual_expenses: "There are no unusual expenses in the current review queue" + unit + ".",
      get_transaction_details: "No matching transaction is available in your wallet.",
    }[tool];
    return noResult(message || "There are no matching recorded expenses" + unit + " from " + period + ".");
  }
  const header = {
    get_spending_summary: "Recorded expenses" + (facts.scope ? " · " + label(facts.scope) : "") + " · " + period,
    get_category_breakdown: "Highest recorded expenses by category and currency · " + period,
    get_merchant_breakdown: "Highest recorded expenses by merchant and currency" + (facts.scope ? " · " + label(facts.scope) : "") + " · " + period,
    compare_periods: tool === "compare_periods" ? "Recorded expenses" + (facts.scope ? " · " + label(facts.scope) : "") +
      " · " + rangeText(facts.sources[0].range) + " versus " + rangeText(facts.sources[1].range) : "",
    get_budget_status: "Category budget · " + period,
    get_upcoming_bills: "Unpaid bill occurrences · " + period,
    get_spending_forecast: "Spending forecast" + (facts.scope ? " · " + label(facts.scope) : "") + " · " + period,
    get_unusual_expenses: "Unusual expenses awaiting review · " + period,
    get_transaction_details: "Wallet transaction",
  }[tool];
  const blocks = [line("heading", header)];
  for (const row of rows) {
    const show = (value) => money(value, row.currency);
    if (tool === "get_spending_summary") blocks.push(line("recorded", show(row.amountMinor) + " across " + row.count + " recorded expense" + (row.count === 1 ? "." : "s.")));
    if (tool === "get_category_breakdown" || tool === "get_merchant_breakdown") blocks.push(line("recorded", label(row.label) + " · " + show(row.amountMinor)));
    if (tool === "compare_periods") {
      const delta = row.deltaMinor;
      const difference = delta === 0 ? "No change." : (delta > 0 ? "Increase of " : "Decrease of ") + show(Math.abs(delta)) + ".";
      const percent = row.priorMinor > 0 && delta !== 0 ?
        " (" + changePercent(delta, row.priorMinor) + "%)" : "";
      blocks.push(line("recorded", show(row.currentMinor) + " now versus " + show(row.priorMinor) + " before. " +
        (percent ? difference.slice(0, -1) + percent + "." : difference)));
      for (const driver of row.drivers)
        blocks.push(line("recorded", label(driver.label) + " contributed " + show(Math.abs(driver.deltaMinor)) +
          (driver.deltaMinor > 0 ? " in additional recorded spending." : " in lower recorded spending.")));
    }
    if (tool === "get_budget_status") {
      blocks.push(line("recorded", label(row.category) + " · " + show(row.actualMinor) + " spent of " + show(row.limitMinor) + ". " +
        (row.remainingMinor < 0 ? show(-row.remainingMinor) + " over the limit." : show(row.remainingMinor) + " remaining.")));
      if (facts.sources.some((item) => item.kind === "forecast")) blocks.push(line("forecast",
        row.projectedMinor === null ? "A full projection is unavailable" + (row.risk ? " · " + riskNames[row.risk] : "") + "." :
          "Projected month-end spending " + show(row.projectedMinor) + (row.risk ? " · " + riskNames[row.risk] : "") + "."));
    }
    if (tool === "get_upcoming_bills") blocks.push(line("scheduled", label(row.label) + " · due " + row.date + " · " +
      show(row.outstandingMinor) + " outstanding" + (row.scheduledInsideMinor > 0 ? " (" + show(row.scheduledInsideMinor) +
        " of that balance already has a scheduled payment)" : "") + "."));
    if (tool === "get_spending_forecast") {
      blocks.push(line("recorded", "Recorded in this period: " + show(row.actualMinor) + "."));
      blocks.push(line("scheduled", "Scheduled ledger entries: " + show(row.scheduledMinor) + ". Outstanding bills: " +
        show(row.recurringMinor === null || row.otherBillMinor === null ? null : row.recurringMinor + row.otherBillMinor) + "."));
      blocks.push(line("forecast", row.ambiguous ? "Resolve ambiguous bill matches before combining projections." :
        row.projectedMinor === null ? "There is not enough history for a full estimate." :
          "Projected total " + show(row.projectedMinor) + " including " + show(row.predictedMinor) + " in estimated variable spending." +
          (row.partial ? " Some categories have insufficient history." : "")));
    }
    if (tool === "get_unusual_expenses") blocks.push(line("recorded", label(row.merchant) + " · " + row.date + " · " +
      show(row.amountMinor) + " · " + (row.reasons.some((reason) => reason.kind === "frequency") ?
        "Higher frequency than usual." : "Amount differs from prior spending.")));
    if (tool === "get_transaction_details") blocks.push(line(row.status, label(row.label) + " · " + row.date + " · " +
      show(row.amountMinor) + " · " + row.type + "."));
  }
  if (["get_unusual_expenses", "get_upcoming_bills"].includes(tool) && facts.coverage.rowCount > rows.length) {
    blocks.push(line("notice", "Showing the first " + rows.length + " results. Open the source for the available list."));
  }
  if (tool === "get_unusual_expenses") blocks.push(line("notice", "A flag is a reason to review a purchase. It does not establish fraud."));
  return blocks;
}

let activeProviderCalls = 0;
const provider = async (prompt, signal) => {
  const output = await getGeminiModel().generateContent({
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0, maxOutputTokens: 64, responseMimeType: "application/json" },
  }, { signal, timeout: 4000 });
  return output.response.text();
};

export async function optionalGuidance(facts, getChoice = provider, timeoutMs = 4200) {
  if (activeProviderCalls >= 3) return null;
  const currencies = new Set(facts.rows.map((row) => row.currency));
  const allowed = ["records", hintByTool[facts.tool], ...(currencies.size > 1 ? ["currencies"] : [])].filter(Boolean);
  const payload = { topic: facts.tool, hasRecords: facts.rows.length > 0, hasMultipleCurrencies: currencies.size > 1, allowed };
  const prompt = "Select one useful follow-up topic code. Return only a JSON object with a single key guidance and an allowed string as its value. " +
    JSON.stringify(payload);
  const controller = new AbortController();
  activeProviderCalls++;
  let timer;
  try {
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => { controller.abort(); resolve(null); }, timeoutMs);
    });
    const raw = await Promise.race([Promise.resolve().then(() => getChoice(prompt, controller.signal)), timeout]);
    if (typeof raw !== "string" || raw.length > 160) return null;
    const choice = JSON.parse(raw);
    if (!choice || Object.keys(choice).length !== 1 || !allowed.includes(choice.guidance)) return null;
    return line("suggestion", hints[choice.guidance]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    activeProviderCalls--;
  }
}

export async function answerWalletQuestion(ctx, { question, currency, allowExternalAI }, getChoice) {
  const plan = planWalletQuestion(question, { now: ctx.now, currency, categories: ctx.categories });
  if (!plan.tool) {
    const blocks = noResult(plan.refuse || plan.clarify);
    return { answer: blocks[0].text, blocks, sources: [], status: plan.refuse ? "refused" : "clarify", mode: "deterministic" };
  }
  const facts = await runWalletTool(plan.tool, plan.params, ctx);
  const blocks = renderWalletFacts(facts);
  const tryProvider = allowExternalAI === true && facts.rows.length > 0;
  const guidance = tryProvider && (getChoice || process.env.GEMINI_API_KEY) ? await optionalGuidance(facts, getChoice) : null;
  if (guidance) blocks.push(guidance);
  return { answer: blocks.map((block) => block.text).join("\n"), blocks, sources: facts.sources, facts,
    status: facts.rows.length ? "answered" : "no-data", mode: guidance ? "gemini-assisted" : "deterministic",
    ...(tryProvider && !guidance ? { providerFallback: true } : {}) };
}
