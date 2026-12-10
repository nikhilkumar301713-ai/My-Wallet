import { useEffect, useState } from "react";
import axios from "../utils/axiosInstance.js";
import { errorMessage } from "../utils/finance.js";

export const useCategories = (type) => {
  const [result, setResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    axios.get("/user/categories", { params: { type }, signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setResult({ type, categories: data.categories, error: "" });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ type, categories: [], error: errorMessage(error) });
      });
    return () => controller.abort();
  }, [type]);

  return result && result.type === type ? { ...result, loading: false } : { categories: [], loading: true, error: "" };
};
