import { useCallback, useEffect, useState } from "react";
import { useDispatch } from "react-redux";
import axiosInstance from "../utils/axiosInstance.js";
import { setBudgets } from "../redux/budgetSlice.js";
import useWalletRefresh from "./useWalletRefresh.js";

export const useBudgets = (month, year) => {
  const dispatch = useDispatch();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchBudgets = useCallback(async (signal) => {
    try {
      const { data } = await axiosInstance.get("/budgets", { params: { month, year }, signal });
      dispatch(setBudgets(data.budgets));
      setError("");
    } catch {
      if (!signal?.aborted) setError("Could not load budgets.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [month, year, dispatch]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    fetchBudgets(controller.signal);
    return () => controller.abort();
  }, [fetchBudgets]);

  useWalletRefresh(() => fetchBudgets());
  return { loading, error, refetch: () => fetchBudgets() };
};
