import { LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer, Legend } from "recharts";

import { formatMoney, toMinor } from "../utils/finance.js";

const TrendLineChart = ({ data = [], currency }) => {
  const money = (value, options) => formatMoney(toMinor(value, currency), currency, options);
  return (
    <ResponsiveContainer width="100%" height={300}>
      <LineChart data={data}>
        <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
        <XAxis dataKey="month" fontSize={12} />
        <YAxis fontSize={12} width={68} tickFormatter={(value) => money(value, {
          notation: "compact", minimumFractionDigits: 0, maximumFractionDigits: 1,
        })} />
        <Tooltip formatter={(value) => money(value)} />
        <Legend />
        <Line type="monotone" dataKey="income" stroke="#22c55e" strokeWidth={2} />
        <Line type="monotone" dataKey="expense" stroke="#ef4444" strokeWidth={2} />
      </LineChart>
    </ResponsiveContainer>
  );
};

export default TrendLineChart;
