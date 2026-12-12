import { useState } from "react";
import { useOutletContext } from "react-router-dom";
import toast from "react-hot-toast";
import WalletAssistant from "../components/WalletAssistant.jsx";
import axiosInstance from "../utils/axiosInstance.js";

import { SpendingAlerts, SpendingForecast } from "../components/SpendingIntelligence.jsx";
import useWalletData from "../customHooks/useWalletData.js";
import CategorizationInsights from "../components/CategorizationInsights.jsx";
import { PageHeading } from "../components/Design.jsx";

const AIInsights = () => {
  const { currency, preferredCurrency, setCurrency, revision } = useOutletContext();
  const intelligence = useWalletData("/spending-intelligence", revision, 60_000);
  const currencies = [...new Set([preferredCurrency, currency, ...(intelligence.data?.projections || []).map((row) => row.currency)].filter(Boolean))];
  const [insights, setInsights] = useState("");
  const [loadingInsights, setLoadingInsights] = useState(false);

  const generateInsights = async () => {
    setLoadingInsights(true);
    try {
      const { data } = await axiosInstance.post("/ai/insights", { days: 30 });
      setInsights(data.insights);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to generate insights");
    } finally {
      setLoadingInsights(false);
    }
  };

  return (
    <div className="wallet-finance ai-insights-page">
      <PageHeading title="AI insights" description="Review expense categorization, spending patterns and projected expenses." />
      <WalletAssistant currencies={currencies} />
      <CategorizationInsights />

      <div className="wallet-fields"><label>Intelligence currency
        <select value={currency} onChange={(event) => setCurrency(event.target.value)}>
          {currencies.map((unit) => <option key={unit}>{unit}</option>)}
        </select>
      </label></div>
      <SpendingForecast result={intelligence} currency={currency} />
      <div id="unusual-spending"><SpendingAlerts result={intelligence} currency={currency} /></div>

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

    </div>
  );
};

export default AIInsights;
