import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Cable, KeyRound, RefreshCw, Smartphone } from "lucide-react";
import { Empty, Metric, PageHeading, Panel, Segments, Status } from "../components/Design.jsx";
import Modal from "../components/Modal.jsx";
import { predictionLabel } from "../utils/categorization.js";
import { displayDate, prettyName } from "../utils/presentation.js";
import axios from "../utils/axiosInstance.js";
import { errorMessage, formatMoney, indiaDay, toMinor } from "../utils/finance.js";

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
    <p>{tx.categoryReview === "pending" ? "Suggested category" : "Category"} <strong>{tx.category?.name || "Other"}</strong>
      {tx.categoryReview === "pending" && " · " + predictionLabel(tx.categorization)}</p>
    {tx.categoryReview === "pending" && tx.categorization?.reason && <p>{tx.categorization.reason}</p>}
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


const sections = [
  { id: "overview", label: "Overview" }, { id: "devices", label: "Connected devices" },
  { id: "history", label: "Detection history" }, { id: "reviews", label: "Pending reviews" },
  { id: "demo", label: "Demo simulator" },
];
const stepNames = ["Install", "Device key", "Pair", "Permissions", "Select apps", "Verify"];
const adapterMarks = { "Google Pay": "G", PhonePe: "पे", Paytm: "P", BHIM: "B" };
const stamp = (date) => !date || !Number.isFinite(+new Date(date)) ? "—" : new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata",
}).format(new Date(date));

function PairingGuide({ devices, secret, createKey, clearKey, verify, busy }) {
  const [step, setStep] = useState(0);
  const [show, setShow] = useState(false);
  const [hint, setHint] = useState("");
  const confirmed = devices.some((device) => (!secret || device._id === secret.id) && (device.pairedAt || device.lastSeenAt));
  async function copy() {
    try {
      await navigator.clipboard.writeText(secret.token);
      setHint("Device key copied.");
    } catch {
      setShow(true);
      setHint("Select and copy the key from the field.");
    }
  }
  return <Panel title="Set up the Android companion" description="Use a device key to connect the companion to this wallet."
    action={<Status>Step {step + 1} of {stepNames.length}</Status>} className="pairing-guide">
    <ol className="pairing-steps">{stepNames.map((label, index) => <li key={label} className="wallet-status"
      aria-current={index === step ? "step" : undefined}>{label}</li>)}</ol>
    {step === 0 && <><h3>Install the companion</h3><p>Install the My Wallet Android APK on your phone. For local development, build the APK from the Android project with <code>gradlew.bat :app:assembleDebug</code>.</p></>}
    {step === 1 && <><h3>Create an Android device key</h3><p>The full key is available when it is issued. Share it only with the companion you want to pair.</p>
      {!secret ? <button className="wallet-primary" disabled={busy} onClick={() => { setHint(""); setShow(false); createKey(); }}>
        <KeyRound size={16} /> Create Android device key
      </button> : <>
        <div className="wallet-token"><label>Android device key<input type={show ? "text" : "password"} readOnly
          value={secret.token} autoComplete="off" onFocus={(event) => event.target.select()} /></label>
          <button onClick={() => setShow((value) => !value)}>{show ? "Hide key" : "Show key"}</button>
          <button onClick={copy}>Copy key</button>
        </div>{hint && <p role="status">{hint}</p>}
      </>}
    </>}
    {step === 2 && <><h3>Pair your phone</h3><p>Open the Android companion, enter the API server address, paste the key from the previous step, and tap <strong>Pair device</strong>. Enter the server origin without an <code>/api</code> suffix.</p></>}
    {step === 3 && <><h3>Grant notification access</h3><p>In the companion, open <strong>Manage notification access</strong>. Select My Wallet in Android’s settings and approve access. Allow category alerts if Android asks.</p></>}
    {step === 4 && <><h3>Select your payment apps</h3><p>Return to My Wallet on your phone and enable the adapters you want to track. The app only processes matching notices from selected payment apps.</p></>}
    {step === 5 && <><h3>Verify the pairing</h3><p>Check that the phone has authenticated with the wallet. Notification permission and selected apps are managed on the phone.</p>
      {confirmed && <p><Status tone="positive">Device authenticated</Status></p>}
      {!confirmed && <p>Refresh after the phone completes pairing. Existing devices appear in Connected devices.</p>}
      <div className="wallet-actions"><button disabled={busy} onClick={verify}><RefreshCw size={15} /> Verify connection</button>
        {confirmed && secret && <button onClick={clearKey}>Clear displayed key</button>}</div>
    </>}
    <div className="wallet-actions form-footer">
      <button disabled={!step} onClick={() => setStep((value) => value - 1)}><ArrowLeft size={15} /> Previous</button>
      <button className="wallet-primary" disabled={step === stepNames.length - 1} onClick={() => setStep((value) => value + 1)}>Next <ArrowRight size={15} /></button>
    </div>
  </Panel>;
}

