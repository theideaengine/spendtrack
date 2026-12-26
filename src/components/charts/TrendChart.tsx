"use client";

import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from "recharts";
import type { TrendPoint } from "@/lib/finance";
import { formatMoney } from "@/lib/utils";
import { tr } from "@/lib/i18n";

export function TrendChart({ data }: { data: TrendPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={300}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="rgba(180,214,240,0.14)" />
        <XAxis
          dataKey="label"
          tick={{ fill: "#b0c3d3", fontSize: 12 }}
          tickLine={false}
          axisLine={false}
        />
        <YAxis
          tick={{ fill: "#b0c3d3", fontSize: 12 }}
          tickLine={false}
          axisLine={false}
          width={52}
          tickFormatter={(v) => formatMoney(Number(v), true)}
        />
        <Tooltip
          cursor={{ fill: "rgba(180,214,240,0.08)" }}
          contentStyle={{
            background: "#0f2d47",
            border: "1px solid #2a4a66",
            borderRadius: 10,
            color: "#eef5fa",
            fontSize: 12,
          }}
          // recharts 3: the formatter's value may be undefined for an empty slot
          formatter={(value, name) => [formatMoney(Number(value ?? 0)), name]}
        />
        <Legend
          wrapperStyle={{ fontSize: 12, color: "#b0c3d3" }}
        />
        <Bar dataKey="income" name={tr("Income")} fill="#6ee0c4" radius={[4, 4, 0, 0]} maxBarSize={24} />
        <Bar dataKey="expense" name={tr("Expense")} fill="#ffa88c" radius={[4, 4, 0, 0]} maxBarSize={24} />
      </BarChart>
    </ResponsiveContainer>
  );
}
