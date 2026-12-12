import test from "node:test";
import assert from "node:assert/strict";
import { entryInstant, parseDescription, parseReceipt } from "../services/entryParsing.js";
import { descriptionClock, descriptions } from "../scripts/fixtures/entryFixtures.js";

test("supported descriptions preserve original currencies and require review for missing facts", () => {
  for (const [text, expected] of descriptions) {
    const { draft } = parseDescription(text, "INR", "Asia/Kolkata", descriptionClock);
    for (const [name, value] of Object.entries(expected)) {
      assert.equal(name === "date" ? draft.date.slice(0, 10) : draft[name], value, text + " " + name);
    }
  }
  assert.equal(parseDescription("Spent -120 today", "INR", "UTC", descriptionClock).draft.amount, null);
  assert.equal(parseDescription("Paid JPY 30.25 yesterday", "INR", "UTC", descriptionClock).draft.amount, null);
});

test("relative dates obey the account zone and a DST fold or gap needs review", () => {
  const now = new Date("2026-12-12T01:00:00Z");
  assert.equal(parseDescription("Paid 100 today", "INR", "Asia/Kolkata", now).draft.date.slice(0, 10), "2026-12-12");
  assert.equal(parseDescription("Paid 100 today", "USD", "America/Los_Angeles", now).draft.date.slice(0, 10), "2026-12-11");
  assert.equal(parseDescription("Paid 100 today at 5:30 pm", "INR", "Asia/Kolkata", now).draft.date, "2026-12-12T17:30");
  assert.equal(entryInstant("2026-12-12T12:00", "Asia/Kolkata").toISOString(), "2026-12-12T06:30:00.000Z");
  assert.equal(entryInstant("2026-03-08T02:30", "America/Los_Angeles"), null);
  assert.equal(entryInstant("2026-11-01T01:30", "America/Los_Angeles"), null);
});

test("receipt parser selects payable, detects conflicting totals and abstains at low OCR confidence", () => {
  const receipt = "CITY STORES\nInvoice\nDate 12/12/2026\nSubtotal 350.00\nGST 18.00\nGRAND TOTAL INR 368.00\nUPI";
  const extract = (text, confidence = 94) => parseReceipt(text, "INR", "Asia/Kolkata", confidence);
  const result = extract(receipt);
  assert.equal(result.draft.amount, 368);
  assert.equal(result.tax, 18);
  assert.equal(result.draft.paymentMethod, "UPI");
  assert.equal(extract(receipt + "\nAmount Payable INR 365.00").draft.amount, null);
  assert.equal(extract(receipt, 40).draft.amount, null);
  assert.equal(extract("SHOP\nSUBTOTAL 123.10\nTOTAL TAX 3.10").draft.amount, null);
  assert.equal(extract("SHOP\nGRAND TOTAL INR 250.0O").draft.amount, null);
  assert.equal(extract("SHOP\nAMOUNT PAYABLE KWD 3.125\nTAX 0.125").tax, 0.125);
});
