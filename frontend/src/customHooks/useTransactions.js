import { useCallback, useEffect, useState } from "react";
import { useDispatch } from "react-redux";
import useWalletRefresh from "./useWalletRefresh.js";
import axiosInstance from "../utils/axiosInstance.js";
import { setTransactions, setSummary } from "../redux/transactionSlice.js";

// filters: { search, type, category, startDate, endDate, minAmount, maxAmount, page, limit, sort }
export const useTransactions = (filters = {}) => {
  const dispatch = useDispatch();
  const [loading, setLoading] = useState(true);
  const filtersKey = JSON.stringify(filters);

  const fetchTransactions = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      const { data } = await axiosInstance.get("/transactions", { params: filters });
      dispatch(setTransactions(data));
    } catch {
      if (showLoading) dispatch(setTransactions({ transactions: [], total: 0, page: 1, totalPages: 0 }));
    } finally {
      setLoading(false);
    }
  }, [filtersKey, dispatch]);

  useEffect(() => {
    fetchTransactions();
  }, [fetchTransactions]);

  useWalletRefresh(() => fetchTransactions(false));
  return { loading, refetch: fetchTransactions };
};

export const useSummary = (month, year) => {
  const dispatch = useDispatch();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const fetchSummary = async () => {
      try {
        const { data } = await axiosInstance.get("/transactions/summary", {
          params: { month, year }, signal: controller.signal,
        });
        dispatch(setSummary(data));
      } catch {
        if (!controller.signal.aborted) dispatch(setSummary(null));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    fetchSummary();
    const timer = setInterval(() => { if (!document.hidden) fetchSummary(); }, 30_000);
    window.addEventListener("focus", fetchSummary);
    return () => { clearInterval(timer); window.removeEventListener("focus", fetchSummary); controller.abort(); };
  }, [month, year, dispatch]);

  return { loading };
};
