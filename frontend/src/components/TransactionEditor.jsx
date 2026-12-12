import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import toast from "react-hot-toast";
import { useCategories } from "../customHooks/useCategories.js";
import axios from "../utils/axiosInstance.js";
import { errorMessage, moneyDigits } from "../utils/finance.js";
import Modal from "./Modal.jsx";
import { predictionLabel } from "../utils/categorization.js";
import { Segments } from "./Design.jsx";

const currencies = Intl.supportedValuesOf("currency");
const methods = ["UPI", "cash", "card", "bank transfer", "wallet", "other"];
function localTime(value) {
  const instant = new Date(value || Date.now());
  instant.setMinutes(instant.getMinutes() - instant.getTimezoneOffset());
  return instant.toISOString().slice(0, 16);
}
export default function TransactionEditor({ type, record, extraction, close, saved }) {
  const preferred = useSelector((state) => state.user.currentUser?.currency) || "INR";
  const [form, setForm] = useState(() => extraction ? { ...extraction.draft, amount: extraction.draft.amount ?? "",
    category: "", tags: "" } : ({
    type: record?.type || type || "expense", amount: record?.amount ?? "", currency: record?.currency || preferred,
    category: record?.category?._id || "", merchant: record?.merchant || "", note: record?.note || "",
    paymentMethod: record?.paymentMethod || "UPI", date: localTime(record?.date), tags: (record?.tags || []).join(", "),
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(null);
  const [confirmed, setConfirmed] = useState(false);
  const [duplicate, setDuplicate] = useState(extraction?.duplicate || null);
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const { categories, loading, error: categoryError } = useCategories(form.type || "expense");
  const locked = record?.source === "notification" || Boolean(record?.billOccurrence);
  const set = (name, value) => {
    setForm((current) => ({ ...current, [name]: value }));
    if (extraction) setConfirmed(false);
  };
  useEffect(() => {
    if (extraction || loading || form.category || form.type === "expense" || !categories.length) return;
    const first = categories.find((item) => item.type === form.type);
    if (first) setForm((current) => current.category ? current : { ...current, category: first._id });
  }, [categories, extraction, loading, form.category, form.type]);

  const suggest = !record && form.type === "expense" && Boolean(form.merchant.trim() || form.note.trim()) &&
    (!extraction || Boolean(form.currency && form.amount));
  const previewInput = suggest ? JSON.stringify({ merchant: form.merchant, description: form.note,
    amount: Number(form.amount) || 0, currency: form.currency, method: form.paymentMethod }) : "";
  useEffect(() => {
    if (!previewInput) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { data } = await axios.post("/categorization/predict", JSON.parse(previewInput), { signal: controller.signal });
        if (!controller.signal.aborted) setPreview({ input: previewInput, suggestion: data.suggestion });
      } catch {
        if (!controller.signal.aborted) setPreview({ input: previewInput, error: true });
      }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [previewInput]);
  const latest = previewInput && preview?.input === previewInput ? preview : null;

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const body = { ...form, date: extraction ? form.date : new Date(form.date).toISOString(),
      tags: form.tags.split(",").map((tag) => tag.trim()).filter(Boolean),
      confirmCategory: record?.categoryReview === "pending",
      reviewedSuggestion: Boolean(latest?.suggestion) };
    try {
      if (record) await axios.put("/transactions/" + record._id, body);
      else if (extraction) await axios.post("/entry-drafts/confirm", { ...body, proof: extraction.proof, confirmed, allowDuplicate });
      else await axios.post("/transactions", body);
      toast.success(record ? "Transaction updated" : "Transaction added");
      saved();
    } catch (failure) {
      if (failure.response?.status === 409 && failure.response.data?.duplicate) {
        setDuplicate(failure.response.data.duplicate);
        setAllowDuplicate(false);
      }
      setError(errorMessage(failure));
    }
    finally { setBusy(false); }
  }
  const Direction = form.type === "income" ? ArrowDownLeft : ArrowUpRight;
  return <Modal title={record ? "Edit transaction" : extraction ? "Review transaction draft" : "Quick add transaction"} onClose={close}>
    <form className="entry-form wallet-finance" onSubmit={submit}>
      {extraction && <div>
        <strong>{extraction.source === "receipt" ? "Extracted from your receipt" : "Extracted from your description"}</strong>
        {extraction.warnings.length > 0 && <ul className="entry-warnings">{extraction.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
        <details><summary>Extracted values and sources</summary>
          <dl className="entry-sources">{Object.entries(extraction.fields).map(([field, source]) =>
            <div key={field}><dt>{field === "note" ? "Notes" : field === "paymentMethod" ? "Payment method" : field[0].toUpperCase() + field.slice(1)}</dt><dd>{source}</dd></div>)}</dl>
          {extraction.tax != null && <p>Detected tax amount: {extraction.tax}. Review it against the receipt total.</p>}
          {extraction.lineItems?.length > 0 && <ul className="entry-warnings">{extraction.lineItems.map((item, index) => <li key={index}>{item}</li>)}</ul>}
        </details>
      </div>}
      {!locked && <Segments label="Transaction direction" value={form.type}
        items={[{ id: "expense", label: "Expense" }, { id: "income", label: "Income" }]}
        onChange={(value) => { set("type", value); set("category", ""); }} />}
      <div className="entry-amount">
        <span><Direction size={21} /></span>
        <label>Amount<input inputMode="decimal" type="number" min={10 ** -moneyDigits(form.currency || preferred)}
          step={10 ** -moneyDigits(form.currency || preferred)} value={form.amount} required disabled={locked}
          onChange={(event) => set("amount", event.target.value)} placeholder="0.00" /></label>
        <label>Currency<select value={form.currency} required disabled={locked} onChange={(event) => set("currency", event.target.value)}>
          {extraction && <option value="">Choose currency</option>}
          {currencies.map((currency) => <option key={currency}>{currency}</option>)}
        </select></label>
      </div>
      <div className="entry-fields">
        <label>Merchant or name<input value={form.merchant} maxLength={100} placeholder="e.g. Grocery shop"
          onChange={(event) => set("merchant", event.target.value)} /></label>
        <label>Category<select aria-label="Category" value={form.category}
          required={Boolean(record) || form.type === "income"} onChange={(event) => set("category", event.target.value)}>
          <option value="">{loading ? "Loading categories…" : (!record && form.type === "expense" ?
            "Use suggestion" + (latest?.suggestion ? " · " + latest.suggestion.category.name : "") : "Select category")}</option>
          {categories.filter((item) => item.type === form.type).map((item) =>
            <option key={item._id} value={item._id}>{item.name}</option>)}
        </select></label>
        <label>{extraction ? "Date and time (" + extraction.timezone + ")" : "Date and time (local)"}<input type="datetime-local" value={form.date} required onChange={(event) => set("date", event.target.value)} /></label>
        <label>Payment method<select required={Boolean(extraction)} value={form.paymentMethod} onChange={(event) => set("paymentMethod", event.target.value)}>
          {extraction && <option value="">Choose payment method</option>}
          {[...new Set([...methods, form.paymentMethod])].filter(Boolean).map((method) => <option key={method}>{method}</option>)}
        </select></label>
        <label className="span-two">Tags<input value={form.tags} maxLength={300} placeholder="Comma-separated tags"
          onChange={(event) => set("tags", event.target.value)} /></label>
        <label className="span-two">Notes<textarea value={form.note} maxLength={1000} rows={2}
          onChange={(event) => set("note", event.target.value)} /></label>
      </div>
      {latest?.suggestion && <p role="status">{predictionLabel(latest.suggestion)} · {latest.suggestion.category.name}.
        {" "}{latest.suggestion.reason}</p>}
      {latest?.error && <p role="status">The suggestion preview is unavailable. You can choose a category and save.</p>}
      {record?.categoryReview === "pending" && record.categorization && <p>
        {predictionLabel(record.categorization)} · {record.categorization.reason} Saving confirms your choice.
      </p>}
      {duplicate && <label className="flex gap-2 items-start text-sm">
        <input type="checkbox" checked={allowDuplicate} onChange={(event) => setAllowDuplicate(event.target.checked)} />
        {duplicate === "same-image" ? "This image was already used. Save a separate purchase anyway." : "A similar purchase exists. Save a separate purchase anyway."}
      </label>}
      {extraction && <label className="flex gap-2 items-start text-sm">
        <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
        I checked the amount, currency, date, and transaction details.
      </label>}
      {(error || categoryError) && <p className="wallet-error" role="alert">{error || categoryError}</p>}
      <div className="wallet-actions form-footer">
        <button type="button" onClick={close}>Cancel</button>
        <button className="wallet-primary" disabled={busy || loading || Boolean(categoryError) || (extraction && (!confirmed || !form.type || (duplicate && !allowDuplicate)))}>{busy ? "Saving…" : record ? "Save changes" : extraction ? "Confirm and save" : "Add " + form.type}</button>
      </div>
    </form>
  </Modal>;
}
