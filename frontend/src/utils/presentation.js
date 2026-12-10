import { Banknote, BusFront, CircleDollarSign, Coffee, FileText, HeartPulse, House, ShoppingBag, ShoppingBasket, Tag, Tv2 } from "lucide-react";
import { formatMoney, toMinor } from "./finance.js";

export const displayMoney = (amount, currency) => formatMoney(toMinor(amount, currency), currency);
export const displayDate = (day) => new Intl.DateTimeFormat("en-IN", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
}).format(new Date(day.slice(0, 10) + "T12:00:00Z"));
export const displayTime = (instant) => new Intl.DateTimeFormat("en-IN", {
  hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata",
}).format(new Date(instant));
export const prettyName = (text) => text ? text[0].toUpperCase() + text.slice(1) : "—";
export const transactionTitle = (row) => row.merchant || row.note || (typeof row.category === "string" ? row.category : row.category?.name) || "Transaction";
export function categoryIcon(category = "") {
  const name = (category || "").toLowerCase();
  if (/income|salary|job|freelance/.test(name)) return Banknote;
  if (/food|dining|coffee|restaurant/.test(name)) return Coffee;
  if (/grocer|supermarket/.test(name)) return ShoppingBasket;
  if (/shopping|cloth/.test(name)) return ShoppingBag;
  if (/transport|travel|fuel/.test(name)) return BusFront;
  if (/rent|home|housing/.test(name)) return House;
  if (/bill|utilit|internet/.test(name)) return FileText;
  if (/health|medical/.test(name)) return HeartPulse;
  if (/entertain|subscription/.test(name)) return Tv2;
  if (/finance|saving/.test(name)) return CircleDollarSign;
  return Tag;
}
export function rateFor({ incomeMinor, savingsMinor }) {
  return incomeMinor > 0 ? Math.round(1000 * savingsMinor / incomeMinor) / 10 : null;
}
