import { useCallback, useEffect, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, CircleCheck, Clock3, Plus, WalletCards } from "lucide-react";
import { useSelector } from "react-redux";
import useWalletRefresh from "../customHooks/useWalletRefresh.js";
import { Empty, Metric, PageHeading, Panel, Segments, Status } from "../components/Design.jsx";
import Modal from "../components/Modal.jsx";
import { displayDate, prettyName } from "../utils/presentation.js";
import axios from "../utils/axiosInstance.js";
import { errorMessage, formatMoney, fromMinor, indiaDay, moneyDigits, toMinor } from "../utils/finance.js";

const categories = ["Electricity", "Water", "Rent", "Internet", "Mobile recharge", "Credit card", "EMI",
  "Insurance", "Subscription", "Other"];
const periods = ["once", "weekly", "monthly", "quarterly", "annual", "custom"];
const currencies = Intl.supportedValuesOf("currency");
const monthShift = (month, n, day = 1) => new Date(Date.UTC(Number(month.slice(0, 4)),
  Number(month.slice(5, 7)) - 1 + n, day)).toISOString().slice(0, 10);

function BillCalendar({ month, occurrences, change, select, active }) {
  const first = month + "-01";
  const before = (new Date(first).getUTCDay() + 6) % 7;
  const days = Number(monthShift(month, 1, 0).slice(-2));
  return <section className="wallet-panel">
    <div className="wallet-finance-header"><div><h2>Due dates</h2><p>{new Date(first).toLocaleDateString("en-IN",
      { month: "long", year: "numeric", timeZone: "UTC" })}</p></div>
      <div className="wallet-actions">
        <button aria-label="Previous month" onClick={() => change(monthShift(month, -1).slice(0, 7))}><ChevronLeft size={18} /></button>
        <button aria-label="Next month" onClick={() => change(monthShift(month, 1).slice(0, 7))}><ChevronRight size={18} /></button>
        {active && <button onClick={() => select("")}>Show all dates</button>}
      </div>
    </div>
    <div className="wallet-calendar">
      {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name) => <span key={name}>{name}</span>)}
      {Array.from({ length: before }, (_, i) => <i key={"blank" + i} />)}
      {Array.from({ length: days }, (_, i) => {
        const day = month + "-" + String(i + 1).padStart(2, "0");
        const items = occurrences.filter((item) => item.due === day);
        return <button key={day} aria-label={day + ", " + items.length + " bills"} aria-pressed={day === active}
          onClick={() => select(day === active ? "" : day)} className={items.length ? "wallet-has-due" : ""}>
          <span>{i + 1}</span>{items.length > 0 && <small>{items.length} due</small>}
        </button>;
      })}
    </div>
  </section>;
}

function BillEditor({ form, busy, close, save, error }) {
  const [input, setInput] = useState(form);
  const set = (key, value) => setInput((current) => ({ ...current, [key]: value }));
  const step = 10 ** -moneyDigits(input.currency);
  return <form className="wallet-editor entry-form" onSubmit={(e) => {
    e.preventDefault();
    const { amount, offsets, ...data } = input;
    const reminderOffsets = offsets.trim() ? offsets.split(",").map((s) => s.trim() === "" ? NaN : Number(s.trim())) : [];
    if (reminderOffsets.some((offset) => !Number.isInteger(offset) || offset < -60 || offset > 60)) {
      e.currentTarget.querySelector("[name=offsets]").setCustomValidity("Use comma-separated whole days from -60 to 60.");
      e.currentTarget.reportValidity();
      return;
    }
    save({ ...data, expectedMinor: toMinor(amount, data.currency), customDays: Number(data.customDays), reminderOffsets });
  }}>
    {input.predictionKey && <p>Review the predicted details before creating a reminder.</p>}
    <div className="wallet-fields">
      <label>Bill name<input required maxLength="100" value={input.name} onChange={(e) => set("name", e.target.value)} /></label>
      <label>Linked merchant<input maxLength="100" value={input.merchant} onChange={(e) => set("merchant", e.target.value)} /></label>
      <label>Category<select aria-label="Category" value={input.category} onChange={(e) => set("category", e.target.value)}>
        {categories.map((name) => <option key={name}>{name}</option>)}</select></label>
      <label>Currency<select value={input.currency} onChange={(e) => set("currency", e.target.value)}>
        {currencies.map((code) => <option key={code}>{code}</option>)}</select></label>
      <label>Expected amount<input type="number" required min={step} step={step} value={input.amount}
        onChange={(e) => set("amount", e.target.value)} /></label>
      <label>First due date<input type="date" required value={input.startDue} onChange={(e) => set("startDue", e.target.value)} /></label>
      <label>Recurrence<select value={input.recurrence} onChange={(e) => set("recurrence", e.target.value)}>
        {periods.map((period) => <option key={period}>{period}</option>)}</select></label>
      {input.recurrence === "custom" && <label>Repeat every (days)<input type="number" min="1" max="3650" required
        value={input.customDays} onChange={(e) => set("customDays", e.target.value)} /></label>}
      <label>Reminder offsets (days)<input name="offsets" placeholder="-3, 0, 2" value={input.offsets}
        onChange={(e) => { e.target.setCustomValidity(""); set("offsets", e.target.value); }} /></label>
    </div>
    <p>Use negative days before the due date, zero on the due date, and positive days afterward.</p>
    {error && <p className="wallet-error" role="alert">{error}</p>}
    <div className="wallet-actions"><button className="wallet-primary" disabled={busy}>Save bill</button>
      <button type="button" onClick={close}>Cancel</button></div>
  </form>;
}

