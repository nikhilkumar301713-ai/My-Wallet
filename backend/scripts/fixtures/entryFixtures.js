import sharp from "sharp";

const fixture = (label, format, lines, merchant, date, amount, currency, tax, options = {}) =>
  ({ label, format, lines, expected: { merchant, date, amount, currency, tax }, ...options });

export const receipts = [
  fixture("Indian retail", "png", ["MARKET SQUARE", "Tax Invoice", "Date: 12/12/2026", "Rice 2 kg   239.00",
    "Subtotal   239.00", "GST   11.00", "GRAND TOTAL   INR 250.00", "Paid by UPI"],
    "MARKET SQUARE", "2026-12-12", 250, "INR", 11),
  fixture("Indian grouped amount", "jpeg", ["CITY GROCERS", "Cash Memo", "11-Dec-2026",
    "Basket   1,200.00", "Tax   50.75", "Amount Payable   Rs. 1,250.75", "CARD"],
    "CITY GROCERS", "2026-12-11", 1250.75, "INR", 50.75, { rotate: 1.2 }),
  fixture("Euro invoice", "webp", ["CENTRAL CAFE", "Receipt", "2026-12-10", "Meal   21.00",
    "VAT   2.50", "Total Amount   EUR 23.50", "Cash"],
    "CENTRAL CAFE", "2026-12-10", 23.5, "EUR", 2.5, { alternate: true }),
  fixture("Yen receipt", "png", ["TOKYO STATION", "Invoice", "09/12/26", "Total Payable   JPY 3200", "Card"],
    "TOKYO STATION", "2026-12-09", 3200, "JPY", null),
  fixture("Three decimal currency", "jpeg", ["COASTAL SUPPLIES", "Tax Invoice", "8 December 2026", "Tax Amount   0.375",
    "Grand Total   KWD 5.625"], "COASTAL SUPPLIES", "2026-12-08", 5.625, "KWD", 0.375, { blur: 0.7 }),
  fixture("Split payable label", "png", ["RIVER BOOKSTORE", "Receipt", "07.12.2026", "Sub Total   39.00", "Total Payable", "USD 40.00"],
    "RIVER BOOKSTORE", "2026-12-07", 40, "USD", null, { alternate: true }),
  fixture("Conflicting final totals", "webp", ["TWIN MART", "2026-12-06", "Grand Total   INR 140.00", "Amount Payable   INR 190.00"],
    "TWIN MART", "2026-12-06", null, "", null),
  fixture("Faint thermal print", "jpeg", ["METRO COFFEE", "2026-12-04", "GST   12.50", "Net Payable   INR 262.50"],
    "METRO COFFEE", "2026-12-04", 262.5, "INR", 12.5, { blur: 1.1, rotate: -2, faint: true }),
  fixture("Occluded amount", "jpeg", ["HILLSIDE STORE", "2026-12-03", "Grand Total   INR 249.00"],
    "HILLSIDE STORE", "2026-12-03", 249, "INR", null, { occluded: true }),
  fixture("Rupee symbol", "png", ["NORTH BAKERY", "2026-12-02", "Grand Total   ₹175.50"],
    "NORTH BAKERY", "2026-12-02", 175.5, "INR", null),
];

const xml = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

export async function receiptImage(item = receipts[0]) {
  const width = 920;
  const height = 105 + item.lines.length * 49;
  const lines = item.lines.map((line, index) => {
    const y = 62 + index * 49;
    const weight = index === 0 || /total|payable/i.test(line) ? "700" : "400";
    const tokens = line.split(/\s{3,}/);
    return '<text x="55" y="' + y + '" font-weight="' + weight + '">' + xml(tokens[0]) + "</text>" +
      (tokens.length > 1 ? '<text x="865" y="' + y + '" text-anchor="end" font-weight="' + weight + '">' + xml(tokens[1]) + "</text>" : "");
  }).join("");
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '">' +
    '<rect width="100%" height="100%" fill="' + (item.alternate ? "#f5efe2" : "#ffffff") + '"/>' +
    '<g font-size="31" fill="' + (item.faint ? "#777777" : "#161616") + '" font-family="monospace">' + lines + "</g>" +
    (item.occluded ? '<rect x="570" y="130" width="350" height="65" fill="#eeeeee"/>' : "") + "</svg>";
  let image = sharp(Buffer.from(svg));
  if (item.rotate) image = image.rotate(item.rotate, { background: "#ffffff" });
  if (item.blur) image = image.blur(item.blur);
  return image.toFormat(item.format).toBuffer();
}

export const descriptions = [
  ["Spent ₹250 on lunch today.", { type: "expense", amount: 250, currency: "INR", merchant: "lunch", date: "2026-12-12", paymentMethod: "" }],
  ["Paid 799 for Netflix yesterday.", { type: "expense", amount: 799, currency: "INR", merchant: "Netflix", date: "2026-12-11", paymentMethod: "" }],
  ["Received 15000 salary on Monday.", { type: "income", amount: 15000, currency: "INR", merchant: "salary", date: "2026-12-07", paymentMethod: "" }],
  ["Spent ₹350 on Uber from my card.", { type: "expense", amount: 350, currency: "INR", merchant: "Uber", date: "", paymentMethod: "card" }],
  ["Bought groceries for 1200 last Sunday.", { type: "expense", amount: 1200, currency: "INR", merchant: "groceries", date: "2026-12-06", paymentMethod: "" }],
  ["Paid EUR 15.50 for lunch on 2026-12-10 via cash.", { type: "expense", amount: 15.5, currency: "EUR", merchant: "lunch", date: "2026-12-10", paymentMethod: "cash" }],
  ["Paid JPY 2500 for transport yesterday via card.", { type: "expense", amount: 2500, currency: "JPY", merchant: "transport", date: "2026-12-11", paymentMethod: "card" }],
  ["Spent $100 on lodging today.", { type: "expense", amount: 100, currency: "", merchant: "lodging", date: "2026-12-12", paymentMethod: "" }],
  ["Paid 120 or 150 for a meal yesterday.", { type: "expense", amount: null, currency: "", date: "2026-12-11" }],
  ["Paid KWD 1.475 at bakery yesterday in cash.", { type: "expense", amount: 1.475, currency: "KWD", merchant: "bakery", date: "2026-12-11", paymentMethod: "cash" }],
];
export const descriptionClock = new Date("2026-12-12T10:00:00Z");
