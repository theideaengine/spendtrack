"use client";

import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from "recharts";
import { formatMoney } from "@/lib/utils";
import { tr } from "@/lib/i18n";

export interface NetWorthPoint {
  label: string;
  net: number;
  estimated: boolean;
}

/** Net worth per month (stored snapshots). */
export function NetWorthChart({ data }: { data: NetWorthPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={280}>
      <LineChart data={data} margin={{ top: 8, right: 12, left: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="rgba(180,214,240,0.14)" />
        <XAxis dataKey="label" tick={{ fill: "#b0c3d3", fontSize: 12 }} tickLine={false} axisLine={false} />
        <YAxis
          tick={{ fill: "#b0c3d3", fontSize: 12 }}
          tickLine={false}
          axisLine={false}
          width={64}
          tickFormatter={(v) => formatMoney(Number(v), true)}
        />
        <Tooltip
          contentStyle={{ background: "#0f2d47", border: "1px solid #2a4a66", borderRadius: 10, color: "#eef5fa", fontSize: 12 }}
          formatter={(v, name) => [v == null ? "—" : formatMoney(Number(v), true), name]}
        />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Line type="monotone" dataKey="net" name={tr("Net worth")} stroke="#6ee0c4" strokeWidth={2} dot={{ r: 3 }} />
      </LineChart>
    </ResponsiveContainer>
  );
}
