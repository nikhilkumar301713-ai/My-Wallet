import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import mongoose from "mongoose";
import { app } from "../index.js";
import User from "../models/userModel.js";
import Transaction from "../models/transactionModel.js";
import { runFinanceJobs } from "../services/financeWorker.js";
import { paymentApps } from "../services/payments.js";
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
  await call("/payments/devices/" + device.id, { token, method: "DELETE" }, 204);
  await call("/payments/device/session", { token: deviceToken }, 401);
});
