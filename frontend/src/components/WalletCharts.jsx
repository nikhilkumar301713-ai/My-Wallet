import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useId } from "react";
import { Empty } from "./Design.jsx";
import { formatMoney } from "../utils/finance.js";

const palette = ["#059669", "#286eb4", "#8056ab", "#c77a29", "#4f8095", "#bf526d", "#60758f"];
const tooltip = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--ink)", fontSize: 12 };

export function WalletTrend({ rows, currency, masked, hasData, discreet = false }) {
  const uid = useId().replaceAll(":", "");
  const income = uid + "-income";
  const expense = uid + "-expense";
  if (masked) return <Empty title="Amounts are hidden" />;
  if (!hasData) return <Empty title="No transactions in this period">Income and expenses appear here as you record them.</Empty>;
  return <div className="chart-shell" aria-label={"Recorded income and expense chart in " + currency}>
    <div className="chart-legend">
      <span><i style={{ background: "#059669" }} /> Income</span><span><i style={{ background: "#3978ba" }} /> Expense</span>
    </div>
    <ResponsiveContainer width="100%" height={discreet ? 200 : 248}>
      <AreaChart data={rows} margin={{ top: 12, right: 12, bottom: 0, left: 2 }}>
        <defs>
          <linearGradient id={income} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#059669" stopOpacity={0.24} /><stop offset="100%" stopColor="#059669" stopOpacity={0.02} /></linearGradient>
          <linearGradient id={expense} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#3978ba" stopOpacity={0.19} /><stop offset="100%" stopColor="#3978ba" stopOpacity={0.015} /></linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
        <XAxis dataKey="label" tick={{ fill: "var(--muted)", fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={22} />
        <YAxis tickFormatter={(value) => new Intl.NumberFormat("en-IN", { notation: "compact" }).format(
          value / 10 ** new Intl.NumberFormat("en-IN", { style: "currency", currency }).resolvedOptions().maximumFractionDigits)}
          width={42} tick={{ fill: "var(--muted)", fontSize: 10 }} axisLine={false} tickLine={false} />
        <Tooltip contentStyle={tooltip} labelStyle={{ color: "var(--ink)" }}
          formatter={(value, name) => [formatMoney(value, currency), name]} />
        <Area name="Income" dataKey="income" type="linear" stroke="#059669" strokeWidth={2} fill={"url(#" + income + ")"} dot={rows.length < 3} isAnimationActive={false} />
        <Area name="Expense" dataKey="expense" type="linear" stroke="#3978ba" strokeWidth={2} fill={"url(#" + expense + ")"} dot={rows.length < 3} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  </div>;
}

export function WalletDonut({ items, currency, masked }) {
  if (masked) return <Empty title="Amounts are hidden" />;
  if (!items?.some((item) => item.amountMinor > 0)) return <Empty title="No spending in this period" />;
  const entries = items.slice(0, 5).filter((row) => row.amountMinor > 0);
  const rest = items.slice(5).reduce((sum, row) => sum + row.amountMinor, 0);
  if (rest > 0) entries.push({ label: "Other categories", amountMinor: rest });
  const total = entries.reduce((sum, item) => sum + item.amountMinor, 0);
  return <div className="dashboard-side-content">
    <ResponsiveContainer width="100%" height={177}>
      <PieChart>
        <Pie data={entries} dataKey="amountMinor" nameKey="label" innerRadius="59%" outerRadius="83%"
          startAngle={90} endAngle={-270} paddingAngle={entries.length > 1 ? 2 : 0} stroke="var(--surface)" isAnimationActive={false}>
          {entries.map((item, index) => <Cell key={index} fill={palette[index % palette.length]} />)}
        </Pie>
        <Tooltip contentStyle={tooltip} formatter={(value, name) => [formatMoney(value, currency), name]} />
      </PieChart>
    </ResponsiveContainer>
    <ul className="donut-list">{entries.map((item, index) => <li key={index} title={formatMoney(item.amountMinor, currency)}>
      <i style={{ background: palette[index % palette.length] }} /><span>{item.label}</span>
      <strong>{Math.round(item.amountMinor / total * 100)}%</strong>
    </li>)}</ul>
  </div>;
}