function OccurrenceRow({ row, save, busy }) {
  const [editing, setEditing] = useState(false);
  const [paid, setPaid] = useState(fromMinor(row.manualPaidMinor, row.currency));
  const step = 10 ** -moneyDigits(row.currency);
  return <li><div>
    <strong>{row.definition.name}</strong>{" "}
    <Status tone={row.status === "paid" ? "positive" : row.overdue ? "negative" :
      row.due === indiaDay() || row.status === "partially paid" ? "warning" : "neutral"}>
      {row.status === "unpaid" && row.due === indiaDay() ? "Due today" :
        row.status === "unpaid" && row.due > indiaDay() ? "Upcoming" : prettyName(row.status)}
    </Status>
    {row.overdue && row.status === "partially paid" && <Status tone="negative">Overdue</Status>}
    <small>{displayDate(row.due)} · {row.definition.category}{row.definition.archivedAt ? " · Schedule removed" : ""}</small>
    <p>{formatMoney(row.paidMinor, row.currency)} paid · {formatMoney(row.remainingMinor, row.currency)} outstanding</p>
    {row.scheduledMinor > 0 && <p>{formatMoney(row.scheduledMinor, row.currency)} in linked scheduled payments</p>}
    {row.paidMinor > 0 && <small>{[
      row.manualPaidMinor > 0 && formatMoney(row.manualPaidMinor, row.currency) + " recorded manually",
      row.paidMinor > row.manualPaidMinor && formatMoney(row.paidMinor - row.manualPaidMinor, row.currency) + " from linked transactions",
    ].filter(Boolean).join(" · ")}</small>}
    {editing && <form className="wallet-actions" onSubmit={async (e) => {
      e.preventDefault();
      if (await save(row._id, toMinor(paid, row.currency))) setEditing(false);
    }}><label>Manual payment total ({row.currency}) <input type="number" required min="0" step={step}
      max={fromMinor(Math.min(row.expectedMinor, row.remainingMinor + row.manualPaidMinor), row.currency)} value={paid} onChange={(e) => setPaid(e.target.value)} /></label>
      <button disabled={busy}>Save payment</button><button type="button" onClick={() => setEditing(false)}>Cancel</button></form>}
  </div>
  {!editing && !row.definition.archivedAt && <button onClick={() => { setPaid(fromMinor(row.manualPaidMinor, row.currency)); setEditing(true); }}>Record payment</button>}</li>;
}

