import { Target } from "lucide-react";
import { Panel, Progress, Status } from "./Design.jsx";
import { displayDate, displayMoney } from "../utils/presentation.js";
import { indiaDay } from "../utils/finance.js";

export default function GoalCard({ goal, currency, onContribute }) {
  const unit = goal.currency || currency;
  const percent = goal.targetAmount > 0 ? Math.min(Math.round(100 * goal.savedAmount / goal.targetAmount), 100) : 0;
  const complete = goal.status === "completed";
  return <Panel className="planning-card">
    <div className="planning-top"><span className="category-mark"><Target size={17} /></span>
      <Status tone={complete ? "positive" : "neutral"}>{complete ? "Completed" : "In progress"}</Status></div>
    <h3>{goal.title}</h3>
    <dl className="planning-amounts">{[["Saved", goal.savedAmount], ["Target", goal.targetAmount],
      ["Remaining", Math.max(0, goal.targetAmount - goal.savedAmount)]].map(([name, amount]) =>
      <div key={name}><dt>{name}</dt><dd>{displayMoney(amount, unit)}</dd></div>)}</dl>
    <div className="planning-progress"><Progress label={goal.title} value={percent} />
      <small>{percent}% funded{goal.targetDate ? " · Target " + displayDate(indiaDay(new Date(goal.targetDate))) : ""}</small></div>
    {!complete && <button onClick={() => onContribute(goal)}>Add contribution</button>}
  </Panel>;
}
