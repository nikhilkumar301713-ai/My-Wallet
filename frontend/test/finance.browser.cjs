const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { mkdir, readFile } = require("node:fs/promises");
const { join } = require("node:path");
const web = process.env.WALLET_BROWSER_URL || "http://localhost:5173";
const api = process.env.WALLET_API_URL || "http://localhost:8000/api";
const executablePath = process.env.BROWSER_EXECUTABLE;
const fixtureTls = process.env.WALLET_FIXTURE_TLS === "on" && new URL(web).hostname === "127.0.0.1";

async function capture(page, name) {
  const directory = process.env.WALLET_SCREENSHOTS;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: join(directory, name), fullPage: !name.includes("mobile") });
}

(async () => {
  const browser = await chromium.launch({ executablePath, headless: true });
  let page;
  const errors = [];
  try {
    page = await browser.newPage({ ignoreHTTPSErrors: fixtureTls, viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
    page.setDefaultTimeout(14_000);
    page.on("pageerror", (error) => errors.push(error.message));
    const stamp = Date.now().toString();
    const signup = await fetch(api + "/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "smoke-" + stamp + "@wallet.example", name: "Avery Demo", password: "test-password" }),
    });
    assert.equal(signup.status, 201);
    const login = await fetch(api + "/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "smoke-" + stamp + "@wallet.example", password: "test-password" }),
    });
    assert.equal(login.status, 200);
    assert.match(login.headers.get("set-cookie") || "", /HttpOnly.*SameSite=Lax/i);
    if (web.startsWith("https:")) assert.match(login.headers.get("set-cookie") || "", /; Secure(?:;|$)/i);
    await login.arrayBuffer();
    const account = await signup.json();
    const headers = { Authorization: "Bearer " + account.token, "Content-Type": "application/json" };
    async function seed(path, method, data) {
      const response = await fetch(api + path, { method, headers, body: data && JSON.stringify(data) });
      assert.ok(response.ok, path + " failed with " + response.status);
      return response.json();
    }
    const { categories } = await seed("/user/categories", "GET");
    const category = (name) => categories.find((row) => row.name === name)._id;
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", dateStyle: "short" }).format(new Date());
    const [year, month, date] = day.split("-").map(Number);
    const at = (offset, monthOffset = 0) => new Date(Math.min(Date.now(),
      Date.UTC(year, month - 1 + monthOffset, Math.max(1, date - offset), 7))).toISOString();
    const fixtures = [
      ["Studio salary", "Salary", 64000, 10, "income", -1],
      ["Last month’s essentials", "Bills & Utilities", 12950, 4, "expense", -1],
      ["Studio salary", "Salary", 68500, 10, "income"],
      ["City utilities", "Bills & Utilities", 5950, 9, "expense"],
      ["Market Basket", "Shopping", 2460, 8, "expense"],
      ["Metro Transit", "Transportation", 1840, 7, "expense"],
      ["Sunday Table", "Food & Dining", 1260, 5, "expense"],
      ["City utilities", "Bills & Utilities", 2675, 4, "expense"],
      ["Studio project", "Freelance", 11800, 3, "income"],
      ["Neighborhood cinema", "Entertainment", 950, 2, "expense"],
      ["Market Basket", "Shopping", 1840, 1, "expense"],
      ["Corner Coffee", "Food & Dining", 420, 0, "expense"],
    ];
    for (const [merchant, label, amount, offset, type, monthOffset] of fixtures) {
      await seed("/transactions", "POST", { category: category(label), currency: "INR",
        paymentMethod: "UPI", amount, type, merchant, note: merchant === "Corner Coffee" ? "Coffee with team" : "",
        date: at(offset, monthOffset) });
    }
    for (const [label, amount] of [["Shopping", 6800], ["Bills & Utilities", 12400], ["Food & Dining", 4500]]) {
      await seed("/budgets", "POST", { category: category(label), month, year, limitAmount: amount });
    }
    const goal = await seed("/goals", "POST", { title: "Emergency fund", targetAmount: 50000 });
    await seed("/goals/" + goal.goal._id + "/contribute", "PUT", { amount: 26500 });
    const billBody = { category: "Internet", currency: "INR",
      startDue: new Date(Date.UTC(year, month - 1, date + 3)).toISOString().slice(0, 10),
      recurrence: "monthly", reminderOffsets: [-2, 0] };
    await seed("/bills", "POST", { ...billBody, name: "Home internet", expectedMinor: 89900 });
    await seed("/bills", "POST", { ...billBody, name: "Phone plan", expectedMinor: 64900, category: "Mobile recharge" });

    await page.context().addCookies([{ name: "token", value: account.token, domain: new URL(web).hostname,
      path: "/", httpOnly: true, secure: web.startsWith("https:"), sameSite: "Lax" }]);
    await page.goto(web + "/dashboard");
    await page.getByRole("heading", { name: "Dashboard" }).waitFor();
    await page.getByText("Recorded net cash flow").waitFor();
    await page.getByText("vs same dates last month", { exact: false }).first().waitFor();
    await page.getByRole("button", { name: "Hide balances" }).click();
    await page.getByText("Amounts are hidden", { exact: true }).first().waitFor();
    await page.getByRole("button", { name: "Show balances" }).click();
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await page.getByRole("button", { name: "Expand sidebar" }).click();
    await capture(page, "dashboard-desktop.png");

    await page.getByRole("button", { name: "Add expense" }).click();
    const entry = page.getByRole("dialog", { name: "Quick add transaction" });
    await entry.getByLabel("Merchant or name").fill("Walk-up coffee");
    await entry.getByLabel("Amount", { exact: true }).fill("175");
    await entry.getByLabel("Category", { exact: true }).selectOption({ label: "Food & Dining" });
    await entry.getByLabel("Tags").fill("office, coffee");
    await entry.getByRole("button", { name: "Add expense" }).click();
    await page.getByText("Walk-up coffee", { exact: true }).waitFor();
    const globalSearch = page.getByRole("search").getByRole("searchbox");
    await globalSearch.fill("Walk-up");
    await globalSearch.press("Enter");
    await page.getByRole("heading", { name: "Transactions", exact: true }).waitFor();
    await page.getByText("1 matching records", { exact: true }).waitFor();
    await page.getByRole("button", { name: "View Walk-up coffee" }).click();
    await page.getByRole("dialog").getByText("office, coffee").waitFor();
    await page.getByRole("button", { name: "Edit transaction" }).click();
    await page.getByRole("dialog").getByLabel("Category", { exact: true }).selectOption({ label: "Shopping" });
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.getByRole("table").getByText("Shopping", { exact: true }).waitFor();
    const filteredCsv = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export CSV" }).click();
    const csv = await filteredCsv;
    assert.match(await readFile(await csv.path(), "utf8"), /Walk-up coffee.*office, coffee/);
    await page.getByRole("button", { name: "Delete Walk-up coffee" }).click();
    await page.getByRole("button", { name: "Delete transaction", exact: true }).click();
    await page.getByText("No transactions match").waitFor();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await page.getByText("Corner Coffee", { exact: true }).first().waitFor();
    await capture(page, "transactions-desktop.png");

    await page.getByRole("link", { name: "AI insights" }).click();
    await page.getByRole("heading", { name: "Expense categorization model" }).waitFor();
    await page.getByText("450 synthetic test payments", { exact: false }).waitFor();
    await seed("/transactions", "POST", { type: "expense", amount: 45, currency: "INR", merchant: "ZXQQZZ" });
    await page.reload();
    const reviewPanel = page.locator("section").filter({
      has: page.getByRole("heading", { name: "Transactions requiring review" }),
    });
    await reviewPanel.getByText("ZXQQZZ", { exact: true }).waitFor();
    await reviewPanel.getByRole("button", { name: "Review category" }).click();
    const review = page.getByRole("dialog", { name: "Edit transaction" });
    await review.getByLabel("Category", { exact: true }).selectOption({ label: "Groceries" });
    await review.getByRole("button", { name: "Save changes" }).click();
    await page.getByText("Other → Groceries", { exact: false }).waitFor();
    await page.getByText("No expenses are awaiting category review.").waitFor();
    await page.getByRole("button", { name: "Quick add", exact: true }).click();
    const suggested = page.getByRole("dialog", { name: "Quick add transaction" });
    await suggested.getByLabel("Amount", { exact: true }).fill("350");
    await suggested.getByLabel("Merchant or name").fill("Zomato");
    await suggested.getByLabel("Notes").fill("restaurant dinner meal delivery");
    await suggested.getByText("Model suggestion · Food & Dining.", { exact: false }).waitFor();
    await suggested.getByRole("button", { name: "Add expense" }).click();
    await page.getByText("Zomato", { exact: true }).waitFor();
    await page.getByText("Transaction added", { exact: true }).waitFor({ state: "hidden" });
    await capture(page, "ai-categorization.png");

    await page.getByRole("link", { name: "Bills & reminders" }).click();
    await page.getByRole("button", { name: "Add bill" }).click();
    const bill = page.getByRole("dialog", { name: "New bill" });
    await bill.getByLabel("Bill name").fill("Example broadband");
    await bill.getByLabel("Linked merchant").fill("Example Broadband");
    await bill.getByLabel("Category", { exact: true }).selectOption("Internet");
    await bill.getByLabel("Expected amount").fill("899.00");
    await bill.getByRole("button", { name: "Save bill" }).click();
    const occurrence = page.locator(".wallet-list > li").filter({ hasText: "Example broadband" });
    await occurrence.getByRole("button", { name: "Record payment" }).click();
    await occurrence.getByLabel(/Manual payment total/).fill("299.00");
    await occurrence.getByRole("button", { name: "Save payment" }).click();
    await occurrence.getByText("Partially paid", { exact: true }).waitFor();
    await capture(page, "bills-desktop.png");
    await page.getByRole("button", { name: "Recurring", exact: true }).click();
    const schedule = page.locator(".wallet-list > li").filter({ hasText: "Example broadband" });
    await schedule.getByRole("button", { name: "Delete bill" }).click();
    await page.getByRole("button", { name: "Delete schedule" }).click();
    await page.getByRole("button", { name: "Payment history" }).click();
    await page.getByText("Example broadband", { exact: true }).waitFor();

    await page.getByRole("link", { name: "Link payment apps" }).click();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByRole("button", { name: "Create Android device key" }).click();
    const secret = page.getByLabel("Android device key");
    await secret.waitFor();
    assert.equal(await secret.getAttribute("type"), "password");
    assert.match(await secret.inputValue(), /^mw_[a-f0-9]{64}$/);
    await page.getByRole("button", { name: "Connected devices" }).click();
    await page.getByText("Pairing unverified", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Demo simulator" }).click();
    await page.getByRole("button", { name: "Run simulation" }).click();
    await page.getByText("1 demo expenses", { exact: false }).waitFor();
    const tx = page.locator(".wallet-history > li").first();
    await tx.getByRole("button", { name: "Change category" }).click();
    await tx.getByLabel("Expense category").selectOption({ label: "Shopping" });
    await tx.getByRole("button", { name: "Save category" }).click();
    await tx.getByText("Shopping", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Pending reviews" }).click();
    await page.getByText("No pending category reviews", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Overview", exact: true }).click();
    await page.getByText("Transaction deleted", { exact: true }).waitFor({ state: "hidden" });
    await capture(page, "payments-desktop.png");

    await page.getByRole("link", { name: "Reports & statements" }).click();
    await page.getByRole("heading", { name: "Reports & statements" }).waitFor();
    await page.getByText("recorded transactions ·", { exact: false }).waitFor();
    const pdfPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "PDF", exact: true }).click();
    assert.match((await pdfPromise).suggestedFilename(), /\.pdf$/);
    const [saved] = await Promise.all([
      page.waitForResponse((response) => response.url().endsWith("/reports/monthly/preferences") && response.request().method() === "PUT"),
      page.getByRole("checkbox", { name: "Send an in-app notification" }).click(),
    ]);
    assert.equal(saved.ok(), true);
    await page.reload();
    await page.getByRole("checkbox", { name: "Send an in-app notification" }).waitFor();
    assert.equal(await page.getByRole("checkbox", { name: "Send an in-app notification" }).isChecked(), false);
    const csvPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "CSV", exact: true }).click();
    assert.match((await csvPromise).suggestedFilename(), /\.csv$/);
    await capture(page, "reports-desktop.png");

    await page.getByRole("link", { name: "Budgets", exact: true }).click();
    await page.getByRole("heading", { name: "Budgets", exact: true }).waitFor();
    const shoppingBudget = page.locator(".planning-card").filter({ hasText: "Shopping" });
    await shoppingBudget.getByRole("button", { name: "Edit limit" }).click();
    await page.getByRole("dialog").getByLabel("Monthly limit (INR)").fill("7200");
    await page.getByRole("button", { name: "Save budget" }).click();
    await shoppingBudget.getByText("₹7,200.00", { exact: true }).waitFor();
    await page.getByRole("link", { name: "Savings goals", exact: true }).click();
    await page.getByRole("heading", { name: "Savings goals", exact: true }).waitFor();
    const emergencyFund = page.locator(".planning-card").filter({ hasText: "Emergency fund" });
    await emergencyFund.getByRole("button", { name: "Add contribution" }).click();
    await page.getByRole("dialog").getByLabel("Contribution amount (INR)").fill("500");
    await page.getByRole("button", { name: "Save contribution" }).click();
    await emergencyFund.getByText("₹27,000.00", { exact: true }).waitFor();
    await page.getByRole("button", { name: /Finance notifications/ }).click();
    await page.getByRole("heading", { name: "Finance notifications" }).waitFor();
    await page.keyboard.press("Escape");
    const now = Date.now();
    const tomorrow = new Date(Date.UTC(year, month - 1, date + 1)).toISOString().slice(0, 10);
    const start = new Date(Date.UTC(year, month - 1, 1)).toISOString().slice(0, 10);
    await seed("/transactions", "POST", { merchant: "Checkpoint completed", type: "expense", currency: "INR",
      category: category("Shopping"), amount: 1234.56, date: new Date(now - 100).toISOString() });
    await seed("/transactions", "POST", { merchant: "Checkpoint scheduled", type: "expense", currency: "INR",
      category: category("Shopping"), amount: 8000, date: new Date(now + 3_600_000).toISOString() });
    await seed("/transactions", "POST", { merchant: "Checkpoint currency", type: "expense", currency: "EUR",
      category: category("Shopping"), amount: 1234.56, date: new Date(now - 100).toISOString() });
    const statementQuery = "&start=" + start + "&end=" + tomorrow;
    const { totals, transactions } = await seed("/reports/statement?period=custom" + statementQuery, "GET");
    const inr = totals.find((row) => row.currency === "INR");
    const money = (minor) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(minor / 100);
    const chooseRange = async () => {
      await page.getByLabel("From", { exact: true }).fill(start);
      await page.getByLabel("Through", { exact: true }).fill(tomorrow);
    };
    const assertMetrics = async () => {
      for (const [key, amount] of [["Recorded income", inr.incomeMinor], ["Recorded expenses", inr.expenseMinor]]) {
        await page.locator("article.metric-card").filter({ hasText: key }).getByText(money(amount), { exact: true }).waitFor();
      }
    };
    for (const route of ["dashboard", "analytics", "reports"]) {
      await page.goto(web + "/" + route);
      await page.getByLabel("Period", { exact: true }).selectOption("custom");
      await chooseRange();
      await assertMetrics();
      if (route === "reports") {
        assert.equal(await page.getByLabel("Statement currency").inputValue(), "INR");
        await page.locator("article.metric-card").filter({ hasText: "Net savings" })
          .getByText(money(inr.savingsMinor), { exact: true }).waitFor();
      } else {
        await page.getByText(money(inr.savingsMinor), { exact: true }).and(page.locator(".hero-total")).waitFor();
      }
    }
    await page.goto(web + "/transactions");
    await page.getByRole("row").filter({ hasText: "Checkpoint scheduled" }).getByText("Scheduled", { exact: true }).waitFor();
    await chooseRange();
    await page.getByLabel("Status", { exact: true }).selectOption("completed");
    await page.getByText(transactions.filter((row) => row.currency === "INR").length + " matching records").waitFor();
    assert.equal(await page.getByRole("row").filter({ hasText: "Checkpoint scheduled" }).count(), 0);
    await page.getByRole("row").filter({ hasText: "Checkpoint completed" }).getByText("−" + money(123456)).waitFor();
    const euros = new Intl.NumberFormat("en-IN", { style: "currency", currency: "EUR" }).format(1234.56);
    await page.getByLabel("Transaction currency").selectOption("");
    await page.getByRole("row").filter({ hasText: "Checkpoint currency" }).getByText("−" + euros).waitFor();

    const currencyCases = [["INR", 123456.78], ["USD", 1234.56], ["EUR", 2345.67], ["JPY", 12345], ["KWD", 12.345]];
    const currencyAmount = (currency, amount) => new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(amount);
    const expenseMetric = (currency, amount) =>
      page.locator("article.metric-card").filter({ hasText: "Recorded expenses" })
        .getByText(currencyAmount(currency, amount), { exact: true }).waitFor();
    for (const [index, [preferred, preferredAmount]] of currencyCases.entries()) {
      const [other, otherAmount] = currencyCases[(index + 1) % currencyCases.length];
      const populated = "2024-04-" + String(10 + index);
      const changed = "2024-04-" + String(20 + index);
      for (const [currency, amount, day] of [[other, otherAmount, populated], [preferred, preferredAmount, changed]]) {
        await seed("/transactions", "POST", { merchant: "Currency fixture " + currency, type: "expense", currency,
          category: category("Shopping"), amount, date: day + "T00:00:00.000Z" });
      }
      await seed("/user/profile", "PUT", { name: "Avery Demo", currency: preferred });
      await page.goto(web + "/dashboard");
      await page.getByLabel("Period", { exact: true }).selectOption("custom");
      await page.getByLabel("From", { exact: true }).fill(populated);
      await page.getByLabel("Through", { exact: true }).fill(populated);
      await page.getByLabel("Dashboard currency").getByRole("option", { name: other, exact: true }).waitFor({ state: "attached" });
      assert.equal(await page.getByLabel("Dashboard currency").inputValue(), preferred);
      await expenseMetric(preferred, 0);

      await page.getByRole("link", { name: "Reports & statements" }).click();
      await page.getByLabel("Period", { exact: true }).selectOption("daily");
      await page.getByLabel("Date in period").fill(populated);
      const statementCurrency = page.getByLabel("Statement currency");
      await statementCurrency.getByRole("option", { name: other, exact: true }).waitFor({ state: "attached" });
      assert.equal(await statementCurrency.inputValue(), preferred);
      await expenseMetric(preferred, 0);
      await statementCurrency.selectOption(other);
      await expenseMetric(other, otherAmount);
      const scopedDownload = page.waitForEvent("download");
      await page.getByRole("button", { name: "CSV", exact: true }).click();
      assert.ok((await scopedDownload).suggestedFilename().endsWith("-" + other + ".csv"));

      await page.getByLabel("Date in period").fill(changed);
      await expenseMetric(other, 0);
      assert.equal(await statementCurrency.inputValue(), other);
      await page.getByRole("link", { name: "Analytics", exact: true }).click();
      await page.getByRole("heading", { name: "Analytics", exact: true }).waitFor();
      await page.getByLabel("Period", { exact: true }).selectOption("custom");
      await page.getByLabel("From", { exact: true }).fill(changed);
      await page.getByLabel("Through", { exact: true }).fill(changed);
      await expenseMetric(other, 0);
      assert.equal(await page.getByLabel("Dashboard currency").inputValue(), other);
      await page.getByRole("link", { name: "Transactions", exact: true }).click();
      assert.equal(await page.getByLabel("Transaction currency").inputValue(), other);
    }
    await seed("/user/profile", "PUT", { name: "Avery Demo", currency: "INR" });
    await page.reload();

    await page.getByRole("button", { name: "Switch to dark theme" }).click();
    await page.getByRole("link", { name: "Analytics", exact: true }).click();
    await page.getByRole("heading", { name: "Analytics", exact: true }).waitFor();
    await page.getByText("Recorded net cash flow").waitFor();
    assert.equal(await page.locator("html").getAttribute("class"), "dark");
    await capture(page, "analytics-dark.png");
    await page.getByRole("button", { name: "Switch to light theme" }).click();
    await page.setViewportSize({ width: 395, height: 850 });
    await page.getByRole("navigation", { name: "Mobile navigation" }).getByRole("link", { name: "Dashboard" }).click();
    await page.getByText("Recorded net cash flow").waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 395);
    await capture(page, "dashboard-mobile.png");
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("dialog").getByRole("link", { name: "Help" }).click();
    await page.getByRole("heading", { name: "Help", exact: true }).waitFor();
    await page.setViewportSize({ width: 1440, height: 1000 });
    const historicalDay = (offset) => new Date(Date.parse(day + "T00:00:00+05:30") - offset * 86400000).toISOString();
    for (let index = 0; index < 12; index++) {
      await seed("/transactions", "POST", { type: "expense", currency: "INR", category: category("Groceries"),
        merchant: "Weekly Market", amount: 300 + index % 4 * 20, date: historicalDay(2 + index * 7) });
    }
    await seed("/transactions", "POST", { type: "expense", currency: "INR", category: category("Groceries"),
      merchant: "Unusual Market Purchase", amount: 1400, date: historicalDay(0) });
    await seed("/budgets", "POST", { category: category("Groceries"), month, year, limitAmount: 2500 });

    await page.goto(web + "/analytics");
    await page.getByRole("heading", { name: "Spending forecast" }).waitFor();
    await page.getByRole("group", { name: "Recorded and forecast expenses in INR" }).waitFor();
    await page.getByRole("table", { name: "Category projections" }).getByRole("rowheader", { name: "Groceries" }).waitFor();
    await capture(page, "spending-forecast-desktop.png");

    await page.goto(web + "/budgets");
    const grocery = page.locator(".planning-card").filter({ has: page.getByRole("heading", { name: "Groceries", exact: true }) });
    await grocery.getByText("Month-end outlook", { exact: true }).waitFor();
    await grocery.getByText("Projected month-end spending", { exact: false }).waitFor();
    await capture(page, "budget-outlook-desktop.png");

    await page.goto(web + "/ai-insights");
    const unusual = page.locator("section").filter({ has: page.getByRole("heading", { name: "Unusual spending" }) })
      .getByRole("listitem").filter({ hasText: "Unusual Market Purchase" });
    await unusual.getByText("Why this was flagged").click();
    await unusual.getByText("This amount exceeded", { exact: false }).first().waitFor();
    await unusual.scrollIntoViewIfNeeded();
    await capture(page, "unusual-spending-desktop.png");
    await unusual.getByRole("button", { name: "Mark as expected" }).click();
    await unusual.waitFor({ state: "detached" });
    await page.reload();
    await page.getByRole("heading", { name: "Unusual spending" }).waitFor();
    await page.getByText("No unusual expenses to review").or(page.getByRole("button", { name: "Dismiss", exact: true }).first()).first().waitFor();
    assert.equal(await unusual.count(), 0);

    await page.setViewportSize({ width: 395, height: 850 });
    await page.goto(web + "/analytics");
    await page.getByRole("group", { name: "Recorded and forecast expenses in INR" }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 395);
    await capture(page, "spending-forecast-mobile.png");
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(web + "/transactions");
    const beforeDraft = (await seed("/transactions", "GET")).total;
    await page.getByRole("button", { name: "Describe expense" }).click();
    await page.getByLabel("Description", { exact: true }).fill("Spent INR 512.35 on Browser Cafe today via card.");
    await page.getByRole("button", { name: "Create draft" }).click();
    let reviewDraft = page.getByRole("dialog", { name: "Review transaction draft" });
    await reviewDraft.getByLabel("Merchant or name").waitFor();
    assert.equal(await reviewDraft.getByLabel("Amount", { exact: true }).inputValue(), "512.35");
    assert.equal(await reviewDraft.getByLabel("Merchant or name").inputValue(), "Browser Cafe");
    assert.equal(await reviewDraft.getByLabel("Payment method").inputValue(), "card");
    assert.equal((await seed("/transactions", "GET")).total, beforeDraft);
    assert.equal(await reviewDraft.getByRole("button", { name: "Confirm and save" }).isEnabled(), false);
    await reviewDraft.getByText("Extracted values and sources").click();
    await capture(page, "description-entry-review-desktop.png");
    await reviewDraft.getByLabel("I checked the amount, currency, date, and transaction details.").check();
    await reviewDraft.getByRole("button", { name: "Confirm and save" }).click();
    await reviewDraft.waitFor({ state: "hidden" });
    assert.equal((await seed("/transactions", "GET")).total, beforeDraft + 1);

    const { receiptImage, receipts } = await import("../../backend/scripts/fixtures/entryFixtures.js");
    const file = { name: "synthetic-market.png", mimeType: "image/png", buffer: await receiptImage(receipts[0]) };
    await page.getByRole("button", { name: "Scan receipt" }).click();
    await page.getByLabel("Choose a receipt image").setInputFiles(file);
    await capture(page, "receipt-upload-desktop.png");
    await page.getByRole("button", { name: "Extract receipt" }).click();
    reviewDraft = page.getByRole("dialog", { name: "Review transaction draft" });
    await reviewDraft.getByLabel("Merchant or name").waitFor({ timeout: 22000 });
    assert.equal(await reviewDraft.getByLabel("Merchant or name").inputValue(), "MARKET SQUARE");
    assert.equal(await reviewDraft.getByLabel("Amount", { exact: true }).inputValue(), "250");
    assert.equal((await seed("/transactions", "GET")).total, beforeDraft + 1);
    await reviewDraft.getByText("Extracted values and sources").click();
    await capture(page, "receipt-review-desktop.png");
    await reviewDraft.getByLabel("I checked the amount, currency, date, and transaction details.").check();
    await reviewDraft.getByRole("button", { name: "Confirm and save" }).click();
    await reviewDraft.waitFor({ state: "hidden" });
    assert.equal((await seed("/transactions", "GET")).total, beforeDraft + 2);

    await page.setViewportSize({ width: 395, height: 850 });
    await page.getByRole("button", { name: "Scan receipt" }).click();
    await page.getByLabel("Choose a receipt image").setInputFiles(file);
    await page.getByRole("button", { name: "Extract receipt" }).click();
    await reviewDraft.getByText("This image was already used.", { exact: false }).waitFor({ timeout: 22000 });
    await reviewDraft.getByLabel("I checked the amount, currency, date, and transaction details.").check();
    assert.equal(await reviewDraft.getByRole("button", { name: "Confirm and save" }).isEnabled(), false);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 395);
    await capture(page, "receipt-duplicate-mobile.png");
    await reviewDraft.getByRole("button", { name: "Cancel", exact: true }).click();
    assert.equal((await seed("/transactions", "GET")).total, beforeDraft + 2);
    await page.setViewportSize({ width: 1440, height: 1000 });
    const assistantDate = "2025-03-12";
    for (const [currency, amount] of [["JPY", 4186], ["KWD", 12.345]]) {
      await seed("/transactions", "POST", { type: "expense", category: category("Groceries"), currency,
        amount, merchant: "Assistant fixture market", date: assistantDate + "T08:00:00Z" });
    }
    await page.goto(web + "/ai-insights");
    const assistant = page.locator("section").filter({ has: page.getByRole("heading", { name: "Financial assistant", exact: true }) });
    const thread = assistant.getByRole("log");
    const sendQuestion = async (question) => {
      await assistant.getByLabel("Question about your finances").fill(question);
      await assistant.getByRole("button", { name: "Send question" }).click();
    };
    assert.equal(await assistant.getByLabel("Allow Gemini guidance for this session").isChecked(), false);
    await sendQuestion("How much did I spend on " + assistantDate + "?");
    await thread.getByText("12.345 KWD", { exact: false }).waitFor();
    await thread.getByText("4,186 JPY", { exact: false }).waitFor();
    await thread.getByRole("link", { name: "Recorded wallet statement" }).waitFor();
    await capture(page, "grounded-assistant-desktop.png");
    await sendQuestion("How much did I spend in dollars?");
    await thread.getByText("Which currency should I use?", { exact: false }).waitFor();
    assert.equal(await thread.locator(".assistant-turn").count(), 2);
    await page.setViewportSize({ width: 395, height: 850 });
    await assistant.getByLabel("Assistant currency").selectOption("JPY");
    await sendQuestion("How much did I spend on " + assistantDate + "?");
    const latest = thread.locator(".assistant-turn").last();
    await latest.getByText("4,186 JPY", { exact: false }).waitFor();
    assert.equal(await latest.getByText("12.345 KWD", { exact: false }).count(), 0);
    const mobileLayout = await page.evaluate(() => ({ width: document.documentElement.scrollWidth,
      overflowing: [...document.querySelectorAll("main *")].filter((element) => element.getBoundingClientRect().right > window.innerWidth + 1)
        .slice(0, 10).map((element) => element.tagName + "." + (typeof element.className === "string" ? element.className : "")),
    }));
    assert.equal(mobileLayout.width, 395, JSON.stringify(mobileLayout.overflowing));
    await capture(page, "grounded-assistant-mobile.png");
    assert.deepEqual(errors, []);
    console.log("Passed dashboard, expense predictions and category corrections, transaction search/edit/delete/export, bills and archive history, pairing wizard, simulation, reports, theme switching, and mobile navigation. Cash flow reconciled across Dashboard, Analytics, Transactions and Reports. Currency transitions passed for INR, USD, EUR, JPY and KWD. Spending forecasts, budget outlooks and durable anomaly review passed on desktop and mobile. Receipt OCR, description review, explicit confirmation and duplicate warnings passed. Grounded assistant answers, currency clarification and desktop/mobile sources passed.");
  } catch (error) {
    if (page) { console.error("Last URL", page.url(), "Browser errors", errors); await capture(page, "failure.png"); }
    throw error;
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
