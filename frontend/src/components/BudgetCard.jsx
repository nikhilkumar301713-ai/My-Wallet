import { Pencil, Trash2, WalletCards } from "lucide-react";
import { BudgetForecast } from "./SpendingIntelligence.jsx";
import { Panel, Progress, Status } from "./Design.jsx";
import { displayMoney } from "../utils/presentation.js";

export default function BudgetCard({ budget, risk, edit, remove }) {
  const { category, limitAmount, spent, percentUsed, remaining, recommendedIncrease, upcomingCommitment, currency = "USD" } = budget;
  const status = remaining < 0 ? ["Over budget", "negative"] : remaining === 0 ? ["Limit reached", "warning"] :
    percentUsed >= 80 ? ["Near limit", "warning"] : ["On track", "positive"];
  return <Panel className="planning-card">
    <div className="planning-top"><span className="category-mark"><WalletCards size={17} /></span>
      <Status tone={status[1]}>{status[0]}</Status></div>
    <h3>{category?.name || "Archived category"}</h3>
    <dl className="planning-amounts">{[["Allocated", limitAmount], ["Spent", spent], ["Remaining", remaining]].map(([label, amount]) =>
      <div key={label}><dt>{label}</dt><dd className={amount < 0 ? "tone-negative" : ""}>{displayMoney(amount, currency)}</dd></div>)}</dl>
    <div className="planning-progress"><Progress value={percentUsed} label={"Budget used for " + (category?.name || "category")} tone={status[1]} />
      <small>{percentUsed}% used</small></div>
    <BudgetForecast risk={risk} currency={currency} />
    {upcomingCommitment > 0 && <p>{displayMoney(upcomingCommitment, currency)} in upcoming utility bills.</p>}
    {recommendedIncrease > 0 && <p className="tone-warning">Additional reserve needed: {displayMoney(recommendedIncrease, currency)}</p>}
    <div className="wallet-actions">
      {category?._id && <button onClick={edit}><Pencil size={14} /> Edit limit</button>}
      <button onClick={remove} aria-label={"Delete budget for " + (category?.name || "category")}><Trash2 size={15} /></button>
    </div>
  </Panel>;
}
