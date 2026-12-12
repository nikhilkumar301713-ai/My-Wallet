const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { performance } = require("node:perf_hooks");
const { chromium } = require("../frontend/node_modules/playwright-core");

const web = process.env.WALLET_BROWSER_URL || "http://localhost:5173";
const api = process.env.WALLET_API_URL || "http://localhost:8000/api";
for (const url of [web, api]) assert.ok(["127.0.0.1", "localhost"].includes(new URL(url).hostname));
const percentile = (samples, quantile) => Number(samples.slice().sort((a, b) => a - b)[Math.ceil(samples.length * quantile) - 1].toFixed(1));

async function main() {
  let token;
  async function send(path, { method = "GET", body, raw = false } = {}) {
    const response = await fetch(api + path, {
      method, headers: { ...(token && { Authorization: "Bearer " + token }),
        ...(body && { "Content-Type": raw ? "application/octet-stream" : "application/json" }) },
      body: raw || body == null ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(45_000),
    });
    assert.ok(response.ok, path + " → HTTP " + response.status);
    return response.json();
  }
  const auth = await send("/auth/signup", {
    method: "POST", body: { email: randomUUID() + "@wallet.example", name: "Performance fixture", password: "synthetic-test-password" },
  });
  token = auth.token;
  const { categories } = await send("/user/categories");
  const category = categories.find((row) => row.name === "Shopping")._id;
  const now = Date.now();
  for (let offset = 0; offset < 60; offset += 4) {
    await Promise.all(Array.from({ length: 4 }, (_, i) => send("/transactions", {
      method: "POST", body: { category, type: "expense", merchant: "Synthetic Shop",
        amount: (offset + i + 1) * 10, currency: ["INR", "USD", "EUR", "JPY", "KWD"][(offset + i) % 5],
        date: new Date(now - (offset + i) * 3600_000).toISOString() },
    })));
  }
  const { receiptImage } = await import("../backend/scripts/fixtures/entryFixtures.js");
  const receipt = await receiptImage();
  const suite = [
    ["transactions", 32, 4, () => send("/transactions")],
    ["budgets", 32, 4, () => send("/budgets")],
    ["statement", 32, 4, () => send("/reports/statement?period=yearly")],
    ["local assistant", 12, 2, () => send("/ai/ask", { method: "POST",
      body: { question: "How much did I spend this month?", currency: "INR", allowExternalAI: false } })],
    ["real receipt OCR", 5, 1, () => send("/entry-drafts/receipt", { method: "POST", body: receipt, raw: true })],
  ];
  const results = [];
  for (const [name, count, concurrency, run] of suite) {
    await run();
    const samples = [];
    const started = performance.now();
    let errors = 0;
    for (let offset = 0; offset < count; offset += concurrency) {
      await Promise.all(Array.from({ length: Math.min(concurrency, count - offset) }, async () => {
        const before = performance.now();
        try { await run(); } catch (error) { errors++; console.error(error.message); }
        samples.push(performance.now() - before);
      }));
    }
    const elapsed = performance.now() - started;
    results.push({ name, count, concurrency, p50_ms: percentile(samples, 0.5), p95_ms: percentile(samples, 0.95),
      successful_per_s: Number(((count - errors) * 1000 / elapsed).toFixed(2)), errors });
  }

  const browser = await chromium.launch({ executablePath: process.env.BROWSER_EXECUTABLE, headless: true });
  const navigation = [];
  try {
    for (let i = 0; i < 5; i++) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 },
        ignoreHTTPSErrors: process.env.WALLET_FIXTURE_TLS === "on" && new URL(web).hostname === "127.0.0.1" });
      await context.addCookies([{ name: "token", value: token, domain: new URL(web).hostname, path: "/",
        httpOnly: true, secure: web.startsWith("https:"), sameSite: "Lax" }]);
      const page = await context.newPage();
      await page.goto(web + "/dashboard");
      await page.getByText("Recorded net cash flow").waitFor();
      navigation.push(await page.evaluate(() => performance.now()));
      await context.close();
    }
  } finally { await browser.close(); }
  console.log(JSON.stringify({ syntheticRows: 60, results,
    dashboard: { count: 5, p50_ms: percentile(navigation, 0.5), p95_ms: percentile(navigation, 0.95) } }, null, 2));
  assert.ok(results.every((row) => row.errors === 0));
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
