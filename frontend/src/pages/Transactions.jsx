import { useEffect, useState } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, Download, Eye, Pencil, Plus, Search, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { useCategories } from "../customHooks/useCategories.js";
import useWalletData from "../customHooks/useWalletData.js";
import api from "../utils/axiosInstance.js";
import { downloadFile, errorMessage, formatMoney, indiaDay, supportedCurrencies, toMinor } from "../utils/finance.js";
import { categoryIcon, displayDate, displayTime, prettyName, transactionTitle } from "../utils/presentation.js";
import ExtractedEntry from "../components/ExtractedEntry.jsx";
import { Empty, PageHeading, Panel, Status } from "../components/Design.jsx";
import Modal from "../components/Modal.jsx";

const initial = { type: "", category: "", startDate: "", endDate: "", paymentApp: "", status: "", sort: "-date" };
const pageSize = 20;
const paymentOptions = ["Google Pay", "PhonePe", "Paytm", "BHIM"];
const toneFor = (status) => status === "successful" ? "positive" : status === "failed" ? "negative" :
  ["pending", "scheduled"].includes(status) ? "warning" : "neutral";

function Price({ row }) {
  const currency = row.currency || "USD";
  return <span className={row.type === "income" ? "tone-positive" : ""}>
    {row.type === "income" ? "+" : "−"}{formatMoney(row.amountMinor ?? toMinor(row.amount, currency), currency)}
  </span>;
}

function CategoryMark({ row }) {
  const Icon = categoryIcon(row.category?.name);
  return <span className={"category-mark" + (row.type === "expense" ? " is-expense" : "")}><Icon size={17} /></span>;
}

function RowActions({ row, detail, edit, remove }) {
  const title = transactionTitle(row);
  return <div className="row-actions">
    <button onClick={() => detail(row)} title="View details" aria-label={"View " + title}><Eye size={15} /></button>
    <button onClick={() => edit(row.type, row)} title="Edit transaction" aria-label={"Edit " + title}><Pencil size={15} /></button>
    <button onClick={() => remove(row)} title="Delete transaction" aria-label={"Delete " + title}><Trash2 size={15} /></button>
  </div>;
}

