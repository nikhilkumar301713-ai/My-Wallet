import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUp, BookOpen, MessageCircle, ShieldCheck } from "lucide-react";
import api from "../utils/axiosInstance.js";
import { errorMessage, supportedCurrencies } from "../utils/finance.js";
import { Panel } from "./Design.jsx";

const prompts = ["How much did I spend last month?", "Compare this month with last month.",
  "Which bills are due next week?", "Am I likely to exceed my shopping budget?"];
const blockLabels = { recorded: "Recorded", scheduled: "Scheduled", forecast: "Forecast estimate", suggestion: "General suggestion" };

export default function WalletAssistant({ currencies }) {
  const [question, setQuestion] = useState("");
  const [currency, setCurrency] = useState("");
  const [consent, setConsent] = useState(false);
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0);
  const anchor = useRef(null);
  const scrollToLatest = () => requestAnimationFrame(() => anchor.current?.scrollIntoView({ block: "nearest" }));

  async function ask(prompt) {
    const text = prompt.trim();
    if (!text || busy) return;
    const key = ++sequence.current;
    setBusy(true);
    setQuestion("");
    setHistory((rows) => [...rows.slice(-9), { key, question: text }]);
    scrollToLatest();
    try {
      const { data } = await api.post("/ai/ask", { question: text, currency: currency || null, allowExternalAI: consent });
      setHistory((rows) => rows.map((row) => row.key === key ? { ...row, data } : row));
    } catch (error) {
      setHistory((rows) => rows.map((row) => row.key === key ? { ...row, error: errorMessage(error) } : row));
    } finally {
      setBusy(false);
      scrollToLatest();
    }
  }

  return <Panel title="Financial assistant" description="Ask a question about your wallet. Answers include the records and dates they use."
    className="wallet-assistant">
    <div className="assistant-controls">
      <label className="field-label">Assistant currency
        <select value={currency} disabled={busy} onChange={(event) => setCurrency(event.target.value)}>
          <option value="">All currencies, shown separately</option>
          <optgroup label="Wallet currencies">{currencies.map((code) => <option key={code}>{code}</option>)}</optgroup>
          <optgroup label="Other currencies">{supportedCurrencies.filter((code) => !currencies.includes(code))
            .map((code) => <option key={code}>{code}</option>)}</optgroup>
        </select>
      </label>
      <div className="assistant-consent">
        <label><input type="checkbox" checked={consent} disabled={busy} onChange={(event) => setConsent(event.target.checked)} /> Allow Gemini guidance for this session</label>
        <small>Gemini receives the answer topic and whether the result has records or multiple currencies. Questions, names, dates and amounts stay in My Wallet.</small>
      </div>
    </div>
    <div className="assistant-thread" role="log" aria-label="Financial assistant conversation" aria-live="polite">
      {!history.length && <div className="assistant-welcome">
        <MessageCircle size={21} aria-hidden="true" />
        <strong>What would you like to know?</strong>
        <div className="wallet-actions">{prompts.map((prompt) => <button key={prompt} onClick={() => ask(prompt)}>{prompt}</button>)}</div>
      </div>}
      {history.map((row) => <article key={row.key} className="assistant-turn">
        <p className="assistant-question">{row.question}</p>
        <div className="assistant-answer">
          <strong><ShieldCheck size={16} aria-hidden="true" /> My Wallet</strong>
          {row.error && <p role="alert" className="wallet-error">{row.error}</p>}
          {!row.error && !row.data && <p role="status">Checking wallet records…</p>}
          {row.data?.blocks.map((block, index) => block.type === "heading" ? <h3 key={index}>{block.text}</h3> :
            <p key={index} className={"assistant-block assistant-" + block.type}>
              {blockLabels[block.type] && <small>{blockLabels[block.type]}</small>}{block.text}
            </p>)}
          {row.data?.sources.length > 0 && <div className="assistant-sources">
            <span><BookOpen size={15} aria-hidden="true" /> Sources</span>
            <ul>{row.data.sources.map((item, index) => <li key={item.id + index}>
              <Link to={item.href}>{item.label}</Link>
              {item.range && <small>{item.range.start === item.range.end ? item.range.start : item.range.start + " through " + item.range.end}</small>}
            </li>)}</ul>
            <small>Wallet dates use Asia/Kolkata. {row.data.facts?.currency ? "Currency: " + row.data.facts.currency + "." : "Currencies are shown separately."}</small>
          </div>}
          {row.data?.providerFallback && <small>Gemini guidance was unavailable. Your wallet answer is complete.</small>}
          {row.data?.mode === "gemini-assisted" && <small>Gemini selected the general suggestion. My Wallet calculated the financial amounts.</small>}
        </div>
      </article>)}
      <div ref={anchor} />
    </div>
    <form className="assistant-form" onSubmit={(event) => { event.preventDefault(); ask(question); }}>
      <label className="sr-only" htmlFor="wallet-assistant-question">Question about your finances</label>
      <textarea id="wallet-assistant-question" rows={2} maxLength={500} value={question}
        onChange={({ target }) => setQuestion(target.value)} placeholder="e.g. How much did I spend on groceries last month?" />
      <button type="submit" className="wallet-primary" aria-label="Send question" disabled={busy || !question.trim()}><ArrowUp size={18} /> Send</button>
    </form>
    <small className="assistant-context">Questions are handled individually. The conversation stays on this page until you leave or reload it.</small>
  </Panel>;
}
