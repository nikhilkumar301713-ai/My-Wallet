import { useEffect, useState } from "react";
import axios from "../utils/axiosInstance.js";
import { errorMessage } from "../utils/finance.js";

export default function useWalletData(path, revision = 0, interval = 0) {
  const [result, setResult] = useState({});
  useEffect(() => {
    if (!path) return undefined;
    let latest;
    async function request() {
      latest?.abort();
      const controller = new AbortController();
      latest = controller;
      try {
        const { data } = await axios.get(path, { signal: controller.signal });
        if (!controller.signal.aborted) setResult({ path, data, error: "" });
      } catch (error) {
        if (!controller.signal.aborted) setResult((current) => ({
          path, data: current.path === path ? current.data : null, error: errorMessage(error),
        }));
      }
    }
    request();
    const timer = interval ? setInterval(() => { if (!document.hidden) request(); }, interval) : null;
    return () => { latest?.abort(); if (timer) clearInterval(timer); };
  }, [path, revision, interval]);
  if (!path) return { data: null, loading: false, error: "" };
  return result.path === path ? { ...result, loading: false } : { data: null, loading: true, error: "" };
}
