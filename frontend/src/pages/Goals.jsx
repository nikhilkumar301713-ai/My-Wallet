import { useState } from "react";
import { useSelector } from "react-redux";
import { useOutletContext } from "react-router-dom";
import { CircleCheck, Plus, Target } from "lucide-react";
import toast from "react-hot-toast";
import api from "../utils/axiosInstance.js";
import useWalletData from "../customHooks/useWalletData.js";
import { Empty, Metric, PageHeading, Panel } from "../components/Design.jsx";
import GoalCard from "../components/GoalCard.jsx";
import Modal from "../components/Modal.jsx";
import { errorMessage, formatMoney, moneyDigits, toMinor } from "../utils/finance.js";

export default function Goals() {
  const preferred = useSelector((state) => state.user.currentUser?.currency) || "INR";
  const { revision, invalidate } = useOutletContext();
  const [form, setForm] = useState(null);
  const [contribution, setContribution] = useState(null);
  const [busy, setBusy] = useState(false);
  const { data, error, loading } = useWalletData("/goals", revision, 60_000);
  const goals = data?.goals || [];
  const code = contribution?.goal.currency || preferred;
  const saved = new Map();
  for (const goal of goals) {
    const unit = goal.currency || preferred;
    saved.set(unit, (saved.get(unit) || 0) + toMinor(goal.savedAmount, unit));
  }
  async function persist(action, message) {
    setBusy(true);
    try { await action(); invalidate(); toast.success(message); }
    catch (failure) { toast.error(errorMessage(failure)); }
    finally { setBusy(false); }
  }
  return <div className="wallet-finance">
    <PageHeading title="Savings goals" description="Track progress toward the things you’re saving for."
      actions={<button className="wallet-primary" onClick={() => setForm({ title: "", targetAmount: "", targetDate: "" })}>
        <Plus size={16} /> New goal</button>} />
    <div className="metrics-grid metrics-three">
      <Metric label="Total saved" value={loading ? "—" : [...saved].map(([unit, amount]) => formatMoney(amount, unit)).join(" · ") || formatMoney(0, preferred)} tone="positive" />
      <Metric label="Active goals" value={loading ? "—" : goals.filter((goal) => goal.status !== "completed").length} icon={Target} />
      <Metric label="Completed goals" value={loading ? "—" : goals.filter((goal) => goal.status === "completed").length} icon={CircleCheck} />
    </div>
    {error && <p className="wallet-error" role="alert">{error}</p>}
    {loading ? <p role="status">Loading goals…</p> : goals.length ? <div className="planning-grid">
      {goals.map((goal) => <GoalCard key={goal._id} goal={goal} currency={preferred}
        onContribute={(item) => setContribution({ goal: item, amount: "" })} />)}
    </div> : <Panel><Empty title="No savings goals yet">Add a goal to track contributions and see how much is left.</Empty></Panel>}
    {form && <Modal title="Create savings goal" onClose={() => setForm(null)}>
      <form className="wallet-finance entry-form" onSubmit={(event) => {
        event.preventDefault();
        persist(async () => { await api.post("/goals", { ...form, targetDate: form.targetDate || undefined }); setForm(null); }, "Goal created");
      }}>
        <label className="field-label">Goal name<input maxLength={120} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} required /></label>
        <label className="field-label">Target amount ({preferred})<input type="number" min={10 ** -moneyDigits(preferred)}
          step={10 ** -moneyDigits(preferred)} value={form.targetAmount} onChange={(event) => setForm({ ...form, targetAmount: event.target.value })} required /></label>
        <label className="field-label">Target date (optional)<input type="date" value={form.targetDate}
          onChange={(event) => setForm({ ...form, targetDate: event.target.value })} /></label>
        <div className="wallet-actions form-footer"><button type="button" onClick={() => setForm(null)}>Cancel</button>
          <button className="wallet-primary" disabled={busy}>Create goal</button></div>
      </form>
    </Modal>}
    {contribution && <Modal title="Record savings contribution" onClose={() => setContribution(null)}>
      <form className="wallet-finance entry-form" onSubmit={(event) => {
        event.preventDefault();
        persist(async () => {
          await api.put("/goals/" + contribution.goal._id + "/contribute", { amount: contribution.amount });
          setContribution(null);
        }, "Contribution recorded");
      }}>
        <p>{contribution.goal.title}</p><label className="field-label">Contribution amount ({code})<input type="number"
          min={10 ** -moneyDigits(code)} step={10 ** -moneyDigits(code)} value={contribution.amount} required
          onChange={(event) => setContribution({ ...contribution, amount: event.target.value })} /></label>
        <div className="wallet-actions form-footer"><button type="button" onClick={() => setContribution(null)}>Cancel</button>
          <button className="wallet-primary" disabled={busy}>Save contribution</button></div>
      </form>
    </Modal>}
  </div>;
}
