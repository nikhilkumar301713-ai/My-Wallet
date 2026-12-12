import { useState } from "react";
import { useSelector } from "react-redux";
import { useOutletContext } from "react-router-dom";
import toast from "react-hot-toast";
import { CalendarDays, CircleDollarSign, Plus, WalletCards } from "lucide-react";
import { useCategories } from "../customHooks/useCategories.js";
import useWalletData from "../customHooks/useWalletData.js";
import api from "../utils/axiosInstance.js";
import BudgetCard from "../components/BudgetCard.jsx";
import { Empty, Metric, PageHeading, Panel } from "../components/Design.jsx";
import Modal from "../components/Modal.jsx";
import { errorMessage, formatMoney, indiaDay, moneyDigits, toMinor } from "../utils/finance.js";

export default function Budgets() {
  const preferred = useSelector((state) => state.user.currentUser?.currency) || "INR";
  const { revision, invalidate } = useOutletContext();
  const [period, setPeriod] = useState(() => indiaDay().slice(0, 7));
  const [form, setForm] = useState(null);
  const [removal, setRemoval] = useState(null);
  const [busy, setBusy] = useState(false);
  const { categories } = useCategories("expense");
  const month = Number(period.slice(5));
  const year = Number(period.slice(0, 4));
  const result = useWalletData("/budgets?month=" + month + "&year=" + year, revision, 60_000);
  const rows = result.data?.budgets || [];
  const commitments = result.data?.upcomingBillReserves || [];
  const current = period === indiaDay().slice(0, 7);
  const intelligence = useWalletData(current ? "/spending-intelligence" : null, revision, 60_000);
  const outlooks = new Map((intelligence.data?.risks || []).map((risk) => [risk.budget, risk]));
  const title = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(period + "-01"));
  const currency = form?.currency || preferred;
  const totals = (property) => {
    const values = new Map();
    for (const row of rows) values.set(row.currency, (values.get(row.currency) || 0) + toMinor(row[property], row.currency));
    return values.size ? [...values].map(([unit, amount]) => formatMoney(amount, unit)).join(" · ") : formatMoney(0, preferred);
  };
  async function commit(action) {
    setBusy(true);
    try { await action(); invalidate(); }
    catch (error) { toast.error(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <div className="wallet-finance">
    <PageHeading title="Budgets" description="Set category limits and see what is left for this month."
      actions={<button className="wallet-primary" onClick={() => setForm({ category: "", limitAmount: "", currency: preferred })}>
        <Plus size={16} /> Set budget</button>} />
    <div className="wallet-fields"><label>Budget month<input type="month" value={period}
      onChange={(event) => { if (event.target.value) setPeriod(event.target.value); }} /></label></div>
    {result.error && <p className="wallet-error" role="alert">{result.error}</p>}
    <div className="metrics-grid">
      <Metric label="Allocated" value={result.loading ? "—" : totals("limitAmount")} icon={WalletCards} detail={title} />
      <Metric label="Spent" value={result.loading ? "—" : totals("spent")} tone="negative" icon={CircleDollarSign} detail="Recorded expenses" />
      <Metric label="Remaining" value={result.loading ? "—" : totals("remaining")} detail="Allocated less recorded spending" />
      <Metric label={current ? "Bill commitments" : "Bills in selected month"} value={result.loading ? "—" : commitments.length ?
        commitments.map((entry) => formatMoney(entry.remainingMinor, entry.currency)).join(" · ") : formatMoney(0, preferred)}
        icon={CalendarDays} detail="Outstanding scheduled amounts" />
    </div>
    {current && intelligence.error && <p role="status">{intelligence.error}</p>}
    {result.loading ? <p role="status">Loading budgets…</p> : rows.length ?
      <div className="planning-grid">{rows.map((budget) => <BudgetCard key={budget._id} budget={budget} risk={current && !intelligence.error ? outlooks.get(budget._id) : null}
        edit={() => setForm({ category: budget.category?._id || "", limitAmount: budget.limitAmount, currency: budget.currency, id: budget._id })}
        remove={() => setRemoval(budget)} />)}</div> :
      <Panel><Empty title="No category budgets set">Choose a category and its monthly spending limit.</Empty></Panel>}
    {form && <Modal title={form.id ? "Edit category budget" : "Set monthly budget"} onClose={() => setForm(null)}>
      <form className="wallet-finance entry-form" onSubmit={(event) => {
        event.preventDefault();
        commit(async () => {
          await api.post("/budgets", { category: form.category, limitAmount: form.limitAmount, month, year });
          setForm(null);
          toast.success("Budget saved");
        });
      }}>
        <label className="field-label">Category<select value={form.category} disabled={Boolean(form.id)} required
          onChange={(event) => setForm({ ...form, category: event.target.value })}>
          <option value="">Select category</option>{categories.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}
        </select></label>
        <label className="field-label">Monthly limit ({currency})<input type="number" min={10 ** -moneyDigits(currency)}
          step={10 ** -moneyDigits(currency)} value={form.limitAmount} required onChange={(event) => setForm({ ...form, limitAmount: event.target.value })} /></label>
        <div className="wallet-actions form-footer"><button type="button" onClick={() => setForm(null)}>Cancel</button>
          <button className="wallet-primary" disabled={busy}>Save budget</button></div>
      </form>
    </Modal>}
    {removal && <Modal title="Delete category budget" onClose={() => setRemoval(null)}>
      <div className="wallet-finance"><p>Remove the budget for <strong>{removal.category?.name || "this category"}</strong> in {title}? Recorded transactions remain in your wallet.</p>
        <div className="wallet-actions form-footer"><button onClick={() => setRemoval(null)}>Cancel</button>
          <button className="wallet-danger" disabled={busy} onClick={() => commit(async () => {
            await api.delete("/budgets/" + removal._id);
            setRemoval(null);
            toast.success("Budget deleted");
          })}>Delete budget</button></div></div>
    </Modal>}
  </div>;
}
