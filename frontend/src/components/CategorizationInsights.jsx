import { useOutletContext } from "react-router-dom";
import useWalletData from "../customHooks/useWalletData.js";
import { predictionLabel } from "../utils/categorization.js";
import { indiaDay } from "../utils/finance.js";
import { displayDate, transactionTitle } from "../utils/presentation.js";
import { Panel, Status } from "./Design.jsx";

const percent = (value) => Number.isFinite(value) ? (100 * value).toFixed(1) + "%" : "Unavailable";
const date = (value) => displayDate(indiaDay(new Date(value)));

export default function CategorizationInsights() {
  const { revision, openEntry } = useOutletContext();
  const { data, error, loading } = useWalletData("/categorization", revision, 35_000);
  if (loading || error) return <Panel title="Expense categorization">
    {error ? <p className="wallet-error" role="alert">{error}</p> : <p role="status">Loading categorization activity…</p>}
  </Panel>;
  if (!data) return null;
  const { model, recent, pending, corrections, preferences } = data;
  return <>
    <Panel title="Expense categorization model">
      {model.available ? <><p>{model.version} · {model.approach}</p>
        <p>{model.testRows} synthetic test payments from unseen merchant groups</p>
        <dl className="details-grid">
          <div><dt>Overall test accuracy</dt><dd>{percent(model.performance.accuracy)}</dd></div>
          <div><dt>Overall test macro F1</dt><dd>{percent(model.performance.macroF1)}</dd></div>
          <div><dt>Test payments above the review threshold</dt><dd>{percent(model.coverage)}</dd></div>
          <div><dt>Accuracy among those payments</dt><dd>{percent(model.coveredAccuracy)}</dd></div>
        </dl></> : <p>The model is unavailable. My Wallet is using saved preferences and merchant rules.</p>}
    </Panel>
    <Panel title="Transactions requiring review">
      {pending.length ? <ul className="wallet-list">{pending.map((row) => <li key={row._id}>
        <span><strong>{transactionTitle(row)}</strong> · {row.category?.name || "Other"}</span>
        <button onClick={() => openEntry("expense", row)}>Review category</button>
      </li>)}</ul> : <p>No expenses are awaiting category review.</p>}
    </Panel>
    <Panel title="Recently categorized expenses">
      {recent.length ? <ul className="wallet-list">{recent.map((row) => <li key={row._id}>
        <div><strong>{transactionTitle(row)}</strong> · {row.category?.name || "Other"}
          <p>{row.categoryReview === "confirmed" && row.categorization.confidence === "review" ?
            "The original suggestion was flagged for review." : row.categorization.reason}</p>
          {row.categorization.globalLabel && row.categorization.source === "personalized" &&
            <p>Global model suggestion: {row.categorization.globalLabel}</p>}
          {row.categorization.suggestedLabel !== row.category?.name &&
            <p>Original suggestion: {row.categorization.suggestedLabel}</p>}
        </div><Status>{row.categoryReview === "confirmed" ? "Reviewed" :
          row.categoryReview === "ignored" ? "Review skipped" : predictionLabel(row.categorization)}</Status>
      </li>)}</ul> : <p>No automatic suggestions have been applied yet.</p>}
    </Panel>
    <Panel title="Category correction history">
      {corrections.length ? <ul className="wallet-list">{corrections.map((row) => <li key={row.id}>
        <span><strong>{row.merchant || "Unnamed expense"}</strong> · {row.from || "Removed category"} → {row.to || "Removed category"}</span>
        <span>{date(row.at)}</span>
      </li>)}</ul> : <p>Category changes will appear here.</p>}
    </Panel>
    <Panel title="Your merchant preferences">
      {preferences.length ? <ul className="wallet-list">{preferences.map((row) => <li key={row.id}>
        <span><strong>{row.merchant}</strong> · {row.category}</span><span>{date(row.updated)}</span>
      </li>)}</ul> : <p>Changing an expense category teaches My Wallet your preference for that merchant.</p>}
    </Panel>
  </>;
}
