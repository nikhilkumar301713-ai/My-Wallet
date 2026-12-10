import { useState } from "react";
import toast from "react-hot-toast";
import { Send } from "lucide-react";
import axiosInstance from "../utils/axiosInstance.js";

import { formatMoney } from "../utils/finance.js";
import CategorizationInsights from "../components/CategorizationInsights.jsx";
import { PageHeading } from "../components/Design.jsx";

const AIInsights = () => {
  const [allowExternalAI, setAllowExternalAI] = useState(false);
  const [forecast, setForecast] = useState([]);
  const [insights, setInsights] = useState("");
  const [loadingInsights, setLoadingInsights] = useState(false);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [loadingAnswer, setLoadingAnswer] = useState(false);

  const generateInsights = async () => {
    setLoadingInsights(true);
    try {
      const { data } = await axiosInstance.post("/ai/insights", { days: 30, allowExternalAI });
      setInsights(data.insights);
      setForecast(data.expenseForecast || []);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to generate insights");
    } finally {
      setLoadingInsights(false);
    }
  };

  const handleAsk = async (e) => {
    e.preventDefault();
    if (!question.trim()) return;
    setLoadingAnswer(true);
    try {
      const { data } = await axiosInstance.post("/ai/ask", { question, allowExternalAI });
      setAnswer(data.answer);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to get an answer");
    } finally {
      setLoadingAnswer(false);
    }
  };

  return (
    <div className="wallet-finance">
      <PageHeading title="AI insights" description="Review expense categorization, spending patterns and projected expenses." />
      <CategorizationInsights />

      {forecast.length > 0 && <section className="wallet-finance wallet-panel">
        <h2>30-day expense forecast</h2>
        {forecast.map((row) => <p key={row.currency}>
          {formatMoney(row.totalMinor, row.currency)} · {formatMoney(row.billsMinor, row.currency)} in scheduled bills
          {row.variableMinor === null && " · More history is needed to forecast other expenses"}
        </p>)}
      </section>}
      <label className="flex gap-2 items-center text-sm">
        <input type="checkbox" checked={allowExternalAI} onChange={(e) => setAllowExternalAI(e.target.checked)} />
        Allow Gemini to process transaction amounts, dates and categories for this session
      </label>

      <div className="wallet-panel">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold">30-day spending analysis</h2>
          <button
            onClick={generateInsights}
            disabled={loadingInsights}
            className="text-sm bg-primary-600 hover:bg-primary-700 text-white px-4 py-2 rounded-lg font-medium disabled:opacity-60"
          >
            {loadingInsights ? "Analyzing..." : "Generate Insights"}
          </button>
        </div>
        {insights ? (
          <p className="text-sm whitespace-pre-line text-gray-700 dark:text-gray-300">{insights}</p>
        ) : (
          <p className="text-sm text-gray-400">
            Generate insights to review recorded spending across the last 30 days.
          </p>
        )}
      </div>

      <div className="wallet-panel">
        <h2 className="font-semibold mb-3">Ask about your finances</h2>
        <form onSubmit={handleAsk} className="flex gap-2 mb-3">
          <input
            aria-label="Question about your finances"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g. How much did I spend on food last month?"
            className="flex-1 px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-transparent text-sm"
          />
          <button
            type="submit"
            aria-label="Send question"
            disabled={loadingAnswer || !allowExternalAI}
            className="bg-primary-600 hover:bg-primary-700 text-white px-4 py-2 rounded-lg disabled:opacity-60"
          >
            <Send size={16} />
          </button>
        </form>
        {!allowExternalAI && <p className="text-sm text-gray-500">Enable Gemini above to ask a question.</p>}
        {answer && (
          <p className="text-sm whitespace-pre-line text-gray-700 dark:text-gray-300 border-t border-gray-100 dark:border-gray-800 pt-3">
            {answer}
          </p>
        )}
      </div>
    </div>
  );
};

export default AIInsights;
