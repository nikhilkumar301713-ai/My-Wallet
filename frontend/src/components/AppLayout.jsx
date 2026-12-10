import { Suspense, useCallback, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import { Ellipsis, Plus } from "lucide-react";
import Sidebar, { links } from "./Sidebar.jsx";
import Navbar from "./Navbar.jsx";
import TransactionEditor from "./TransactionEditor.jsx";
import Modal from "./Modal.jsx";
import { supportedCurrencies } from "../utils/finance.js";

const primaryMobile = ["/dashboard", "/transactions", "/bills"];
export default function AppLayout() {
  const { pathname } = useLocation();
  const accountCurrency = useSelector((state) => state.user.currentUser?.currency);
  const preferredCurrency = supportedCurrencies.includes(accountCurrency) ? accountCurrency : "INR";
  const [selectedCurrency, selectCurrency] = useState("");
  const currency = selectedCurrency || preferredCurrency;
  const setCurrency = (code) => selectCurrency(code === preferredCurrency ? "" : code);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("wallet-sidebar") === "collapsed");
  const [more, setMore] = useState(false);
  const [entry, setEntry] = useState(null);
  const [revision, setRevision] = useState(0);
  const openEntry = useCallback((type, record) => setEntry({ type, record }), []);
  const invalidate = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => { localStorage.setItem("wallet-sidebar", collapsed ? "collapsed" : "expanded"); }, [collapsed]);
  useEffect(() => { setMore(false); }, [pathname]);

  return <div className="wallet-shell">
    <a className="skip-link" href="#wallet-main">Skip to content</a>
    <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((value) => !value)} />
    <div className="wallet-shell-body">
      <Navbar openEntry={openEntry} />
      <main id="wallet-main" className="wallet-main">
        <Suspense fallback={<p className="wallet-panel" role="status">Loading page…</p>}>
          <Outlet context={{ openEntry, invalidate, revision, currency, preferredCurrency, setCurrency }} />
        </Suspense>
      </main>
    </div>
    <nav className="wallet-mobile-nav" aria-label="Mobile navigation">
      {links.filter((item) => primaryMobile.includes(item.to)).map(({ to, label, icon: Icon }, index) =>
        <div key={to} className={"mobile-slot slot-" + index}><NavLink to={to} aria-label={label}>
          <Icon size={19} /><span>{to === "/dashboard" ? "Home" : to === "/bills" ? "Bills" : label}</span>
        </NavLink></div>)}
      <button className="mobile-add" aria-label="Quick add transaction" onClick={() => openEntry("expense")}><Plus size={23} /></button>
      <button className="mobile-more" aria-expanded={more} onClick={() => setMore(true)}><Ellipsis size={22} />More</button>
    </nav>
    {more && <Modal title="More in My Wallet" onClose={() => setMore(false)}>
      <nav className="mobile-more-links">{links.filter((item) => !primaryMobile.includes(item.to)).map(({ to, label, icon: Icon }) =>
        <NavLink key={to} to={to} onClick={() => setMore(false)}><Icon size={18} />{label}</NavLink>)}</nav>
    </Modal>}
    {entry && <TransactionEditor type={entry.type} record={entry.record} close={() => setEntry(null)}
      saved={() => { invalidate(); setEntry(null); }} />}
  </div>;
}