function History({ data, refresh, notice, demo = false, pending = false, busy }) {
  return <Panel title={pending ? "Pending category reviews" : demo ? "Recent simulations" : "Detection history"}
    description={pending ? "Confirm suggested categories or choose another expense category." : undefined}>
    {!data ? <p role="status">Loading detection history…</p> : !data.history.length ? <Empty
      title={pending ? "No pending category reviews" : demo ? "No simulations yet" : "No live detections yet"} /> :
      <ul className="wallet-list wallet-history">{data.history.map((item) => <li key={item._id}>
        <div><strong>{item.app}</strong>{item.simulated && <span className="wallet-tag">Simulation</span>}
          <small>{stamp(item.observedAt)} · {prettyName(item.status)}</small>
          {item.transaction && <p>{item.transaction.merchant || "Merchant unavailable"} · {formatMoney(item.transaction.amountMinor, "INR")}</p>}
          {item.transaction && item.outcome === "recorded" && <ReviewPayment tx={item.transaction} refresh={() => refresh()} notice={notice} />}
        </div><Status tone={item.outcome === "recorded" ? "positive" : item.outcome === "duplicate" ? "warning" : "neutral"}>
          {prettyName(item.outcome)}</Status>
      </li>)}</ul>}
    {data?.next && <button disabled={busy} onClick={() => refresh(data.next)}>Load older detections</button>}
  </Panel>;
}