function TransactionDetails({ row, close, edit }) {
  const currency = row.currency || "USD";
  const entries = [
    ["Amount", <Price row={row} />], ["Currency", currency], ["Type", prettyName(row.type)],
    ["Category", row.category?.name || "Uncategorized"], ["Recorded at", displayDate(indiaDay(new Date(row.date))) + " · " + displayTime(row.date) + " IST"],
    ["Payment method", row.paymentMethod || "—"], ["Payment app", row.paymentApp || "—"],
    ["Source", row.source === "notification" ? "Android notification" : row.source === "widget" ? "Android Quick Add" : "Manual"], ["Status", prettyName(row.ledgerStatus || row.paymentStatus || "recorded")],
    ["Transaction reference", row.reference || "—"], ["Tags", row.tags?.join(", ") || "—"], ["Notes", row.note || "—"],
  ];
  return <Modal title={transactionTitle(row)} onClose={close}>
    <div className="wallet-finance"><dl className="details-grid">
      {entries.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
    </dl><div className="wallet-actions form-footer"><button onClick={close}>Close</button>
      <button className="wallet-primary" onClick={() => { close(); edit(row.type, row); }}>Edit transaction</button></div></div>
  </Modal>;
}

export default function Transactions() {
  const { openEntry, revision, invalidate, currency, preferredCurrency, setCurrency } = useOutletContext();
  const [entryMode, setEntryMode] = useState(null);
  const [showAllCurrencies, setShowAllCurrencies] = useState(false);
  const [params, setParams] = useSearchParams();
  const search = params.get("q") || "";
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState(initial);
  const [detail, setDetail] = useState(null);
  const [deletion, setDeletion] = useState(null);
  const [busy, setBusy] = useState(false);
  const { categories } = useCategories();
  const validDates = !filters.startDate || !filters.endDate || filters.startDate <= filters.endDate;
  const queries = new URLSearchParams(Object.entries({ search, ...filters, currency: showAllCurrencies ? "" : currency }).filter(([, value]) => value));
  const query = queries.toString();
  const result = useWalletData(validDates ? "/transactions?" + query + "&page=" + page + "&limit=" + pageSize : null, revision, 35_000);
  const rows = result.data?.transactions || [];
  const total = result.data?.total ?? 0;
  const pages = result.data?.totalPages || 1;
  const update = (name, value) => { setPage(1); setFilters((current) => ({ ...current, [name]: value,
    ...(name === "type" ? { category: "" } : {}) })); };
  const searchFor = (value) => { setPage(1); setParams(value ? { q: value } : {}, { replace: true }); };
  useEffect(() => { setPage(1); }, [search]);
  useEffect(() => {
    if (!result.loading && result.data && page > pages) setPage(pages);
  }, [page, pages, result.loading, result.data]);

  async function exportCsv() {
    setBusy(true);
    try {
      const { data } = await api.get("/transactions/export?" + query, { responseType: "blob" });
      downloadFile(data, "my-wallet-transactions.csv");
    } catch (error) { toast.error(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function remove() {
    setBusy(true);
    try {
      await api.delete("/transactions/" + deletion._id);
      setDeletion(null);
      invalidate();
      toast.success("Transaction deleted");
    } catch (error) { toast.error(errorMessage(error)); }
    finally { setBusy(false); }
  }

  return <div className="wallet-finance">
    <PageHeading title="Transactions" description="Search, review and organize your recorded wallet activity."
      actions={<><button disabled={busy || result.loading || !validDates || total === 0} onClick={exportCsv}>
        <Download size={16} /> Export CSV</button>
        <button onClick={() => setEntryMode("receipt")}>Scan receipt</button>
        <button onClick={() => setEntryMode("text")}>Describe expense</button>
        <button className="wallet-primary" onClick={() => openEntry("expense")}>
        <Plus size={16} /> Add manually</button></>} />
    <Panel className="transaction-filters">
      <div className="wallet-fields">
        <label className="filter-search">Search<input maxLength={100} type="search" value={search} placeholder="Merchant, category, reference, notes or tags"
          onChange={(event) => searchFor(event.target.value)} /></label>
        <label>Type<select value={filters.type} onChange={(event) => update("type", event.target.value)}>
          <option value="">All types</option><option value="income">Income</option><option value="expense">Expense</option>
        </select></label>
        <label>Category<select value={filters.category} onChange={(event) => update("category", event.target.value)}>
          <option value="">All categories</option>
          {categories.filter((row) => !filters.type || row.type === filters.type).map((row) => <option key={row._id} value={row._id}>{row.name}</option>)}
        </select></label>
        <label>Sort<select value={filters.sort} onChange={(event) => update("sort", event.target.value)}>
          <option value="-date">Newest first</option><option value="date">Oldest first</option>
          <option value="-amount">Highest recorded amount</option><option value="amount">Lowest recorded amount</option>
        </select></label>
      </div>
      <div className="wallet-fields">
        <label>From<input type="date" value={filters.startDate} max={filters.endDate || undefined}
          onChange={(event) => update("startDate", event.target.value)} /></label>
        <label>Through<input type="date" value={filters.endDate} min={filters.startDate || undefined}
          onChange={(event) => update("endDate", event.target.value)} /></label>
        <label>Payment app<select value={filters.paymentApp} onChange={(event) => update("paymentApp", event.target.value)}>
          <option value="">All payment apps</option><option value="none">No payment app</option>
          {[...new Set([...paymentOptions, ...(result.data?.paymentApps || []), filters.paymentApp].filter((item) => item && item !== "none"))].map((app) =>
            <option key={app}>{app}</option>)}
        </select></label>
        <label>Status<select aria-label="Status" value={filters.status} onChange={(event) => update("status", event.target.value)}>
          <option value="">All statuses</option>{["completed", "scheduled", "recorded", "successful", "pending", "failed", "refunded", "reversed"].map((status) =>
            <option key={status} value={status}>{prettyName(status)}</option>)}
        </select></label>
        <label>Currency<select aria-label="Transaction currency" value={showAllCurrencies ? "" : currency}
          onChange={(event) => {
            const code = event.target.value;
            setShowAllCurrencies(!code);
            if (code) setCurrency(code);
            setPage(1);
          }}>
          <option value="">All currencies</option>{supportedCurrencies.map((code) => <option key={code}>{code}</option>)}
        </select></label>
        <button onClick={() => {
          setFilters(initial); setShowAllCurrencies(false); setCurrency(preferredCurrency); searchFor("");
        }}>Clear filters</button>
      </div>
      {!validDates && <p className="wallet-error" role="alert">Choose a start date on or before the end date.</p>}
    </Panel>
    <Panel title="Transaction history" description={result.loading ? undefined : total.toLocaleString("en-IN") + " matching records"}>
      {result.error && <p className="wallet-error" role="alert">{result.error}</p>}
      {result.loading ? <p role="status">Loading transactions…</p> : rows.length ? <>
        <div className="wallet-table tx-desktop"><table className="tx-table">
          <thead><tr><th>Merchant / category</th><th>Date and time</th><th>Payment / source</th><th>Status</th><th>Amount</th><th scope="col">Actions</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row._id}>
            <td><div className="merchant-cell"><CategoryMark row={row} /><div><strong>{transactionTitle(row)}</strong>
              <small>{row.category?.name || "Uncategorized"}{row.note && row.merchant ? " · " + row.note : ""}</small>
              {!!row.tags?.length && <div className="tx-tags">{row.tags.map((tag) => <span className="wallet-tag" key={tag}>{tag}</span>)}</div>}</div></div></td>
            <td>{displayDate(indiaDay(new Date(row.date)))}<small>{displayTime(row.date)} IST</small></td>
            <td>{row.paymentApp || prettyName(row.paymentMethod)}<small>{row.source === "notification" ? "Android notification" : row.source === "widget" ? "Android Quick Add" : "Manual"} · {prettyName(row.type)}</small></td>
            <td><Status tone={toneFor(row.ledgerStatus || row.paymentStatus)}>{prettyName(row.ledgerStatus || row.paymentStatus || "recorded")}</Status></td>
            <td className="amount-cell"><Price row={row} /></td><td><RowActions row={row} detail={setDetail} edit={openEntry} remove={setDeletion} /></td>
          </tr>)}</tbody>
        </table></div>
        <ul className="transaction-card-list">{rows.map((row) => <li className="transaction-card" key={row._id}>
          <CategoryMark row={row} /><div><strong className="ledger-name">{transactionTitle(row)}</strong>
            <small>{row.category?.name || "Uncategorized"} · {displayDate(indiaDay(new Date(row.date)))}</small>
            <small>{displayTime(row.date)} IST · {row.paymentApp || prettyName(row.paymentMethod)} · {row.source === "notification" ? "Android" : row.source === "widget" ? "Android Quick Add" : "Manual"}</small>
            {row.note && row.merchant && <small>{row.note}</small>}
            {!!row.tags?.length && <div className="tx-tags">{row.tags.map((tag) => <span className="wallet-tag" key={tag}>{tag}</span>)}</div>}
          </div><div className="transaction-mobile-amount"><Price row={row} /><br />
            <Status tone={toneFor(row.ledgerStatus || row.paymentStatus)}>{prettyName(row.ledgerStatus || row.paymentStatus || "recorded")}</Status></div>
          <RowActions row={row} detail={setDetail} edit={openEntry} remove={setDeletion} />
        </li>)}</ul>
        <div className="wallet-pagination">
          <span>{(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}</span>
          <div className="wallet-actions"><button disabled={page <= 1} aria-label="Previous page" onClick={() => setPage(page - 1)}>
            <ChevronLeft size={15} /></button><span>Page {page} of {pages}</span><button disabled={page >= pages}
            aria-label="Next page" onClick={() => setPage(page + 1)}><ChevronRight size={15} /></button></div>
        </div>
      </> : <Empty icon={Search} title="No transactions match">Try another filter or add a transaction.</Empty>}
    </Panel>
    {entryMode && <ExtractedEntry mode={entryMode} close={() => setEntryMode(null)} saved={() => { setEntryMode(null); invalidate(); }} />}
    {detail && <TransactionDetails row={detail} close={() => setDetail(null)} edit={openEntry} />}
    {deletion && <Modal title="Delete transaction" onClose={() => setDeletion(null)}>
      <div className="wallet-finance"><p>Delete <strong>{transactionTitle(deletion)}</strong> from your recorded activity? This also updates wallet totals.</p>
        <div className="wallet-actions form-footer"><button onClick={() => setDeletion(null)}>Cancel</button>
          <button className="wallet-danger" disabled={busy} onClick={remove}>{busy ? "Deleting…" : "Delete transaction"}</button></div></div>
    </Modal>}
  </div>;
}
