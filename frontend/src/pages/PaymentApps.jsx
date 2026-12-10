import { useCallback, useEffect, useState } from "react";
import { Smartphone } from "lucide-react";
import axios from "../utils/axiosInstance.js";
import { errorMessage, formatMoney, toMinor } from "../utils/finance.js";

const apps = {
  "com.google.android.apps.nbu.paisa.user": "Google Pay",
  "com.phonepe.app": "PhonePe",
  "net.one97.paytm": "Paytm",
  "in.org.npci.upiapp": "BHIM",
};

function ReviewPayment({ tx, refresh, notice }) {
  const [category, setCategory] = useState(tx.category?._id || "");
  const [categories, setCategories] = useState([]);
  const [matches, setMatches] = useState(null);
  const [pending, setPending] = useState(false);
  async function run(handler) {
    setPending(true);
    try { await handler(); } catch (error) { notice(errorMessage(error)); }
    finally { setPending(false); }
  }
  return <div className="wallet-review">
    <p>Suggested category <strong>{tx.category?.name || "Other"}</strong> · {Math.round((tx.categoryConfidence || 0) * 100)}% confidence</p>
    <div className="wallet-actions">
      {tx.categoryReview === "pending" && <>
        <button disabled={pending} onClick={() => run(async () => {
          await axios.put("/payments/review/" + tx._id, { action: "confirmed", category }); refresh();
        })}>Confirm</button>
        <button disabled={pending} onClick={() => run(async () => {
          await axios.put("/payments/review/" + tx._id, { action: "ignored" }); refresh();
        })}>Ignore</button>
      </>}
      <button disabled={pending} onClick={() => run(async () => {
        const { data } = await axios.get("/user/categories");
        setCategories(data.categories.filter((item) => item.type === "expense"));
      })}>Change category</button>
      {tx.source !== "simulation" && <button disabled={pending} onClick={() => run(async () => {
        const { data } = await axios.get("/bills/matches/" + tx._id); setMatches(data);
      })}>Check bill matches</button>}
    </div>
    {categories.length > 0 && <form className="wallet-actions" onSubmit={(e) => {
      e.preventDefault();
      run(async () => { await axios.put("/payments/review/" + tx._id, { action: "confirmed", category }); setCategories([]); refresh(); });
    }}><select aria-label="Expense category" value={category} onChange={(e) => setCategory(e.target.value)}>
      {categories.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}
    </select><button disabled={pending}>Save category</button></form>}
    {matches && (matches.linked ? <p>Linked to a bill occurrence.</p> : matches.candidates.length ? <ul className="wallet-list">
      {matches.candidates.map((row) => <li key={row._id}><span>{row.definition.name} · {row.due}</span>
        <button disabled={pending} onClick={() => run(async () => {
          await axios.put("/bills/matches/" + tx._id, { occurrence: row._id }); setMatches({ linked: row._id }); refresh();
        })}>Confirm match</button></li>)}
    </ul> : <p>No outstanding bill matches.</p>)}
  </div>;
}

