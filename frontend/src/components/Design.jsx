import { Inbox } from "lucide-react";

export function PageHeading({ title, description, actions, children }) {
  return <header className="wallet-finance-header page-heading">
    <div className="page-title"><h1>{title}</h1>{description && <p>{description}</p>}{children}</div>
    {actions && <div className="wallet-actions">{actions}</div>}
  </header>;
}

export function Panel({ title, description, action, className = "", children }) {
  return <section className={"wallet-panel " + className}>
    {(title || action) && <div className="panel-heading"><div>
      {title && <h2>{title}</h2>}{description && <p>{description}</p>}
    </div>{action}</div>}
    {children}
  </section>;
}

export function Metric({ label, value, detail, tone = "neutral", icon: Icon }) {
  return <article className="wallet-panel metric-card">
    <div><span className="metric-label">{label}</span><div className={"metric-value tone-" + tone}>{value}</div></div>
    {Icon && <span className={"metric-icon tone-" + tone}><Icon size={17} /></span>}
    {detail && <div className="metric-detail">{detail}</div>}
  </article>;
}

export function Empty({ title, children, icon: Icon = Inbox }) {
  return <div className="wallet-empty"><span><Icon size={21} /></span>
    <strong>{title}</strong>{children && <p>{children}</p>}
  </div>;
}

export function Status({ children, tone = "neutral" }) {
  return <span className={"wallet-status tone-" + tone}>{children}</span>;
}

export function Progress({ value, label, tone = "positive" }) {
  const percent = Number.isFinite(value) ? Math.max(0, Math.min(value, 100)) : 0;
  return <progress className={"wallet-progress tone-" + tone} value={percent} max={100} aria-label={label} />;
}

export function Segments({ items, value, onChange, label }) {
  return <div className="wallet-segments" role="group" aria-label={label}>
    {items.map(({ id, label: title }) => <button key={id} type="button" aria-pressed={value === id}
      onClick={() => onChange(id)}>{title}</button>)}
  </div>;
}
