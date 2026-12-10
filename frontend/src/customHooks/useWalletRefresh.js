import { useEffect, useRef } from "react";

export default function useWalletRefresh(refresh, interval = 30_000) {
  const callback = useRef(refresh);
  useEffect(() => { callback.current = refresh; }, [refresh]);
  useEffect(() => {
    const update = () => { if (!document.hidden) callback.current(); };
    const timer = setInterval(update, interval);
    window.addEventListener("focus", update);
    return () => { clearInterval(timer); window.removeEventListener("focus", update); };
  }, [interval]);
}
