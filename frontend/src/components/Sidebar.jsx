import { NavLink } from "react-router-dom";
import {
  LayoutDashboard, ArrowLeftRight, ChartNoAxesCombined, PiggyBank, Target, CalendarDays,
  Smartphone, Files, Sparkles, Settings, CircleUserRound, CircleHelp, WalletCards, PanelLeftClose, PanelLeftOpen,
} from "lucide-react";

export const groups = [
  { label: "Overview", items: [
    { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { to: "/transactions", label: "Transactions", icon: ArrowLeftRight },
    { to: "/analytics", label: "Analytics", icon: ChartNoAxesCombined },
  ] },
  { label: "Financial planning", items: [
    { to: "/budgets", label: "Budgets", icon: PiggyBank },
    { to: "/goals", label: "Savings goals", icon: Target },
    { to: "/bills", label: "Bills & reminders", icon: CalendarDays },
  ] },
  { label: "Tools", items: [
    { to: "/payment-apps", label: "Link payment apps", icon: Smartphone },
    { to: "/reports", label: "Reports & statements", icon: Files },
    { to: "/ai-insights", label: "AI insights", icon: Sparkles },
  ] },
  { label: "Account", items: [
    { to: "/settings", label: "Settings", icon: Settings },
    { to: "/profile", label: "Profile", icon: CircleUserRound },
    { to: "/help", label: "Help", icon: CircleHelp },
  ] },
];

export const links = groups.flatMap((group) => group.items);

export default function Sidebar({ collapsed, onToggle }) {
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return <aside className={"wallet-sidebar" + (collapsed ? " is-collapsed" : "")}>
    <div className="sidebar-brand">
      <NavLink to="/dashboard" aria-label="My Wallet dashboard" className="wallet-brand">
        <span className="brand-mark"><WalletCards size={19} /></span><span>My Wallet</span>
      </NavLink>
      <button className="icon-button sidebar-toggle" type="button" onClick={onToggle}
        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!collapsed}><ToggleIcon size={17} /></button>
    </div>
    <nav aria-label="Primary navigation" className="sidebar-links">
      {groups.map((group) => <div className="nav-group" key={group.label}>
        <p>{group.label}</p>
        {group.items.map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} title={label}
          aria-label={label} className={({ isActive }) => isActive ? "nav-item is-active" : "nav-item"}>
          <Icon size={17} strokeWidth={1.8} /><span>{label}</span>
        </NavLink>)}
      </div>)}
    </nav>
  </aside>;
}
