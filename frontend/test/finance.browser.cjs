const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { mkdir } = require("node:fs/promises");
const { join } = require("node:path");
const web = process.env.WALLET_BROWSER_URL || "http://localhost:5173";
const api = process.env.WALLET_API_URL || "http://localhost:8000/api";
const executablePath = process.env.BROWSER_EXECUTABLE;

async function capture(page, name) {
  const directory = process.env.WALLET_SCREENSHOTS;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: join(directory, name), fullPage: true });
}

(async () => {
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const stamp = Date.now().toString();
    const signup = await fetch(api + "/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "smoke-" + stamp + "@wallet.example", name: "Finance Smoke", password: "test-password" }),
    });
    assert.equal(signup.status, 201);
    const account = await signup.json();
    await page.context().addCookies([{ name: "token", value: account.token, domain: new URL(web).hostname, path: "/", httpOnly: true, sameSite: "Lax" }]);
    await page.goto(web + "/dashboard");
    await page.getByRole("link", { name: "Bills & reminders" }).click();
    await page.getByRole("button", { name: "Add bill" }).click();
    await page.getByLabel("Bill name").fill("Example broadband");
    await page.getByLabel("Linked merchant").fill("Example Broadband");
    await page.locator("label").filter({ hasText: /^Category/ }).locator("select").selectOption("Internet");
    await page.getByLabel("Expected amount").fill("899.00");
    await page.getByRole("button", { name: "Save bill" }).click();
    await page.getByRole("button", { name: "Edit bill" }).waitFor();
    await page.getByRole("button", { name: "Record payment" }).click();
    await page.getByLabel(/Manual payment total/).fill("299.00");
    await page.getByRole("button", { name: "Save payment" }).click();
    await page.getByText("partially paid", { exact: true }).waitFor();
    await capture(page, "bills-smoke.png");

    await page.getByRole("link", { name: "Link payment apps" }).click();
    await page.getByRole("button", { name: "Run simulation" }).click();
    await page.getByText("1 demo expenses", { exact: false }).waitFor();
    const tx = page.locator(".wallet-history > li").first();
    await tx.getByRole("button", { name: "Change category" }).click();
    await tx.getByLabel("Expense category").selectOption({ label: "Shopping" });
    await tx.getByRole("button", { name: "Save category" }).click();
    await tx.getByText("Shopping", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Create Android device key" }).click();
    await page.getByLabel("Paste this key").waitFor();
    assert.match(await page.getByLabel("Paste this key").inputValue(), /^mw_[a-f0-9]{64}$/);
    await page.getByRole("button", { name: "Hide key" }).click();
    await capture(page, "payment-smoke.png");

    const auth = { Authorization: "Bearer " + account.token, "Content-Type": "application/json" };
    const categories = await fetch(api + "/user/categories", { headers: auth }).then((res) => res.json());
    const dining = categories.categories.find((row) => row.name === "Food & Dining")._id;
    const recorded = await fetch(api + "/transactions", { method: "POST", headers: auth,
      body: JSON.stringify({ category: dining, currency: "INR", amount: 120.75, type: "expense", note: "Lunch" }),
    });
    assert.equal(recorded.status, 201);
    await page.getByRole("link", { name: "Reports & statements" }).click();
    await page.getByText("1 recorded transactions", { exact: false }).waitFor();
    assert.equal(await page.getByText("Lunch", { exact: true }).count(), 1);
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "PDF", exact: true }).click();
    const download = await downloadPromise;
    assert.match(download.suggestedFilename(), /\.pdf$/);
    const [saved] = await Promise.all([
      page.waitForResponse((response) => response.url().endsWith("/reports/monthly/preferences") &&
        response.request().method() === "PUT"),
      page.getByRole("checkbox", { name: "Send an in-app notification" }).click(),
    ]);
    assert.equal(saved.ok(), true);
    await page.reload();
    await page.getByRole("checkbox", { name: "Send an in-app notification" }).waitFor();
    assert.equal(await page.getByRole("checkbox", { name: "Send an in-app notification" }).isChecked(), false);
    const csvPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "CSV", exact: true }).click();
    assert.match((await csvPromise).suggestedFilename(), /\.csv$/);
    await capture(page, "reports-smoke.png");
    await page.getByText("Income vs expense trend", { exact: true }).click();
    await page.getByText("Recorded amounts in INR.", { exact: true }).waitFor();
    await page.setViewportSize({ width: 395, height: 850 });
    await page.getByLabel("Navigate to").selectOption("/bills");
    await page.getByRole("heading", { name: "Bills & reminders" }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 395);
    assert.deepEqual(errors, []);
    console.log("Passed desktop and mobile browser workflows for bills, simulated imports, category review, pairing, reports and PDF download.");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
