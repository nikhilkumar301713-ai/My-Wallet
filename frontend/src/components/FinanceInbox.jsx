import { useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { Link } from "react-router-dom";
import axios from "../utils/axiosInstance.js";

export default function FinanceInbox() {
  const [open, setOpen] = useState(false);
  const container = useRef(null);
  const toggle = useRef(null);
  const [items, setItems] = useState([]);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => axios.get("/reports/notifications", { signal: controller.signal })
      .then(({ data }) => { setItems(data.notifications); setError(""); })
      .catch(() => { if (!controller.signal.aborted) setError("Notifications are temporarily unavailable."); });
    refresh();
    const timer = setInterval(refresh, 60_000);
    return () => { clearInterval(timer); controller.abort(); };
  }, []);
  useEffect(() => {
    if (!open) return undefined;
    const outside = (event) => { if (!container.current?.contains(event.target)) setOpen(false); };
    const escape = (event) => { if (event.key === "Escape") { setOpen(false); toggle.current?.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  const unread = items.filter((item) => !item.read).length;
  return <div ref={container} className="wallet-inbox no-print">
    <button ref={toggle} aria-label={"Finance notifications" + (unread ? ", " + unread + " unread" : "")} aria-expanded={open}
      onClick={() => setOpen((value) => !value)}><Bell size={18} />{unread > 0 && <strong>{unread}</strong>}</button>
    {open && <section className="wallet-panel wallet-finance"><h2>Finance notifications</h2>
      {error && <p role="alert">{error}</p>}
      {items.length ? <ul className="wallet-list">{items.map((item) => <li key={item._id}><div>
        <Link to={item.kind === "statement" ? "/reports" : "/bills"} onClick={() => setOpen(false)}>
          {item.read ? item.text : <strong>{item.text}</strong>}
        </Link><small>{new Date(item.createdAt).toLocaleDateString()}</small></div></li>
      )}</ul> : <p>No finance notifications.</p>}
      {unread > 0 && <button onClick={async () => {
        try { await axios.put("/reports/notifications/read"); setItems((rows) => rows.map((row) => ({ ...row, read: true }))); }
        catch { setError("Could not mark notifications read."); }
      }}>Mark all read</button>}
    </section>}
  </div>;
}
