import { useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { useSelector } from "react-redux";
import { ArrowDownLeft, ArrowUpRight, CalendarDays, Eye, EyeOff, List, PiggyBank, Plus, Sparkles } from "lucide-react";
import useWalletData from "../customHooks/useWalletData.js";
import { Empty, Metric, PageHeading, Panel, Progress, Status } from "../components/Design.jsx";
import { WalletDonut, WalletTrend } from "../components/WalletCharts.jsx";
import { dashboardRange, offsetDays, percentChange, statementPath, trendBins } from "../utils/dashboardData.js";
import { formatMoney, indiaDay, toMinor } from "../utils/finance.js";
import { categoryIcon, displayDate, displayMoney, rateFor, transactionTitle } from "../utils/presentation.js";

const presets = [["month", "This month"], ["previous", "Last month"], ["quarter", "Last 90 days"],
  ["year", "This year"], ["custom", "Custom dates"]];
const zero = { incomeMinor: 0, expenseMinor: 0, savingsMinor: 0, categories: [], apps: [] };
const chartLink = (to, label) => <Link className="panel-link" to={to}>{label} <span aria-hidden="true">→</span></Link>;

export default function Dashboard({ analytics = false }) {
  const { openEntry, revision } = useOutletContext();
  const user = useSelector((state) => state.user.currentUser);
  const preferred = user?.currency || "INR";
  const today = indiaDay();
  const [preset, setPreset] = useState("month");
  const [custom, setCustom] = useState({ start: today.slice(0, 7) + "-01", end: today });
  const [selected, setSelected] = useState("");
  const [masked, setMasked] = useState(() => localStorage.getItem("wallet-hide-balances") === "true");
  const range = dashboardRange(preset, custom, today);
  const statement = useWalletData(statementPath(range), revision, 45_000);
  const previous = useWalletData(statementPath(range?.comparison), revision);
  const budgets = useWalletData(analytics ? null : "/budgets?month=" + Number(today.slice(5, 7)) + "&year=" + today.slice(0, 4), revision, 60_000);
  const bills = useWalletData(analytics ? null : "/bills?from=" + today + "&through=" + offsetDays(today, 30), revision, 60_000);
  const goals = useWalletData(analytics ? null : "/goals", revision, 60_000);
  const codes = [...new Set([preferred, ...(statement.data?.totals || []).map((item) => item.currency),
    ...(budgets.data?.budgets || []).map((item) => item.currency),
    ...(bills.data?.occurrences || []).map((item) => item.currency),
    ...(goals.data?.goals || []).map((goal) => goal.currency || preferred)].filter(Boolean))];
  const currency = selected && codes.includes(selected) ? selected : statement.data?.totals.some((item) => item.currency === preferred) ?
    preferred : statement.data?.totals[0]?.currency || preferred;
  const allRows = statement.data?.transactions || [];
  const rows = allRows.filter((row) => row.currency === currency);
  const data = statement.data?.totals.find((item) => item.currency === currency) || zero;
  const past = previous.data?.totals.find((item) => item.currency === currency);
  const left = (budgets.data?.budgets || []).filter((item) => item.currency === currency);
  const due = (bills.data?.occurrences || []).filter((item) => item.currency === currency && item.remainingMinor > 0 && !item.definition.archivedAt);
  const activeGoals = (goals.data?.goals || []).filter((item) => (item.currency || preferred) === currency);
  const budgetSum = left.reduce((sum, record) => sum + toMinor(record.remaining, currency), 0);
  const dueSum = due.reduce((sum, item) => sum + item.remainingMinor, 0);
  const money = (amount) => masked ? "••••" : formatMoney(amount, currency);
  const latest = data.incomeMinor > 0 ? rateFor(data) : null;
  const chart = useMemo(() => statement.data ? trendBins(statement.data.transactions, currency,
    statement.data.range.start, statement.data.range.end) : [], [statement.data, currency]);

  function changeDetail(current, old) {
    if (masked) return "Amounts hidden";
    if (!range?.comparison) return "In the selected period";
    const percent = percentChange(current, old, Boolean(past && statement.data));
    if (percent === null) return "No comparable prior amount";
    return (percent > 0 ? "+" : "") + percent + "% vs " + (preset === "month" ? "same dates last month" : "previous month");
  }
  const title = analytics ? "Analytics" : "Dashboard";

  return <div className="wallet-finance">
    <PageHeading title={title} description={analytics ? "Compare income, expenses and spending sources across a date range." : "See recorded cash flow, spending and upcoming commitments."}
      actions={!analytics && <>
        <button onClick={() => openEntry("income")}><ArrowDownLeft size={16} /> Add income</button>
        <button className="wallet-primary" onClick={() => openEntry("expense")}><Plus size={16} /> Add expense</button>
      </>} />
    <div className="wallet-fields dashboard-filters">
      <label>Period<select aria-label="Period" value={preset} onChange={(event) => setPreset(event.target.value)}>
        {presets.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
      {preset === "custom" && <>
        <label>From<input type="date" value={custom.start} max={custom.end} onChange={(event) => setCustom({ ...custom, start: event.target.value })} /></label>
        <label>Through<input type="date" value={custom.end} min={custom.start} onChange={(event) => setCustom({ ...custom, end: event.target.value })} /></label>
      </>}
      {range && <p>{displayDate(range.start)} · {displayDate(range.end)}</p>}
    </div>
    {!range && <p className="wallet-error" role="alert">Choose a start date on or before the end date.</p>}
    {statement.error && <p className="wallet-error" role="alert">{statement.error}</p>}
    {statement.loading && <p className="wallet-panel" role="status">Loading recorded activity…</p>}
    {statement.data && <>
      <section className="wallet-panel hero-balance">
        <div>
          <div className="hero-line"><h2>Recorded net cash flow</h2>
            <button className="hero-visibility" aria-label={masked ? "Show balances" : "Hide balances"} aria-pressed={masked}
              onClick={() => { localStorage.setItem("wallet-hide-balances", String(!masked)); setMasked(!masked); }}>
              {masked ? <Eye size={15} /> : <EyeOff size={15} />}</button>
            {codes.length > 1 && <select aria-label="Dashboard currency" className="hero-currency" value={currency}
              onChange={(event) => setSelected(event.target.value)}>{codes.map((code) => <option key={code}>{code}</option>)}</select>}
          </div>
          <div className="hero-total">{money(data.savingsMinor)}</div>
          <p>Recorded income less recorded expenses · {currency}</p>
        </div>
        {!analytics && <div className="hero-scheduled" aria-label="Current financial commitments">
          <Link to="/budgets"><small>Monthly budget left</small><strong>{budgets.loading ? "…" : left.length ? money(budgetSum) : "—"}</strong></Link>
          <Link to="/bills"><small>Bills due in 30 days</small><strong>{bills.loading ? "…" : bills.error ? "—" : money(dueSum)}</strong></Link>
        </div>}
      </section>
      <div className="metrics-grid">
        <Metric label="Recorded income" value={money(data.incomeMinor)} detail={changeDetail(data.incomeMinor, past?.incomeMinor)} tone="positive" icon={ArrowDownLeft} />
        <Metric label="Recorded expenses" value={money(data.expenseMinor)} detail={changeDetail(data.expenseMinor, past?.expenseMinor)} tone="negative" icon={ArrowUpRight} />
        <Metric label="Savings rate" value={masked ? "••••" : latest === null ? "—" : latest + "%"}
          detail={latest === null ? "Requires recorded income" : "Net cash flow as a share of income"} icon={PiggyBank} />
        <Metric label="Transactions" value={statement.data.transactionCount.toLocaleString("en-IN")} detail="Recorded across all currencies" icon={List} />
      </div>
      <div className="wallet-columns dashboard-charts">
        <Panel title="Income vs expense" description={"Recorded activity · " + currency}>
          <WalletTrend rows={chart} currency={currency} masked={masked} hasData={Boolean(rows.length)} />
        </Panel>
        <Panel title="Spending by category" description={"Recorded expenses · " + currency}>
          <WalletDonut items={data.categories} currency={currency} masked={masked} />
        </Panel>
      </div>
      {analytics ? <div className="wallet-columns">
        <Panel title="Payment application breakdown" description={"Recorded expenses · " + currency}>
          {masked ? <Empty title="Amounts are hidden" /> : data.apps.length ? data.apps.map((app) => <div className="wallet-bar" key={app.label}>
            <span>{app.label}</span><progress value={app.amountMinor} max={data.expenseMinor || 1} aria-label={app.label} />
            <strong>{money(app.amountMinor)}</strong></div>) : <Empty title="No expenses in this period" />}
        </Panel>
        <Panel title="Financial insights" action={chartLink("/reports", "Statements")}>
          {masked ? <Empty title="Amounts are hidden" /> : <Insights items={statement.data.insights} />}
        </Panel>
      </div> : <div className="wallet-columns dashboard-bottom">
        <div className="dashboard-stack">
          <Panel title="Recent transactions" description="Latest recorded activity in this period" action={chartLink("/transactions", "View transactions")}>
            {allRows.length ? <ul className="ledger-list">{allRows.slice(0, 6).map((row) => {
              const Icon = categoryIcon(row.category);
              return <li key={row.id}><span className={"category-mark" + (row.type === "expense" ? " is-expense" : "")}><Icon size={17} /></span>
                <div><strong className="ledger-name">{transactionTitle(row)}</strong><small>{row.category} · {displayDate(row.date)}</small></div>
                <span className={"ledger-price " + (row.type === "income" ? "tone-positive" : "")}>{masked ? "••••" :
                  (row.type === "income" ? "+" : "−") + formatMoney(row.amountMinor, row.currency)}</span>
              </li>;
            })}</ul> : <Empty title="No recorded transactions"><Link to="/transactions">Open Transactions</Link></Empty>}
          </Panel>
          <Panel title="Smart insights" action={chartLink("/ai-insights", "More insights")}>
            {masked ? <Empty title="Amounts are hidden" /> : <Insights items={statement.data.insights} />}
          </Panel>
        </div>
        <div className="dashboard-stack">
          <Panel title="Budget progress" description={"This month · " + currency} action={chartLink("/budgets", "Budgets")}>
            {budgets.error ? <p role="alert">{budgets.error}</p> : budgets.loading ? <p role="status">Loading budgets…</p> :
              left.length ? left.slice(0, 4).map((item) => <div className="mini-progress" key={item._id}>
                <div className="mini-progress-head"><strong>{item.category?.name || "Category"}</strong>
                  <span>{masked ? "••••" : displayMoney(item.spent, currency) + " / " + displayMoney(item.limitAmount, currency)}</span></div>
                {!masked && <Progress label={item.category?.name || "Budget"} value={item.percentUsed} tone={item.remaining < 0 ? "negative" : item.percentUsed >= 80 ? "warning" : "positive"} />}
              </div>) : <Empty title="No budgets for this currency" />}
          </Panel>
          <Panel title="Upcoming bills" description="Scheduled over the next 30 days" action={chartLink("/bills", "Bills")}>
            {bills.error ? <p role="alert">{bills.error}</p> : bills.loading ? <p role="status">Loading bills…</p> :
              due.length ? <ul className="ledger-list">{due.slice(0, 4).map((item) => <li key={item._id}>
                <span className="category-mark"><CalendarDays size={16} /></span><div><strong className="ledger-name">{item.definition.name}</strong>
                  <small>{displayDate(item.due)}</small></div>
                <span className="ledger-price">{money(item.remainingMinor)}</span></li>)}</ul> : <Empty title="No upcoming bills in this currency" />}
          </Panel>
          <Panel title="Savings goals" action={chartLink("/goals", "Goals")}>
            {goals.error ? <p role="alert">{goals.error}</p> : goals.loading ? <p role="status">Loading goals…</p> :
              activeGoals.length ? activeGoals.slice(0, 4).map((item) => <div className="mini-progress" key={item._id}>
                <div className="mini-progress-head"><strong>{item.title}</strong>{item.status === "completed" ?
                  <Status tone="positive">Completed</Status> : <span>{masked ? "••••" : displayMoney(item.savedAmount, currency)}</span>}</div>
                {!masked && <Progress label={item.title} value={item.targetAmount > 0 ? item.savedAmount / item.targetAmount * 100 : 0} />}
              </div>) : <Empty title="No savings goals in this currency" />}
          </Panel>
        </div>
      </div>}
    </>}
  </div>;
}
function Insights({ items }) {
  return <ul className="insight-list">{items.map((item, index) => <li key={index}><Sparkles size={15} />{item}</li>)}</ul>;
}
