import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import mongoose from "mongoose";
import { app } from "../index.js";
import User from "../models/userModel.js";
import Transaction from "../models/transactionModel.js";
import { runFinanceJobs } from "../services/financeWorker.js";
import { categorize } from "../services/categorization.js";
import { paymentApps } from "../services/payments.js";
import { buildStatement } from "../services/statements.js";
import { dateKey, dateStart, plusDays } from "../utils/ledger.js";

test("authenticated finance workflows against MongoDB", { skip: !process.env.TEST_MONGO_URL }, async (t) => {
  await mongoose.connect(process.env.TEST_MONGO_URL, { dbName: "wallet_test_" + randomUUID().replaceAll("-", "") });
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  const base = "http://127.0.0.1:" + server.address().port + "/api";
  async function request(path, { token, method = "GET", body } = {}) {
    const headers = body === undefined ? {} : { "Content-Type": "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    const response = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const contentType = response.headers.get("content-type") || "";
    const data = contentType.includes("json") ? await response.json() : Buffer.from(await response.arrayBuffer());
    return { response, data };
  }
  async function call(path, options, expected = 200) {
    const { response, data } = await request(path, options);
    assert.equal(response.status, expected, path + " " + JSON.stringify(Buffer.isBuffer(data) ? data.length : data));
    return data;
  }
  async function member(suffix) {
    return call("/auth/signup", { method: "POST", body: { name: "Test " + suffix,
      email: suffix + "@wallet.example", password: "test-password" } }, 201);
  }
  const today = dateKey();
  const [alice, bob] = await Promise.all([member("alice"), member("bob")]);
  const token = alice.token;
  const category = (await call("/user/categories", { token })).categories.find((row) => row.name === "Bills & Utilities");
  const salary = (await call("/user/categories", { token })).categories.find((row) => row.name === "Salary");
  await call("/reports/statement", {}, 401);
  await call("/transactions", { method: "POST", token: bob.token, body: { amount: 12, type: "expense", category: category._id } }, 400);
  const initial = await call("/bills", { token, method: "POST", body: {
    name: "Home internet", merchant: "Example Broadband", category: "Internet", currency: "INR", expectedMinor: 89900,
    startDue: today, recurrence: "monthly", reminderOffsets: [-3, 0, 0, 3],
  } }, 201);
  assert.deepEqual(initial.bill.reminderOffsets, [-3, 0, 3]);
  const bill = initial.bill;
  const reportPath = "/reports/statement?period=daily&anchor=" + today;
  const { month, year } = { month: +today.slice(5, 7), year: +today.slice(0, 4) };
  await call("/budgets", { token, method: "POST", body: { category: category._id, limitAmount: 1000, month, year } }, 201);
  await call("/transactions", { token, method: "POST", body: { category: salary._id, type: "income",
    currency: "INR", amount: 10000, date: new Date().toISOString(), note: "Salary · वेतन" } }, 201);
  const device = await call("/payments/devices", { token, method: "POST" }, 201);
  const deviceToken = device.token;
  assert.equal((await call("/payments/device/session", { token: deviceToken })).userId, alice.user._id);
  const pairedDevice = (await call("/payments", { token })).devices.find((item) => item._id === device.id);
  assert.ok(pairedDevice.pairedAt);
  assert.ok(pairedDevice.lastSeenAt);
  await call("/reports/statement", { token: deviceToken }, 401);
  const getRows = (state = token) => call("/bills?from=" + today + "&through=" + today, { token: state });
  assert.equal((await getRows(bob.token)).occurrences.length, 0);
  let row = (await getRows()).occurrences[0];
  assert.equal(row.status, "unpaid");
  const payment = { eventId: "synthetic-payment-id-1", packageName: Object.keys(paymentApps)[0], observedAt: Date.now(),
    status: "successful", amountMinor: 89900, merchant: "Example Broadband", reference: "123456789012" };
  const send = (body) => call("/payments/device/events", { token: deviceToken, method: "POST", body });
  const results = await Promise.all(Array.from({ length: 6 }, () => send(payment)));
  const tx = results[0].transaction;
  assert.equal(new Set(results.map((result) => result.transaction._id)).size, 1);
  assert.equal((await send({ ...payment, eventId: "synthetic-payment-id-2", packageName: Object.keys(paymentApps)[1] }))
    .detection.outcome, "duplicate");
  assert.equal((await send({ ...payment, eventId: "synthetic-payment-id-3", status: "failed" })).transaction, undefined);
  assert.equal((await send({ ...payment, eventId: "synthetic-payment-id-4", status: "pending" })).transaction, undefined);
  await call("/payments/simulate", { token, method: "POST", body: payment }, 201);
  const pending = await call("/payments?view=reviews", { token });
  assert.equal(pending.history.length, 1);
  assert.equal(pending.history[0].simulated, false);
  assert.ok((await call("/payments?view=demo", { token })).history.every((entry) => entry.simulated));
  await call("/payments/review/" + tx._id, { token: bob.token, method: "PUT", body: { action: "confirmed" } }, 404);
  await call("/payments/device/review/" + tx._id, { token: deviceToken, method: "PUT",
    body: { action: "confirmed", category: category._id } });
  row = (await getRows()).occurrences[0];
  assert.equal(row.status, "paid");
  assert.equal(row.paidMinor, 89900);
  assert.equal((await call("/payments/device/reminders", { token: deviceToken })).reminders
    .filter((item) => item.key.includes(String(bill._id) + ":" + today)).length, 0);
  assert.equal((await call("/budgets?year=" + year + "&month=" + month, { token })).budgets[0].spent, 899);
  assert.equal((await call("/transactions/summary?year=" + year + "&month=" + month, { token })).expense, 899);

  assert.equal((await call("/payments?view=reviews", { token })).history.length, 0);
  await call("/transactions/" + tx._id, { method: "PUT", token, body: { tags: ["household", "household", " utilities "] } });
  const filters = "&paymentApp=" + encodeURIComponent(tx.paymentApp) + "&status=successful&startDate=" + today + "&endDate=" + today;
  for (const term of [tx.reference, "Example Broadband", "household", category.name]) {
    const filtered = await call("/transactions?search=" + encodeURIComponent(term) + filters, { token });
    assert.deepEqual(filtered.transactions.map((entry) => entry._id), [tx._id]);
    assert.deepEqual(filtered.transactions[0].tags, ["household", "utilities"]);
  }
  assert.equal((await call("/transactions?search=household", { token: bob.token })).total, 0);
  const txCsv = await call("/transactions/export?search=household" + filters, { token });
  assert.match(txCsv.toString(), /"Timestamp \(UTC\)".*"Tags"/);
  assert.match(txCsv.toString(), /household, utilities/);
  assert.doesNotMatch(txCsv.toString(), /Salary/);

  await t.test("local model, review, personalization and simulation isolation", async () => {
    const predictOptions = (body, owner = token) => ({ method: "POST", token: owner, body });
    const predict = async (body, owner = token) =>
      (await call("/categorization/predict", predictOptions(body, owner))).suggestion;
    const preview = { merchant: "Zomato", description: "restaurant dinner meal delivery", amount: 350, currency: "INR", method: "UPI" };
    await call("/categorization/predict", predictOptions(preview, ""), 401);
    await call("/categorization/predict", predictOptions({ ...preview, amount: -1 }), 400);
    assert.equal((await predict(preview)).category.name, "Food & Dining");
    assert.equal((await predict(preview)).source, "model");
    const unknown = await predict({ merchant: "ZXQQZZ", description: "UPI 12345", amount: 35 });
    assert.equal(unknown.confidence, "review");
    assert.equal(unknown.category.name, "Other");

    const manual = async (body) => (await call("/transactions", { token, method: "POST",
      body: { type: "expense", ...body, note: body.description } }, 201)).transaction;
    const reviewable = await manual({ merchant: "ZXQQZZ", amount: 45, currency: "INR" });
    assert.equal(reviewable.categoryReview, "pending");
    assert.ok((await call("/categorization", { token })).pending.some((row) => row._id === reviewable._id));
    const verified = await call("/transactions/" + reviewable._id, { token, method: "PUT",
      body: { confirmCategory: true } });
    assert.equal(verified.transaction.categoryReview, "confirmed");
    const office = (await call("/user/categories", { token, method: "POST",
      body: { name: "Office Expenses", type: "expense" } }, 201)).category;
    const demo = await call("/payments/simulate", { token, method: "POST", body: { ...payment, merchant: "Zomato" } }, 201);
    await call("/payments/review/" + demo.transaction._id, { token, method: "PUT",
      body: { action: "confirmed", category: office._id } });
    assert.equal((await predict(preview)).source, "model");
    const variants = ["Zomato", "ZOMATO!!", "  Zomato  ", "Ｚｏｍａｔｏ"];
    const matches = async (owner) => {
      const guesses = await Promise.all(variants.map((merchant) => predict({ ...preview, merchant }, owner)));
      return guesses.filter((row) => row.category.name === "Office Expenses").length;
    };
    assert.equal(await matches(token), 0);
    const original = await manual(preview);
    assert.equal(original.category.name, "Food & Dining");
    await call("/transactions/" + original._id, { token, method: "PUT", body: { category: office._id } });
    assert.equal(await matches(token), 4);
    assert.equal(await matches(bob.token), 0);
    assert.equal((await predict(preview)).globalLabel, "Food & Dining");
    const paymentWithPreference = await send({ ...payment, eventId: "synthetic-payment-personalized",
      reference: "123456789013", merchant: "Zomato" });
    assert.equal(paymentWithPreference.transaction.categorization.source, "personalized");
    assert.equal(paymentWithPreference.transaction.category.name, "Office Expenses");
    await call("/payments/device/review/" + paymentWithPreference.transaction._id, { token: deviceToken, method: "PUT",
      body: { action: "confirmed", category: category._id } });
    assert.equal((await predict(preview)).category.name, "Bills & Utilities");
    const activity = await call("/categorization", { token });
    assert.equal(activity.corrections.length, 2);
    assert.equal(activity.preferences[0].category, "Bills & Utilities");
    assert.equal((await call("/categorization", { token: bob.token })).corrections.length, 0);
    assert.equal(activity.model.testRows, 450);
    const outage = await categorize(bob.user._id, { merchant: "Uber" }, { model: null });
    assert.equal(outage.source, "unavailable");
    assert.equal(outage.category.name, "Transportation");
    assert.equal((await categorize(alice.user._id, preview, { model: null })).source, "personalized");
    // Leave the original finance scenario's ledger, budgets, and report totals intact.
    await Promise.all([reviewable._id, original._id, paymentWithPreference.transaction._id].map((id) =>
      call("/transactions/" + id, { token, method: "DELETE" })));
  });

  const secondary = await call("/bills", { token, method: "POST", body: { name: "Mobile", merchant: "Mobile Co",
    category: "Mobile recharge", currency: "INR", expectedMinor: 49900, startDue: today, recurrence: "once", reminderOffsets: [0] } }, 201);
  const third = await call("/bills", { token, method: "POST", body: { ...secondary.bill, name: "Mobile second line" } }, 201);
  const partial = await send({ ...payment, eventId: "synthetic-payment-id-5", reference: "", merchant: "Mobile Co", amountMinor: 10000 });
  const matches = await call("/bills/matches/" + partial.transaction._id, { token });
  assert.equal(matches.candidates.length, 2);
  const chosen = matches.candidates.find((item) => item.bill === third.bill._id);
  await call("/bills/matches/" + partial.transaction._id, { token, method: "PUT", body: { occurrence: chosen._id } });
  assert.equal((await getRows()).occurrences.find((item) => item._id === chosen._id).status, "partially paid");

  const statement = await call(reportPath, { token });
  assert.equal(statement.transactionCount, 3);
  assert.equal(statement.totals[0].expenseMinor, 99900);
  assert.equal(statement.totals[0].incomeMinor, 1000000);
  assert.equal(statement.totals[0].savingsMinor, 900100);
  assert.equal(statement.totals[0].apps[0].label, "Google Pay");
  assert.equal((await call(reportPath, { token: bob.token })).transactionCount, 0);
  const csv = await call("/reports/statement/csv?period=daily&anchor=" + today, { token });
  assert.match(csv.toString(), /personal wallet records/i);
  assert.match(csv.toString(), /Example Broadband/);
  const pdf = await call("/reports/statement/pdf?period=daily&anchor=" + today, { token });
  assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
  if (process.env.TEST_STATEMENT_PDF) await writeFile(process.env.TEST_STATEMENT_PDF, pdf);

  const yesterdayMonthEnd = plusDays(today.slice(0, 7) + "-01", -1);
  await User.collection.updateOne({ _id: new mongoose.Types.ObjectId(alice.user._id) },
    { $set: { createdAt: dateStart(plusDays(yesterdayMonthEnd, -50)) } });
  await Transaction.updateOne({ _id: tx._id }, { $set: { date: dateStart(yesterdayMonthEnd) } });
  await call("/reports/monthly/preferences", { token: bob.token, method: "PUT", body: { enabled: false, notify: false } });
  const afterReminders = new Date(+dateStart(today) + 12 * 60 * 60 * 1000);
  await runFinanceJobs(afterReminders);
  await runFinanceJobs(afterReminders);
  const archive = await call("/reports/monthly", { token });
  assert.equal(archive.statements.length, 1);
  assert.equal(archive.statements[0].summary.transactionCount, 1);
  const archived = await call("/reports/monthly/" + archive.statements[0].month + "/csv", { token });
  assert.match(archived.toString(), /Example Broadband/);
  await call("/reports/monthly/" + archive.statements[0].month + "/csv", { token: bob.token }, 404);
  const { notifications } = await call("/reports/notifications", { token });
  assert.equal(notifications.filter((item) => item.kind === "statement").length, 1);
  assert.equal(notifications.filter((item) => item.kind === "bill").length, 2);
  await call("/reports/notifications/read", { token, method: "PUT" }, 204);
  assert.ok((await call("/reports/notifications", { token })).notifications.every((item) => item.read));
  await call("/bills/" + bill._id, { token: bob.token, method: "DELETE" }, 404);
  await call("/bills/" + bill._id, { token, method: "DELETE" }, 204);
  const afterArchive = await getRows();
  assert.ok(!afterArchive.bills.some((item) => item._id === bill._id));
  assert.equal(afterArchive.occurrences.find((item) => item.bill === bill._id)?.paidMinor, 89900);
  const upcoming = await call("/bills?from=" + plusDays(today, 1) + "&through=" + plusDays(today, 45), { token });
  assert.ok(!upcoming.occurrences.some((item) => item.bill === bill._id));
  await call("/payments/devices/" + device.id, { token, method: "DELETE" }, 204);
  await call("/payments/device/session", { token: deviceToken }, 401);

  await t.test("completed cash flow reconciles reports, ledger, exports and budgets", async () => {
    const owner = await member("checkpoint");
    const usersCategories = (await call("/user/categories", { token: owner.token })).categories;
    const income = usersCategories.find((row) => row.name === "Salary")._id;
    const expense = usersCategories.find((row) => row.name === "Shopping")._id;
    const yesterday = plusDays(today, -1);
    const tomorrow = plusDays(today, 1);
    const options = { token: owner.token };
    const originalTime = new Date();
    const earlier = new Date(originalTime.getTime() - 2);
    const later = new Date(originalTime.getTime() + 45 * 60_000);
    const add = (merchant, type, amount, currency, date) => call("/transactions", { ...options, method: "POST",
      body: { merchant, type, amount, currency, date, category: type === "income" ? income : expense } }, 201);
    await add("Recorded salary", "income", 123456.78, "INR", earlier);
    await add("Recorded expense", "expense", 1234.56, "INR", earlier);
    await add("Recorded JPY expense", "expense", 12345, "JPY", earlier);
    await add("Scheduled income", "income", 5000, "INR", later);
    await add("Scheduled expense", "expense", 6000, "INR", dateStart(tomorrow));
    const { transaction: pending } = await add("Pending expense", "expense", 1000, "INR", earlier);
    await Transaction.updateOne({ _id: pending._id }, { paymentStatus: "pending" });
    await call("/budgets", { ...options, method: "POST", body: { category: expense, limitAmount: 5000, month, year } }, 201);
    const path = "?period=custom&start=" + yesterday + "&end=" + tomorrow;
    const report = await call("/reports/statement" + path, options);
    assert.equal(report.transactionCount, 3);
    assert.deepEqual(report.totals.map((r) => [r.currency, r.incomeMinor, r.expenseMinor, r.savingsMinor]),
      [["INR", 12345678, 123456, 12222222], ["JPY", 0, 12345, -12345]]);
    const before = await buildStatement({ _id: new mongoose.Types.ObjectId(owner.user._id), currency: "INR" },
      report.range, new Date(earlier.getTime() - 1));
    assert.equal(before.transactionCount, 0);
    const cutoff = await buildStatement({ _id: new mongoose.Types.ObjectId(owner.user._id), currency: "INR" },
      report.range, earlier);
    assert.equal(cutoff.transactionCount, 3);
    const visible = (await call("/transactions", options)).transactions;
    assert.equal(visible.filter((r) => r.ledgerStatus === "scheduled").length, 2);
    const filter = "&startDate=" + yesterday + "&endDate=" + dateStart(plusDays(tomorrow, 1)).toISOString();
    const completed = await call("/transactions?status=completed" + filter, options);
    assert.deepEqual(completed.transactions.map((row) => row._id).sort(), report.transactions.map((row) => row.id).sort());
    assert.equal((await call("/transactions?status=scheduled" + filter, options)).total, 2);
    assert.equal((await call("/budgets?year=" + year + "&month=" + month, options)).budgets[0].spent, 1234.56);
    const summary = await call("/transactions/summary?year=" + year + "&month=" + month, options);
    assert.equal(summary.transactionCount, 3);
    assert.equal(summary.byCurrency.find((row) => row.currency === "INR").incomeMinor, 12345678);
    const reportCsv = await call("/reports/statement/csv" + path, options);
    assert.doesNotMatch(reportCsv.toString(), /Scheduled income|Scheduled expense|Pending expense/);
    const ledgerCsv = await call("/transactions/export?status=scheduled" + filter, options);
    assert.match(ledgerCsv.toString(), /Scheduled income.*scheduled/);
  });
});
