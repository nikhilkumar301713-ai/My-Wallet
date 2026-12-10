import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useSelector } from "react-redux";
import useWalletRefresh from "../customHooks/useWalletRefresh.js";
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

function BillEditor({ form, busy, close, save }) {
  const [input, setInput] = useState(form);
  const set = (key, value) => setInput((current) => ({ ...current, [key]: value }));
  const step = 10 ** -moneyDigits(input.currency);
  return <form className="wallet-panel wallet-editor" onSubmit={(e) => {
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
    <h2>{input._id ? "Edit bill" : input.predictionKey ? "Confirm recurring payment" : "New bill"}</h2>
    <div className="wallet-fields">
      <label>Bill name<input required maxLength="100" value={input.name} onChange={(e) => set("name", e.target.value)} /></label>
      <label>Linked merchant<input maxLength="100" value={input.merchant} onChange={(e) => set("merchant", e.target.value)} /></label>
      <label>Category<select value={input.category} onChange={(e) => set("category", e.target.value)}>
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
    <div className="wallet-actions"><button className="wallet-primary" disabled={busy}>Save bill</button>
      <button type="button" onClick={close}>Cancel</button></div>
  </form>;
}

function OccurrenceRow({ row, save, busy }) {
  const [editing, setEditing] = useState(false);
  const [paid, setPaid] = useState(fromMinor(row.manualPaidMinor, row.currency));
  const step = 10 ** -moneyDigits(row.currency);
  return <li><div>
    <strong>{row.definition.name}</strong> <span className="wallet-tag">{row.status}</span>
    {row.overdue && row.status !== "overdue" && <span className="wallet-tag">overdue</span>}
    <small>{row.due} · {row.definition.category}</small>
    <p>{formatMoney(row.paidMinor, row.currency)} paid · {formatMoney(row.remainingMinor, row.currency)} outstanding</p>
    {editing && <form className="wallet-actions" onSubmit={async (e) => {
      e.preventDefault();
      if (await save(row._id, toMinor(paid, row.currency))) setEditing(false);
    }}><label>Manual payment total ({row.currency}) <input type="number" required min="0" step={step}
      max={fromMinor(Math.min(row.expectedMinor, row.remainingMinor + row.manualPaidMinor), row.currency)} value={paid} onChange={(e) => setPaid(e.target.value)} /></label>
      <button disabled={busy}>Save payment</button><button type="button" onClick={() => setEditing(false)}>Cancel</button></form>}
  </div>
  {!editing && <button onClick={() => { setPaid(fromMinor(row.manualPaidMinor, row.currency)); setEditing(true); }}>Record payment</button>}</li>;
}

export default function Bills() {
  const currency = useSelector((state) => state.user.currentUser?.currency) || "INR";
  const [month, setMonth] = useState(() => indiaDay().slice(0, 7));
  const [selected, setSelected] = useState("");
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

  return <div className="wallet-finance">
    <header className="wallet-finance-header"><div><h1>Bills & reminders</h1>
      <p>Track due dates, confirm recurring charges, and reserve money for upcoming bills.</p></div>
      <button className="wallet-primary" onClick={() => edit()}><Plus size={17} /> Add bill</button></header>
    {error && <p className="wallet-error" role="alert">{error}</p>}
    {form && <BillEditor key={form._id || form.predictionKey || "new"} form={form} busy={busy} close={() => setForm(null)}
      save={(item) => run(async () => {
        if (item._id) await axios.put("/bills/" + item._id, item);
        else await axios.post("/bills", item);
        setForm(null);
        setPredictions((current) => current?.filter((p) => p.key !== item.predictionKey) ?? null);
        const savedMonth = item.startDue.slice(0, 7);
        if (savedMonth === month) await load();
        else { setSelected(""); setMonth(savedMonth); }
      })} />}
    {loading && <p role="status">Loading bills…</p>}
    {data && !loading && <>
      <BillCalendar month={month} occurrences={data.occurrences} active={selected} select={setSelected}
        change={(value) => { setSelected(""); setMonth(value); }} />
      <div className="wallet-columns">
        <section className="wallet-panel"><h2>Bill payments {selected && "· " + selected}</h2>
          <ul className="wallet-list">{data.occurrences.filter((row) => !selected || row.due === selected).map((row) =>
            <OccurrenceRow key={row._id} row={row} busy={busy} save={(id, manualPaidMinor) => run(async () => {
              await axios.put("/bills/occurrences/" + id + "/paid", { manualPaidMinor }); await load();
            })} />)}</ul>
          {!data.occurrences.some((row) => !selected || row.due === selected) && <p>No bills scheduled for this selection.</p>}
        </section>
        <section className="wallet-panel"><h2>Upcoming expense forecast</h2>
          {data.expenseForecast.length ? data.expenseForecast.map((row) => <p key={row.currency}>
            <strong>{formatMoney(row.totalMinor, row.currency)}</strong> over the next 30 days, including{" "}
            {formatMoney(row.billsMinor, row.currency)} in outstanding bills.
            {row.variableMinor === null && " More history is needed to estimate other expenses."}</p>) :
            <p>No upcoming bills or spending history for a forecast.</p>}
          <h3>Budget reserve this month</h3>
          {data.recommendations.length ? data.recommendations.map((row) => <p key={row.currency}>
            Reserve {formatMoney(row.reserveMinor, row.currency)} for outstanding bills.
            {row.utilityShortfallMinor > 0 && " Utilities exceed the configured category limit by " +
              formatMoney(row.utilityShortfallMinor, row.currency) + "."}
          </p>) : <p>No bill amounts to reserve.</p>}
          <h3>Expected subscriptions</h3>
          {Object.entries(data.subscriptions).map(([period, rows]) => <p key={period}><strong>{period === "annual" ? "This calendar year" : "This month"}</strong>
            {" · "}{rows.length ? rows.map((row) => formatMoney(row.expectedMinor, row.currency)).join(" · ") : "No scheduled charges"}</p>)}
        </section>
      </div>
      <section className="wallet-panel"><h2>Manage bills</h2>
        {data.bills.length ? <ul className="wallet-list">{data.bills.map((row) => <li key={row._id}>
          <span><strong>{row.name}</strong><small>{row.recurrence} · {row.category} · {formatMoney(row.expectedMinor, row.currency)}</small></span>
          <button onClick={() => edit(row)}>Edit bill</button></li>)}</ul> : <p>No bill definitions saved.</p>}
      </section>
    </>}
    <section className="wallet-panel"><h2>Detected recurring payments</h2>
      <p>Predictions use payment timing and amount patterns from your transaction history.</p>
      <button disabled={busy} onClick={() => run(async () => { const { data: result } = await axios.get("/bills/predictions");
        setPredictions(result.predictions); })}>Scan transaction history</button>
      {predictions && (predictions.length ? <ul className="wallet-list">{predictions.map((item) => <li key={item.key}>
        <span><strong>{item.name}</strong><small>{item.startDue} · {item.recurrence} · {item.confidence}% confidence
          · {formatMoney(item.expectedMinor, item.currency)} · {item.observations} observations</small></span>
        <button onClick={() => edit({ ...item, predictionKey: item.key,
          category: /netflix|spotify|hotstar/i.test(item.name) ? "Subscription" : "Other" })}>Review reminder</button>
      </li>)}</ul> : <p>No sufficiently regular payment patterns found.</p>)}
    </section>
  </div>;
}
