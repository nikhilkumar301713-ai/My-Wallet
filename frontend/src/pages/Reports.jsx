import { lazy, Suspense, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { ArrowDownLeft, ArrowUpRight, CircleDollarSign, PiggyBank, Download, Printer, Share2 } from "lucide-react";
import axios from "../utils/axiosInstance.js";
import { downloadFile, errorMessage, formatMoney, indiaDay } from "../utils/finance.js";

import { Empty, Metric, PageHeading, Panel, Status } from "../components/Design.jsx";
import { WalletDonut, WalletTrend } from "../components/WalletCharts.jsx";
import { trendBins } from "../utils/dashboardData.js";
import { displayDate, rateFor, prettyName } from "../utils/presentation.js";

const StatementTrend = lazy(() => import("../components/StatementTrend.jsx"));
const periods = ["daily", "weekly", "monthly", "quarterly", "yearly", "custom"];
const line = (row, index) => <li key={index}>{row}</li>;

function Breakdown({ title, rows, currency }) {
  if (!rows.length) return null;
  const max = Math.max(1, ...rows.map((row) => row.amountMinor));
  return <section>
    <h3>{title}</h3>
    {rows.map((row) => <div className="wallet-bar" key={row.label}>
      <span>{row.label}</span>
      <progress value={Math.max(0, row.amountMinor)} max={max} aria-label={row.label} />
      <strong>{formatMoney(row.amountMinor, currency)}</strong>
    </div>)}
  </section>;
}

export default function Reports() {
  const preferred = useSelector((state) => state.user.currentUser?.currency);
  const [filter, setFilter] = useState(() => ({ period: "monthly", anchor: indiaDay(), start: indiaDay(), end: indiaDay() }));
  const [statement, setStatement] = useState(null);
  const [archive, setArchive] = useState({ statements: [], preferences: null });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState(40);
  const [selectedCurrency, setSelectedCurrency] = useState("");
  const [trendOpen, setTrendOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setCount(40);
    setError("");
    const refresh = (initial = false) => axios.get("/reports/statement", { params: filter, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setStatement(data); })
      .catch((err) => { if (initial && !controller.signal.aborted) { setStatement(null); setError(errorMessage(err)); } })
      .finally(() => { if (initial && !controller.signal.aborted) setLoading(false); });
    refresh(true);
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, 60_000);
    return () => { clearInterval(timer); controller.abort(); };
  }, [filter]);

  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => axios.get("/reports/monthly", { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setArchive(data); })
      .catch((err) => { if (!controller.signal.aborted) setError(errorMessage(err)); });
    refresh();
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, 60_000);
    return () => { clearInterval(timer); controller.abort(); };
  }, []);

  async function exportFile(format, action = "download", month) {
    setBusy(true);
    setError("");
    try {
      const path = month ? "/reports/monthly/" + month + "/" + format : "/reports/statement/" + format;
      const { data } = await axios.get(path, { params: month ? undefined : filter, responseType: "blob" });
      const suffix = month || (statement.range.start + "-to-" + statement.range.end);
      const name = "my-wallet-" + suffix + "." + format;
      if (action === "share") {
        const file = new File([data], name, { type: "application/pdf" });
        if (!navigator.canShare?.({ files: [file] })) {
          downloadFile(data, name);
          setError("File sharing is unavailable in this browser. The PDF was downloaded for sharing.");
        } else {
          try { await navigator.share({ files: [file], title: "My Wallet financial statement" }); }
          catch (error) {
            if (error.name === "AbortError") return;
            downloadFile(data, name);
            setError("The share sheet is unavailable. The PDF was downloaded for sharing.");
          }
        }
      } else downloadFile(data, name);
    } catch (err) {
      if (err.name !== "AbortError") setError(errorMessage(err));
    } finally { setBusy(false); }
  }

  async function preferences(update) {
    setBusy(true);
    try {
      const { data } = await axios.put("/reports/monthly/preferences", { ...archive.preferences, ...update });
      setArchive((current) => ({ ...current, preferences: data.preferences }));
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }

  const activeTotal = statement?.totals.find((row) => row.currency === (selectedCurrency || preferred)) || statement?.totals[0];
  const chartRows = statement && activeTotal ? trendBins(statement.transactions, activeTotal.currency, statement.range.start, statement.range.end) : [];
  const set = (name, value) => setFilter((current) => ({ ...current, [name]: value }));
  function transactionRows(rows) {
    return rows.map((tx) => <tr key={tx.id}><td>{displayDate(tx.date)}</td><td>{prettyName(tx.type)}</td>
      <td>{tx.category}</td><td>{[tx.merchant, tx.note, tx.reference].filter(Boolean).join(" · ") || "—"}</td>
      <td>{tx.paymentApp || tx.paymentMethod} <small>{tx.status}</small></td>
      <td>{formatMoney(tx.amountMinor, tx.currency)}</td></tr>);
  }

  return <div className="wallet-finance wallet-statement">
    <PageHeading title="Reports & statements" description="Review completed wallet activity by period. Future transactions stay in Transactions. Use your bank’s own records for a verified statement."
      actions={<div className="wallet-actions no-print">
        <button disabled={!statement || loading || busy} className="wallet-primary" onClick={() => exportFile("pdf")}><Download size={16} /> PDF</button>
        <button disabled={!statement || loading || busy} onClick={() => exportFile("csv")}><Download size={16} /> CSV</button>
        <button disabled={!statement || loading || busy} onClick={() => exportFile("pdf", "share")}><Share2 size={16} /> Share PDF</button>
        <button disabled={!statement || loading || busy} onClick={() => window.print()}><Printer size={16} /> Print</button>
      </div>} />
    <section className="wallet-panel wallet-fields no-print" aria-label="Statement range">
      <label>Period<select aria-label="Period" value={filter.period} onChange={(e) => set("period", e.target.value)}>
        {periods.map((period) => <option key={period}>{period}</option>)}
      </select></label>
      {filter.period === "custom" ? <>
        <label>From<input type="date" value={filter.start} max={filter.end} onChange={(e) => set("start", e.target.value)} /></label>
        <label>Through<input type="date" value={filter.end} min={filter.start} onChange={(e) => set("end", e.target.value)} /></label>
      </> : <label>Date in period<input type="date" value={filter.anchor} onChange={(e) => set("anchor", e.target.value)} /></label>}
    </section>
    {error && <p className="wallet-error no-print" role="alert">{error}</p>}
    {loading && <p role="status">Loading statement…</p>}
    {statement && !loading && <>
      {activeTotal && <div className="metrics-grid">
        <Metric label="Recorded income" value={formatMoney(activeTotal.incomeMinor, activeTotal.currency)} icon={ArrowDownLeft} tone="positive" />
        <Metric label="Recorded expenses" value={formatMoney(activeTotal.expenseMinor, activeTotal.currency)} icon={ArrowUpRight} tone="negative" />
        <Metric label="Net savings" value={formatMoney(activeTotal.savingsMinor, activeTotal.currency)} icon={PiggyBank} />
        <Metric label="Savings rate" value={rateFor(activeTotal) === null ? "—" : rateFor(activeTotal) + "%"} icon={CircleDollarSign}
          detail={activeTotal.incomeMinor > 0 ? "Share of recorded income" : "Requires recorded income"} />
      </div>}
      <section className="wallet-panel">
        <div className="wallet-finance-header"><h2>{displayDate(statement.range.start)} to {displayDate(statement.range.end)}</h2>
          {statement.totals.length > 1 && <label className="field-label">Chart currency<select aria-label="Chart currency" value={activeTotal.currency}
            onChange={(event) => setSelectedCurrency(event.target.value)}>
            {statement.totals.map((row) => <option key={row.currency}>{row.currency}</option>)}
          </select></label>}</div>
        <p>{statement.transactionCount} recorded transactions · Asia/Kolkata</p>
        {statement.totals.length ? <div className="wallet-table"><table><thead><tr>
          <th>Currency</th><th>Income</th><th>Expenses</th><th>Net savings</th><th>Savings rate</th>
        </tr></thead><tbody>{statement.totals.map((row) => <tr key={row.currency}><td>{row.currency}</td>
          {[row.incomeMinor, row.expenseMinor, row.savingsMinor].map((item, i) => <td key={i}>{formatMoney(item, row.currency)}</td>)}
          <td>{rateFor(row) === null ? "—" : rateFor(row) + "%"}</td>
        </tr>)}</tbody></table></div> : <p>No transactions in this date range.</p>}
      </section>
      {activeTotal && <>
        <div className="wallet-columns dashboard-charts">
          <Panel title="Recorded income and expenses" description={activeTotal.currency}>
            <WalletTrend rows={chartRows} currency={activeTotal.currency}
              hasData={statement.transactions.some((item) => item.currency === activeTotal.currency)} discreet />
          </Panel>
          <Panel title="Category spending" description={activeTotal.currency}>
            <WalletDonut items={activeTotal.categories} currency={activeTotal.currency} />
          </Panel>
        </div>
        <Panel title="Payment application breakdown" description={"Recorded expenses · " + activeTotal.currency}>
          {activeTotal.apps.length ? <Breakdown title="Expenses by source" rows={activeTotal.apps} currency={activeTotal.currency} /> :
            <Empty title="No expenses in this period" />}
        </Panel>
      </>}
      <div className="wallet-columns">
        <section className="wallet-panel"><h2>Financial insights</h2><ul className="insight-list">{statement.insights.map(line)}</ul></section>
        <section className="wallet-panel"><h2>Budget performance</h2><p>Recorded spending in the selected period against full monthly category limits.</p>
          {statement.performance.length ? <div className="wallet-table"><table><thead><tr>
            <th>Month</th><th>Category</th><th>Spent</th><th>Limit</th>
          </tr></thead><tbody>{statement.performance.map((row, i) => <tr key={i}><td>{row.month}</td><td>{row.category}</td>
            <td>{formatMoney(row.actualMinor, row.currency)}</td><td>{formatMoney(row.limitMinor, row.currency)}</td>
          </tr>)}</tbody></table></div> : <p>No budgets in this period.</p>}
        </section>
      </div>
      <section className="wallet-panel"><h2>Upcoming bills & payment history</h2><p>Scheduled and paid bills in the statement period.</p>
        {statement.bills.length ? <div className="wallet-table"><table><thead><tr><th>Date</th><th>Bill</th>
          <th>Status</th><th>Expected</th><th>Paid</th><th>Remaining</th>
        </tr></thead><tbody>{statement.bills.map((row, i) => <tr key={i}><td>{row.date}</td><td>{row.name}</td>
          <td><Status tone={row.status === "paid" ? "positive" : row.status === "overdue" ? "negative" : "neutral"}>{prettyName(row.status)}</Status></td><td>{formatMoney(row.expectedMinor, row.currency)}</td>
          <td>{formatMoney(row.paidMinor, row.currency)}</td><td>{formatMoney(row.remainingMinor, row.currency)}</td>
        </tr>)}</tbody></table></div> : <p>No bills due in this period.</p>}
      </section>
      <section className="wallet-panel"><h2>Transaction history</h2>
        {statement.transactions.length > 0 && <div className="wallet-table"><table><thead><tr><th>Date</th><th>Type</th>
          <th>Category</th><th>Details</th><th>Payment</th><th>Amount</th></tr></thead>
          <tbody>{transactionRows(statement.transactions.slice(0, count))}</tbody>
          <tbody className="wallet-print-only">{transactionRows(statement.transactions.slice(count))}</tbody></table></div>}
        {statement.transactions.length > count && <button className="no-print" onClick={() => setCount((n) => n + 40)}>Show more transactions</button>}
        {!statement.transactions.length && <p>No transactions to display.</p>}
      </section>
    </>}
    <details className="wallet-panel no-print" onToggle={(event) => setTrendOpen(event.currentTarget.open)}>
      <summary>Income vs expense trend</summary>
      {trendOpen && <Suspense fallback={<p role="status">Loading chart…</p>}><StatementTrend /></Suspense>}
    </details>
    <section className="wallet-panel no-print"><h2>Automatic monthly statements</h2>
      {archive.preferences && <div className="wallet-actions">
        <label><input type="checkbox" checked={archive.preferences.enabled} disabled={busy}
          onChange={(e) => preferences({ enabled: e.target.checked })} /> Generate after month end</label>
        <label><input type="checkbox" checked={archive.preferences.notify} disabled={busy || !archive.preferences.enabled}
          onChange={(e) => preferences({ notify: e.target.checked })} /> Send an in-app notification</label>
      </div>}
      {archive.statements.length ? <ul className="wallet-list">{archive.statements.map((row) => <li key={row.month}>
        <span><strong>{row.month}</strong> · {row.summary.transactionCount} transactions</span>
        <div className="wallet-actions">
          <button disabled={busy} onClick={() => exportFile("pdf", "download", row.month)}>PDF</button>
          <button disabled={busy} onClick={() => exportFile("csv", "download", row.month)}>CSV</button>
        </div>
      </li>)}</ul> : <p>Completed monthly statements will appear here.</p>}
    </section>
  </div>;
}