export default function PaymentApps() {
  const [view, setView] = useState("overview");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [secret, setSecret] = useState(null);
  const [revoke, setRevoke] = useState(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ packageName: Object.keys(apps)[0], merchant: "Zomato", amount: "350.00", status: "successful", reference: "" });
  const refresh = useCallback(async (before, signal) => {
    try {
      const { data: result } = await axios.get("/payments", { params: { before, view }, signal });
      if (!signal?.aborted) setData((current) => before && current?.view === view ?
        { ...result, view, history: [...current.history, ...result.history] } : { ...result, view });
    } catch (err) { if (!signal?.aborted) setError(errorMessage(err)); }
  }, [view]);
  useEffect(() => {
    const controller = new AbortController();
    refresh(undefined, controller.signal);
    return () => controller.abort();
  }, [refresh]);

  async function run(handler) {
    setBusy(true);
    setError("");
    try { await handler(); await refresh(); }
    catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }
  const devices = data?.devices || [];
  const appsOnFile = data?.apps || [];
  const paired = devices.filter((item) => item.pairedAt || item.lastSeenAt);
  const result = data?.view === view ? data : null;
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  return <div className="wallet-finance">
    <PageHeading title="Link payment apps" description="Review UPI expenses captured by the Android companion."
      actions={<button disabled={busy} onClick={() => run(() => Promise.resolve())}><RefreshCw size={15} /> Refresh history</button>} />
    <Segments items={sections} value={view} onChange={(key) => { setError(""); setView(key); }} label="Payment tracking sections" />
    {error && <p className="wallet-error" role="alert">{error}</p>}
    {view === "overview" && <>
      <div className="metrics-grid metrics-three">
        <Metric label="Android devices seen" value={data ? paired.length : "—"} icon={Smartphone} detail="Authenticated with this wallet" />
        <Metric label="Live detections" value={data ? appsOnFile.reduce((sum, item) => sum + (item.detections || 0), 0) : "—"} icon={Cable} detail="Across Android payment adapters" />
        <Metric label="Recorded expenses" value={data ? appsOnFile.reduce((sum, item) => sum + (item.recorded || 0), 0) : "—"} tone="positive" detail="Imported from real notifications" />
      </div>
      <div className="adapter-grid" aria-label="Payment application adapters">
        {[...Object.values(apps), "Other applications"].map((name) => {
          const item = appsOnFile.find((app) => app.name === name);
          const supported = name in adapterMarks;
          return <article className="wallet-panel adapter-card" key={name}>
            <div className="adapter-top"><span className="adapter-mark">{adapterMarks[name] || "···"}</span>
              <Status tone={supported ? "positive" : "neutral"}>{supported ? "Adapter available" : "Unsupported"}</Status></div>
            <h3>{name}</h3>
            <p>{!supported ? "Use manual entry for other payment apps." : item?.latest ?
              "Live detections recorded" : paired.length ? "No live detections yet" : "No paired device verified"}</p>
            {supported && <dl><div><dt>Last detection</dt><dd>{item?.latest ? stamp(item.latest) : "—"}</dd></div>
              <div><dt>Detections</dt><dd>{data ? item?.detections || 0 : "—"}</dd></div>
              <div className="span-two"><dt>Notification permission</dt><dd>Managed on your Android phone</dd></div></dl>}
          </article>;
        })}
      </div>
      <PairingGuide devices={devices} secret={secret} clearKey={() => setSecret(null)} busy={busy} verify={() => run(() => Promise.resolve())}
        createKey={() => run(async () => { const { data: key } = await axios.post("/payments/devices"); setSecret(key); })} />
    </>}
    {view === "devices" && <Panel title="Connected devices"
      description="Authentication confirms the device key. Check notification access in the companion."
      action={<button onClick={() => setView("overview")}>Pair a device</button>}>
      {devices.length ? <ul className="wallet-list">{devices.map((device) => <li key={device._id}>
        <div><strong>{device.lastSeenAt ? "Android device" : "Device key"}</strong>
          <small>{device.lastSeenAt ? "Last seen " + stamp(device.lastSeenAt) : "Created " + stamp(device.createdAt)}</small>
          <small>Expires {displayDate(indiaDay(new Date(device.expiresAt)))}</small></div>
        <div className="wallet-actions"><Status tone={device.lastSeenAt || device.pairedAt ? "positive" : "neutral"}>
          {device.pairedAt || device.lastSeenAt ? "Authenticated" : "Pairing unverified"}</Status>
          <button disabled={busy} onClick={() => setRevoke(device)}>Revoke</button></div>
      </li>)}</ul> : <Empty title="No active device keys" />}
    </Panel>}
    {view === "history" && <History data={result} refresh={refresh} notice={setError} busy={busy} />}
    {view === "reviews" && <History data={result} refresh={refresh} notice={setError} busy={busy} pending />}
    {view === "demo" && <>
      <Panel title="Demo payment simulator" description="Simulated payments are recorded in a separate demo ledger.">
        <form className="wallet-fields" onSubmit={(event) => {
          event.preventDefault();
          run(() => axios.post("/payments/simulate", { ...form, amountMinor: toMinor(form.amount, "INR") }));
        }}>
          <label>Payment app<select value={form.packageName} onChange={(event) => update("packageName", event.target.value)}>
            {Object.entries(apps).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select></label>
          <label>Merchant<input maxLength="100" value={form.merchant} onChange={(event) => update("merchant", event.target.value)} /></label>
          <label>Amount (INR)<input type="number" min="0.01" step="0.01" required value={form.amount}
            onChange={(event) => update("amount", event.target.value)} /></label>
          <label>Status<select value={form.status} onChange={(event) => update("status", event.target.value)}>
            {["successful", "pending", "failed", "refunded", "reversed"].map((status) => <option key={status}>{status}</option>)}
          </select></label>
          <label>Reference ID (optional)<input pattern="[A-Za-z0-9]{8,40}" value={form.reference}
            onChange={(event) => update("reference", event.target.value)} /></label>
          <button disabled={busy} className="wallet-primary">Run simulation</button>
        </form>
        {result?.demo && <p>{result.demo.count} demo expenses · {formatMoney(result.demo.expenseMinor, "INR")} recorded</p>}
      </Panel>
      <History data={result} refresh={refresh} notice={setError} demo busy={busy} />
    </>}
    {revoke && <Modal title="Revoke Android device key" onClose={() => setRevoke(null)}>
      <div className="wallet-finance"><p>The device will need a new key to sync with this wallet.</p>
        <div className="wallet-actions form-footer"><button onClick={() => setRevoke(null)}>Cancel</button>
          <button className="wallet-danger" disabled={busy} onClick={() => run(async () => {
            await axios.delete("/payments/devices/" + revoke._id);
            if (secret?.id === revoke._id) setSecret(null);
            setRevoke(null);
          })}>Revoke key</button></div>
      </div>
    </Modal>}
  </div>;
}