export default function Bills() {
  const currency = useSelector((state) => state.user.currentUser?.currency) || "INR";
  const [month, setMonth] = useState(() => indiaDay().slice(0, 7));
  const [selected, setSelected] = useState("");
  const [view, setView] = useState("calendar");
  const [deleteBill, setDeleteBill] = useState(null);
  const [data, setData] = useState(null);
  const [predictions, setPredictions] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const load = useCallback(async (signal) => {
    const { data: response } = await axios.get("/bills", { params: { from: month + "-01", through: monthShift(month, 1, 0) }, signal });
    if (!signal?.aborted) setData(response);
  }, [month]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    load(controller.signal).catch((err) => { if (!controller.signal.aborted) setError(errorMessage(err)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [load]);

  useWalletRefresh(() => { if (!loading && !busy) load().catch((err) => setError(errorMessage(err))); });

  function edit(row = {}) {
    setError("");
    setForm({ name: "", merchant: "", category: "Other", currency, amount: "", startDue: indiaDay(), recurrence: "monthly",
      customDays: 30, ...row, ...(row.expectedMinor ? { amount: fromMinor(row.expectedMinor, row.currency) } : {}),
      offsets: (row.reminderOffsets || [-3, 0, 2]).join(", ") });
  }

  async function run(action) {
    setBusy(true); setError("");
    try { await action(); return true; }
    catch (err) { setError(errorMessage(err)); return false; }
    finally { setBusy(false); }
  }


  const today = indiaDay();
  const rows = data?.occurrences || [];
  const active = rows.filter((row) => !row.definition.archivedAt);
  const upcoming = active.filter((row) => row.due >= today && row.remainingMinor > 0);
  const overdue = active.filter((row) => row.overdue);
  const selection = (view === "history" ? rows.filter((row) => row.paidMinor > 0) :
    view === "list" ? active : selected ? rows.filter((row) => row.due === selected) : rows)
    .slice().sort((a, b) => {
      if (view !== "list") return a.due.localeCompare(b.due);
      const rank = (item) => item.overdue ? 0 : item.due === today && item.remainingMinor ? 1 : item.remainingMinor ? 2 : 3;
      return rank(a) - rank(b) || a.due.localeCompare(b.due);
    });
  const sumAmounts = (records, key) => {
    const amounts = new Map();
    for (const row of records) amounts.set(row.currency, (amounts.get(row.currency) || 0) + row[key]);
    return amounts.size ? [...amounts].map(([code, amount]) => formatMoney(amount, code)).join(" · ") : formatMoney(0, currency);
  };
  const cycle = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(month + "-01"));
  const label = month === today.slice(0, 7) ? "this month" : "in " + cycle;
  const changeMonth = (value) => { setSelected(""); setMonth(value); };
  const statusesTitle = view === "history" ? "Payment history" : view === "list" ? "Bills due" : selected ?
    "Bills on " + displayDate(selected) : "Bills in " + cycle;
  const monthlyText = data && Object.entries(data.subscriptions).map(([period, summaries]) =>
    <p key={period}><strong>{period === "annual" ? "This calendar year" : "This month"}</strong> · {summaries.length ?
      summaries.map((row) => formatMoney(row.expectedMinor, row.currency)).join(" · ") : "No scheduled charges"}</p>);
  return <div className="wallet-finance">
    <PageHeading title="Bills & reminders" description="See what’s due, track payments and plan for recurring expenses."
      actions={<button className="wallet-primary" onClick={() => edit()}><Plus size={17} /> Add bill</button>} />
    {error && <p className="wallet-error" role="alert">{error}</p>}
    <div className="metrics-grid">
      <Metric label="Upcoming bills" value={loading ? "—" : upcoming.length} icon={CalendarDays} detail={"Within " + cycle} />
      <Metric label={"Amount due " + label} value={loading ? "—" : sumAmounts(active, "remainingMinor")} icon={WalletCards} detail="Outstanding amounts" />
      <Metric label="Already paid" value={loading ? "—" : sumAmounts(rows, "paidMinor")} icon={CircleCheck} tone="positive" detail={cycle} />
      <Metric label="Overdue amount" value={loading ? "—" : sumAmounts(overdue, "remainingMinor")} icon={Clock3}
        tone={overdue.length ? "negative" : "neutral"} detail={"Overdue in " + cycle} />
    </div>
    <div className="wallet-finance-header">
      <Segments label="Bill dashboard views" value={view} onChange={(key) => { setSelected(""); setView(key); }}
        items={[{ id: "calendar", label: "Calendar" }, { id: "list", label: "List" }, { id: "recurring", label: "Recurring" },
          { id: "subscriptions", label: "Subscriptions" }, { id: "history", label: "Payment history" }]} />
      {view !== "calendar" && <label className="field-label">Calendar month<input
        type="month" value={month} onChange={(event) => { if (event.target.value) changeMonth(event.target.value); }} /></label>}
    </div>
    {loading && <p role="status">Loading bills…</p>}
    {data && !loading && (
      view === "recurring" || view === "subscriptions" ? <>
        {view === "subscriptions" && <Panel title="Expected subscriptions">{monthlyText}</Panel>}
        <Panel title={view === "subscriptions" ? "Subscription schedules" : "Manage bills"}
          description="Edit the amount, schedule, and reminder offsets for each bill.">
          {data.bills.filter((bill) => view === "subscriptions" ? bill.category === "Subscription" : bill.category !== "Subscription").length ?
            <ul className="wallet-list">{data.bills.filter((bill) => view === "subscriptions" ? bill.category === "Subscription" :
              bill.category !== "Subscription").map((bill) => <li key={bill._id}>
              <span><strong>{bill.name}</strong><small>{prettyName(bill.recurrence)} · {bill.category} · {formatMoney(bill.expectedMinor, bill.currency)}</small>
                <small>{bill.reminderOffsets.length ? "Reminder offsets: " + bill.reminderOffsets.join(", ") + " days" : "Reminders off"}</small></span>
              <div className="wallet-actions"><button onClick={() => edit(bill)}>Edit bill</button>
                <button onClick={() => setDeleteBill(bill)}>Delete bill</button></div>
            </li>)}</ul> : <Empty title={view === "subscriptions" ? "No subscriptions saved" : "No bill schedules saved"} />}
        </Panel>
      </> : <>
        {view === "calendar" && <BillCalendar month={month} occurrences={rows} active={selected} select={setSelected} change={changeMonth} />}
        <div className="wallet-columns">
          <Panel title={statusesTitle}>
            {selection.length ? <ul className="wallet-list">{selection.map((row) =>
              <OccurrenceRow key={row._id} row={row} busy={busy} save={(id, manualPaidMinor) => run(async () => {
                await axios.put("/bills/occurrences/" + id + "/paid", { manualPaidMinor });
                await load();
              })} />)}</ul> : <Empty title={view === "history" ? "No bill payments in this month" : "No bills scheduled for this selection"} />}
          </Panel>
          <Panel title="Upcoming expense forecast">
            {data.expenseForecast.length ? data.expenseForecast.map((row) => <p key={row.currency}>
              <strong>{formatMoney(row.totalMinor, row.currency)}</strong> over the next 30 days, including{" "}
              {formatMoney(row.billsMinor, row.currency)} in outstanding bills.
              {row.variableMinor === null && " More history is needed to estimate other expenses."}</p>) :
              <p>No upcoming bills or spending history for a forecast.</p>}
            <h3>Budget reserve this month</h3>
            {data.recommendations.some((row) => row.reserveMinor > 0) ? data.recommendations.filter((row) => row.reserveMinor > 0).map((row) => <p key={row.currency}>
              Reserve {formatMoney(row.reserveMinor, row.currency)} for outstanding bills.
              {row.utilityShortfallMinor > 0 && " Utilities exceed the category limit by " +
                formatMoney(row.utilityShortfallMinor, row.currency) + "."}</p>) : <p>No bill amounts to reserve.</p>}
            <h3>Expected subscriptions</h3>{monthlyText}
          </Panel>
        </div>
      </>
    )}
    <Panel title="Detected recurring payments" description="Review predictions based on payment timing and amounts in your transaction history.">
      <button disabled={busy} onClick={() => run(async () => { const { data: result } = await axios.get("/bills/predictions");
        setPredictions(result.predictions); })}>Scan transaction history</button>
      {predictions && (predictions.length ? <ul className="wallet-list">{predictions.map((item) => <li key={item.key}>
        <span><strong>{item.name}</strong><small>{displayDate(item.startDue)} · {item.recurrence} · {item.confidence}% confidence
          · {formatMoney(item.expectedMinor, item.currency)} · {item.observations} observations</small></span>
        <button onClick={() => edit({ ...item, predictionKey: item.key,
          category: /netflix|spotify|hotstar/i.test(item.name) ? "Subscription" : "Other" })}>Review reminder</button>
      </li>)}</ul> : <p>No sufficiently regular payment patterns found.</p>)}
    </Panel>
    {form && <Modal title={form._id ? "Edit bill" : form.predictionKey ? "Confirm recurring payment" : "New bill"} onClose={() => setForm(null)}>
      <div className="wallet-finance"><BillEditor key={form._id || form.predictionKey || "new"} form={form} busy={busy} error={error} close={() => setForm(null)}
        save={(item) => run(async () => {
          if (item._id) await axios.put("/bills/" + item._id, item);
          else await axios.post("/bills", item);
          setForm(null);
          setPredictions((current) => current?.filter((prediction) => prediction.key !== item.predictionKey) ?? null);
          const savedMonth = item.startDue.slice(0, 7);
          if (savedMonth === month || item._id) await load();
          else changeMonth(savedMonth);
        })} /></div>
    </Modal>}
    {deleteBill && <Modal title="Delete bill schedule" onClose={() => setDeleteBill(null)}>
      <div className="wallet-finance"><p>Remove <strong>{deleteBill.name}</strong> from upcoming bills and reminders? Prior payments remain in history.</p>
        <div className="wallet-actions form-footer">
          <button onClick={() => setDeleteBill(null)}>Cancel</button>
          <button className="wallet-danger" disabled={busy} onClick={() => run(async () => {
            await axios.delete("/bills/" + deleteBill._id);
            setDeleteBill(null);
            await load();
          })}>Delete schedule</button>
        </div>
      </div>
    </Modal>}
  </div>;
}
