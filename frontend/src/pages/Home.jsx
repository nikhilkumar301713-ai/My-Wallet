import { Link } from "react-router-dom";
import { ArrowRight, CalendarDays, ChartNoAxesCombined, Files, WalletCards } from "lucide-react";

const features = [
  { icon: ChartNoAxesCombined, title: "Understand your spending", detail: "See recorded cash flow, category trends and changes over time." },
  { icon: CalendarDays, title: "Plan your next expense", detail: "Set category budgets, track savings goals, and keep upcoming bills in view." },
  { icon: Files, title: "Keep your own records", detail: "Export wallet statements and import supported payment notifications with the Android companion." },
];

export default function Home() {
  return <div className="wallet-finance" style={{ maxWidth: 1150, margin: "0 auto", padding: "18px clamp(15px, 4vw, 40px)" }}>
    <header className="wallet-finance-header">
      <Link to="/" className="wallet-brand"><span className="brand-mark"><WalletCards size={19} /></span><span>My Wallet</span></Link>
      <div className="wallet-actions"><Link to="/login" className="wallet-secondary">Sign in</Link>
        <Link to="/signup" className="wallet-primary">Create account</Link></div>
    </header>
    <main style={{ display: "grid", gap: 18 }}>
      <section className="wallet-panel hero-balance" style={{ padding: "clamp(24px, 6vw, 64px)", alignItems: "end" }}>
        <div><h1 style={{ fontSize: "clamp(2rem, 4.5vw, 3.5rem)" }}>See what comes in, what goes out, and what’s due next.</h1>
          <p style={{ maxWidth: 460, marginTop: 16 }}>Track transactions, plan bills and budgets, and review your personal wallet records in one place.</p></div>
        <div className="wallet-actions" style={{ justifyContent: "flex-end" }}>
          <Link to="/signup" className="wallet-primary">Get started <ArrowRight size={16} /></Link>
        </div>
      </section>
      <section className="planning-grid" aria-label="Wallet features">
        {features.map(({ icon: Icon, title, detail }) => <article key={title} className="wallet-panel">
          <span className="category-mark"><Icon size={18} /></span><h3>{title}</h3><p>{detail}</p>
        </article>)}
      </section>
    </main>
  </div>;
}