export default function PaymentApps() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ packageName: Object.keys(apps)[0], merchant: "Zomato", amount: "350.00", status: "successful", reference: "" });

  const refresh = useCallback(async (before) => {
    try {
      const { data: result } = await axios.get("/payments", { params: { before } });
      setData((current) => before ? { ...result, history: [...current.history, ...result.history] } : result);
    } catch (err) { setError(errorMessage(err)); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  async function run(handler) {
    setBusy(true);
    setError("");
    try { await handler(); await refresh(); }
    catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }

  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  return <div className="wallet-finance">
    <header className="wallet-finance-header"><div><h1>Link payment apps</h1>
      <p>Record supported UPI payments through the Android companion and review them here.</p></div>
      <button disabled={busy} onClick={() => refresh()}>Refresh history</button></header>
    {error && <p className="wallet-error" role="alert">{error}</p>}
    <div className="wallet-columns">
      <section className="wallet-panel"><h2>Android notification access</h2>
        <p>Choose apps and grant notification access in the Android companion. The app processes selected notices on-device and uploads extracted payment fields.</p>
        <p>iOS and web use manual entry or the labeled simulator. Payment-app templates require physical-device verification.</p>
        <button className="wallet-primary" disabled={busy} onClick={() => run(async () => {
          const { data: paired } = await axios.post("/payments/devices"); setToken(paired.token);
        })}>Create Android device key</button>
        {token && <div className="wallet-token"><label>Paste this key into the Android companion
          <input readOnly value={token} onFocus={(e) => e.target.select()} /></label>
          <button onClick={() => setToken("")}>Hide key</button></div>}
        <ul className="wallet-list">{data?.devices.map((device) => <li key={device._id}>
          <span>Key created {new Date(device.createdAt).toLocaleDateString()}</span>
          <button disabled={busy} onClick={() => run(async () => {
            if (window.confirm("Revoke this device key?")) { await axios.delete("/payments/devices/" + device._id); setToken(""); }
          })}>Revoke</button></li>)}</ul>
      </section>
      <section className="wallet-panel"><h2>Payment application adapters</h2>
        <ul className="wallet-list">{Object.values(apps).map((name) => {
          const app = data?.apps.find((item) => item.name === name);
          return <li key={name}><span><Smartphone size={16} /> <strong>{name}</strong><small>
            {app?.latest ? "Last detected " + new Date(app.latest).toLocaleString() : "No detections yet"}</small></span>
            <span>{app?.recorded || 0} recorded</span></li>;
        })}</ul>
      </section>
    </div>
    <section className="wallet-panel"><h2>Payment simulator</h2>
      <p>Demo detections use the same ingestion and review pipeline with a separate demo ledger.</p>
      <form className="wallet-fields" onSubmit={(e) => {
        e.preventDefault();
        run(() => axios.post("/payments/simulate", { ...form, amountMinor: toMinor(form.amount, "INR") }));
      }}>
        <label>Payment app<select value={form.packageName} onChange={(e) => update("packageName", e.target.value)}>
          {Object.entries(apps).map(([pkg, name]) => <option key={pkg} value={pkg}>{name}</option>)}
        </select></label>
        <label>Merchant<input maxLength="100" value={form.merchant} onChange={(e) => update("merchant", e.target.value)} /></label>
        <label>Amount (INR)<input type="number" min="0.01" step="0.01" required value={form.amount}
          onChange={(e) => update("amount", e.target.value)} /></label>
        <label>Status<select value={form.status} onChange={(e) => update("status", e.target.value)}>
          {["successful", "pending", "failed", "refunded", "reversed"].map((status) => <option key={status}>{status}</option>)}
        </select></label>
        <label>Reference ID (optional)<input pattern="[A-Za-z0-9]{8,40}" value={form.reference}
          onChange={(e) => update("reference", e.target.value)} /></label>
        <button disabled={busy} className="wallet-primary">Run simulation</button>
      </form>
      {data?.demo && <p>{data.demo.count} demo expenses · {formatMoney(data.demo.expenseMinor, "INR")} recorded</p>}
    </section>
    <section className="wallet-panel"><h2>Detection history</h2>
      {!data ? <p role="status">Loading detection history…</p> : !data.history.length ? <p>No detections recorded yet.</p> :
        <ul className="wallet-list wallet-history">{data.history.map((item) => <li key={item._id}>
          <div><strong>{item.app}</strong>{item.simulated && <span className="wallet-tag">Simulation</span>}
            <small>{new Date(item.observedAt).toLocaleString()} · {item.status} · {item.outcome}</small>
            {item.transaction && <p>{item.transaction.merchant || "Merchant unavailable"} · {formatMoney(item.transaction.amountMinor, "INR")}</p>}
            {item.transaction && item.outcome === "recorded" && <ReviewPayment tx={item.transaction} refresh={refresh} notice={setError} />}
          </div></li>)}</ul>}
      {data?.next && <button onClick={() => refresh(data.next)}>Load older detections</button>}
    </section>
  </div>;
}
