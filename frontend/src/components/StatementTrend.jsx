import { useEffect, useState } from "react";
import TrendLineChart from "./TrendLineChart.jsx";
import axios from "../utils/axiosInstance.js";
import { errorMessage } from "../utils/finance.js";

export default function StatementTrend() {
  const [months, setMonths] = useState(6);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setResult(null);
    axios.get("/reports/trend", { params: { months }, signal: controller.signal })
      .then(({ data }) => setResult(data))
      .catch((err) => { if (!controller.signal.aborted) setError(errorMessage(err)); });
    return () => controller.abort();
  }, [months]);
  return <div>
    <div className="wallet-fields">
      <label>Trend window<select value={months} onChange={(e) => setMonths(Number(e.target.value))}>
        {[3, 6, 12].map((value) => <option value={value} key={value}>Last {value} months</option>)}
      </select></label>
    </div>
    {error ? <p className="wallet-error" role="alert">{error}</p> :
      result ? <><p>Recorded amounts in {result.currency}.
        {result.unconverted && " Some currencies are omitted because exchange rates are unavailable."}</p>
        <TrendLineChart data={result.trend} /></> : <p role="status">Loading trend…</p>}
  </div>;
}
