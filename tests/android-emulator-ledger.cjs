const { chromium } = require("../frontend/node_modules/playwright-core");
const { MongoClient, ObjectId } = require("../backend/node_modules/mongodb");
const path = require("node:path");
const assert = require("node:assert/strict");

(async () => {
  const mongo = new MongoClient("mongodb://127.0.0.1:27017");
  try {
    const rows = await mongo.db("widget_emulator").collection("transactions")
      .find({ user: new ObjectId(process.env.WALLET_SMOKE_OWNER), source: "widget" }).toArray();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].amountMinor, 13742);
  } finally {
    await mongo.close();
  }
  const browser = await chromium.launch({ executablePath: process.env.BROWSER_EXECUTABLE || "/usr/bin/google-chrome",
    headless: true });
  try {
    const page = await browser.newPage();
    await page.context().addCookies([{ name: "token", value: process.env.WALLET_SMOKE_TOKEN,
      domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
    await page.goto("http://localhost:5183/dashboard");
    await page.locator("article.metric-card").filter({ hasText: "Recorded expenses" })
      .getByText("₹137.42", { exact: true }).waitFor();
    await page.screenshot({ path: path.join(process.env.WALLET_SMOKE_OUTPUT, "dashboard-after-sync.png"), fullPage: true });
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
