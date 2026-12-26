"use client";

import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from "recharts";
import { formatMoney } from "@/lib/utils";
import { tr } from "@/lib/i18n";

interface Slice {
  name: string;
  value: number;
  color: string;
}

export function CategoryDonut({ data }: { data: Slice[] }) {
  if (data.length === 0) {
    return (
      <div className="flex items-center justify-center h-[220px] text-sm text-ink-muted">
        {tr("No spending this month yet.")}
      </div>
    );
  }

  // A donut only reads as part-to-whole up to ~6 slices. Keep the six largest and fold
  // the tail into one neutral "Other" slice — the full list is on the category panel.
  // Categories outside the 8 palette slots carry the neutral colour; they always fold into
  // "Other" so the donut never shows two grey slices side by side.
  const MAX_SLICES = 6;
  const NEUTRAL = "#7f97ab";
  const sorted = [...data].sort((a, b) => b.value - a.value);
  const named = sorted.filter((d) => d.color.toLowerCase() !== NEUTRAL).slice(0, MAX_SLICES);
  const tail = sorted.filter((d) => !named.includes(d));
  const slices: Slice[] = tail.length
    ? [...named, { name: tr("Other ({tail})", { tail: tail.length }), value: tail.reduce((s, d) => s + d.value, 0), color: NEUTRAL }]
    : named;
  const total = slices.reduce((s, d) => s + d.value, 0);

  return (
    <div className="flex flex-col sm:flex-row items-center gap-4">
      <div className="relative" style={{ width: 200, height: 200 }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={slices}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius={62}
              outerRadius={92}
              paddingAngle={2}
              stroke="none"
            >
              {slices.map((d) => (
                <Cell key={d.name} fill={d.color} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={{
                background: "#0f2d47",
                border: "1px solid #2a4a66",
                borderRadius: 10,
                color: "#eef5fa",
                fontSize: 12,
              }}
              formatter={(value, name) => [
                formatMoney(Number(value ?? 0)),
                name,
              ]}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-xs text-ink-muted">{tr("Spent")}</span>
          <span className="text-lg font-semibold">{formatMoney(total, true)}</span>
        </div>
      </div>

      <ul className="flex-1 space-y-1.5 w-full">
        {slices.map((d) => (
          <li key={d.name} className="flex items-center gap-2 text-sm">
            <span
              className="w-2.5 h-2.5 rounded-sm shrink-0"
              style={{ background: d.color }}
            />
            <span className="text-ink-soft truncate flex-1">{d.name}</span>
            <span className="text-ink-soft tabular-nums">
              {formatMoney(d.value)}
            </span>
            <span className="text-ink-muted text-xs tabular-nums w-10 text-right">
              {Math.round((d.value / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
