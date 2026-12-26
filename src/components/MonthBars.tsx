"use client";

import Link from "next/link";
import { useState } from "react";
import { cn, formatMoney } from "@/lib/utils";
import { tr } from "@/lib/i18n";

/** Spending per month as bars. Every bar opens its month; hover or keyboard focus shows the amount. */
export function MonthBars({ data, current, scope }: { data: { month: string; label: string; value: number }[]; current: string; scope: string }) {
  const [over, setOver] = useState<string | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const top = data.reduce((a, b) => (b.value > a.value ? b : a), data[0]);
  return (
    <ol className="flex min-h-56 flex-1 items-stretch border-b border-line" aria-label={tr("Spending per month")}>
      {data.map((d) => {
        const on = d.month.slice(0, 7) === current;
        const show = over ? over === d.month : on || d === top;
        return (
          <li key={d.month} className="relative min-w-0 flex-1 max-sm:[&:nth-child(-n+6)]:hidden">
            <Link
              href={`/dashboard?month=${d.month.slice(0, 7)}&scope=${encodeURIComponent(scope)}`}
              aria-label={`${d.label}: ${formatMoney(d.value)}`}
              aria-current={on ? "page" : undefined}
              className="group flex h-full flex-col items-center justify-end hover:no-underline"
              onMouseEnter={() => setOver(d.month)}
              onMouseLeave={() => setOver(null)}
              onFocus={() => setOver(d.month)}
              onBlur={() => setOver(null)}
            >
              <span className={cn("mb-1.5 whitespace-nowrap text-sm font-semibold text-ink", show ? "opacity-100" : "opacity-0")}>{formatMoney(Math.round(d.value), true)}</span>
              <span className={cn("w-6 max-w-[60%] rounded-t", on ? "bg-coral" : "bg-[#3a5873] group-hover:bg-[#4a6178]")} style={{ height: `${Math.max(1, (Math.max(0, d.value) / max) * 72)}%` }} />
              <span className={cn("py-1.5 text-xs", on ? "font-semibold text-ink" : "text-ink-muted")}>{d.label.slice(0, 3)}</span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
