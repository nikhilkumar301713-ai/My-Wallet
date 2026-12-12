import { useState } from "react";
import { useOutletContext } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarDays, ChartNoAxesCombined, ShieldCheck } from "lucide-react";
import toast from "react-hot-toast";
import { Empty, Metric, Panel, Status } from "./Design.jsx";
import api from "../utils/axiosInstance.js";
import { errorMessage, formatMoney } from "../utils/finance.js";

const money = (amount, currency) => amount === null ? "—" : formatMoney(amount, currency);
const dateLabel = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const chartSeries = [
  ["actualMinor", "Recorded expenses", "#059669"],
  ["scheduledMinor", "Scheduled entries and bills", "#286eb4"],
  ["predictedMinor", "Predicted variable spending", "#8056ab"],
];

export function SpendingForecast({ result, currency, masked = false }) {
  const row = result.data?.projections.find((entry) => entry.currency === currency);
  return <Panel title="Spending forecast" description={currency + " · This month and the next 30 days"}>
    {masked ? <Empty title="Amounts are hidden" /> : result.error ? <p role="status">{result.error}</p> :
    result.loading ? <p role="status">Loading spending forecast…</p> : !row ?
      <Empty title="No spending or commitments in this currency">Record expenses to build a spending history.</Empty> :
      <div className="wallet-finance">
        <div className="metrics-grid spending-forecast-metrics">
          {[[row.month, "Projected month-end spending", ChartNoAxesCombined],
            [row.next7, "Next 7 days", CalendarDays], [row.next30, "Next 30 days", CalendarDays]].map(([range, label, icon]) =>
            <Metric key={label} label={label} icon={icon} value={row.ambiguous ? "Review bill matches" : range.projectedMinor === null ? "Insufficient history" : money(range.projectedMinor, currency)}
              detail={row.ambiguous ? "Unlinked payments may cover multiple bills" : range.projectedMinor === null ? money(range.knownMinor, currency) + " recorded or committed" :
                money(range.predictedMinor, currency) + " in predicted variable expenses"} />)}
        </div>
        {row.ambiguous && <p className="text-sm">Some commitments may overlap with unlinked transactions. Review bill matches to restore projected totals.</p>}
        {row.partial && <p className="text-sm">Some categories lack enough history and contribute only recorded or scheduled amounts.</p>}
        <div className="chart-shell" role="group" aria-label={"Recorded and forecast expenses in " + currency}>
          <div className="chart-legend">{chartSeries.map(([key, label, color]) =>
            <span key={key}><i style={{ background: color }} />{label}</span>)}</div>
          <ResponsiveContainer width="100%" height={242}>
            <BarChart data={row.chart} margin={{ top: 10, right: 10, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
              <XAxis dataKey="date" tickFormatter={(value) => dateLabel.format(new Date(value))}
                tick={{ fill: "var(--muted)", fontSize: 10 }} minTickGap={25} axisLine={false} tickLine={false} />
              <YAxis width={60} tick={{ fill: "var(--muted)", fontSize: 10 }} axisLine={false} tickLine={false}
                tickFormatter={(value) => formatMoney(value, currency, { notation: "compact", minimumFractionDigits: 0, maximumFractionDigits: 1 })} />
              <Tooltip contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", color: "var(--ink)" }}
                labelFormatter={(value) => dateLabel.format(new Date(value))} formatter={(value, name) => [money(value, currency), name]} />
              {chartSeries.map(([key, label, color]) => <Bar key={key} dataKey={key} name={label} fill={color} stackId="spending" isAnimationActive={false} />)}
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="wallet-fields text-sm">
          <span>Month to date: <strong>{money(row.month.actualMinor, currency)}</strong></span>
          <span>Recorded bill spending: <strong>{money(row.month.recordedBillsMinor, currency)}</strong></span>
          <span>Upcoming recurring bills: <strong>{money(row.month.recurringMinor, currency)}</strong></span>
          <span>Other bills: <strong>{money(row.month.otherBillMinor, currency)}</strong></span>
          <span>Scheduled entries: <strong>{money(row.month.scheduledMinor, currency)}</strong></span>
        </div>
        {row.categories.length > 0 && <div className="wallet-table-wrap overflow-x-auto">
          <table className="wallet-table">
            <caption className="text-left text-sm font-semibold">Category projections</caption>
            <thead><tr><th>Category</th><th>Recorded this month</th><th>Month end</th><th>7 days</th><th>30 days</th><th>Forecast method</th></tr></thead>
            <tbody>{row.categories.map(({ category, name, model, month, next7, next30 }) =>
              <tr key={category}><th scope="row">{name}</th><td>{money(month.actualMinor, currency)}</td>
                <td>{money(month.projectedMinor, currency)}</td><td>{money(next7.projectedMinor, currency)}</td>
                <td>{money(next30.projectedMinor, currency)}</td><td>{model || "Insufficient history"}</td></tr>)}</tbody>
          </table>
        </div>}
        <p className="text-sm">Variable forecasts start tomorrow. The 7- and 30-day totals include remaining commitments today. Recent forecast errors determine the method for each category. Categories with sparse history may be estimated together.</p>
      </div>}
  </Panel>;
}

const riskLabels = {
  exceeded: ["Already over budget", "negative"], likely: ["Likely to exceed", "negative"],
  approaching: ["Approaching limit", "warning"], insufficient: ["Insufficient history", "neutral"],
  "on-track": ["On track", "positive"], "review-bills": ["Review bill matches", "warning"],
};

export function BudgetForecast({ risk, currency }) {
  if (!risk) return null;
  const [label, tone] = riskLabels[risk.status];
  return <div className="planning-progress">
    <div className="wallet-actions"><strong>Month-end outlook</strong><Status tone={tone}>{label}</Status></div>
    {risk.knownMinor === null ? <p>Review unlinked bill payments to reconcile the month-end outlook.</p> : risk.projectedMinor === null ? <p>{money(risk.knownMinor, currency)} recorded or committed. More history is needed for a full projection.</p> :
      <p>{money(risk.actualMinor, currency)} spent of {money(risk.limitMinor, currency)}. Projected month-end spending is {money(risk.projectedMinor, currency)}.</p>}
  </div>;
}

export function SpendingAlerts({ result, currency }) {
  const { invalidate } = useOutletContext();
  const [pending, setPending] = useState(null);
  const [reviewed, setReviewed] = useState([]);
  async function review(id, status) {
    setPending(id);
    try {
      await api.put("/spending-intelligence/alerts/" + id, { status });
      setReviewed((previous) => [...previous, id]);
      invalidate();
      toast.success(status === "expected" ? "Marked as expected" : "Alert dismissed");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(null);
    }
  }
  const alerts = (result.data?.alerts || []).filter((row) => row.currency === currency && !reviewed.includes(row.id));
  return <Panel title="Unusual spending" description={currency + " · Review recent expenses that differ from your history"}>
    {result.error ? <p role="status">{result.error}</p> : result.loading ? <p role="status">Checking spending…</p> : alerts.length ?
      <ul className="wallet-list">{alerts.map((row) => <li key={row.id}>
        <div className="wallet-finance">
          <strong>{row.merchant}</strong>
          <small>{row.category} · {dateLabel.format(new Date(row.date))} · {money(row.amountMinor, currency)}</small>
          <details><summary>Why this was flagged</summary>
            {row.reasons.map((reason) => <p key={reason.kind + reason.basis} className="text-sm">{reason.kind === "amount" ?
              "This amount exceeded " + money(reason.threshold, currency) + ". Your typical " + reason.basis + " expense is " +
              money(reason.typical, currency) + " across " + reason.samples + " earlier expenses." :
              reason.count + " expenses at this merchant in seven days versus a typical " + reason.typical + " per week."}</p>)}
          </details>
          <div className="wallet-actions"><button disabled={pending !== null} onClick={() => review(row.id, "expected")}>Mark as expected</button>
            <button disabled={pending !== null} onClick={() => review(row.id, "dismissed")}>Dismiss</button></div>
        </div>
      </li>)}</ul> : <Empty title="No unusual expenses to review" icon={ShieldCheck}>Alerts appear when there is enough spending history to compare.</Empty>}
  </Panel>;
}
