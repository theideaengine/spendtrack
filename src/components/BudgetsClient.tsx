"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { formatMoney, cn } from "@/lib/utils";
import type { CategorySlice } from "@/lib/finance";
import { mainCurrency } from "@/lib/currency";
import { tr, trx, lazy } from "@/lib/i18n";

const GROUP_LABEL: Record<string, string> = lazy({
  NEEDS: "Needs",
  WANTS: "Wants",
  SAVINGS: "Savings",
});

function paceColor(pct: number | null): string {
  return pct != null && pct > 1.0005 ? "#ffa88c" : "#eef5fa"; // orange only when really over
}

function BudgetRow({ slice, capped }: { slice: CategorySlice; capped: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(
    slice.budget == null ? "" : String(slice.budget),
  );
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const numeric = value.trim() === "" ? null : parseFloat(value);
  const pct =
    numeric && numeric > 0 ? slice.spent / numeric : null;
  const fill = pct == null ? 0 : Math.min(pct, 1) * 100;

  async function save() {
    const current = slice.budget == null ? "" : String(slice.budget);
    if (value === current) return;
    if (value !== "" && (!Number.isFinite(numeric!) || numeric! < 0)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/categories/${slice.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ monthlyBudget: numeric }),
      }).catch(() => null);
      if (!res || !res.ok) {
        // no green tick for a cap that was not stored (expired session, server error)
        alert(tr("The cap was not saved. Sign in again and retry."));
        router.refresh();
        return;
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="py-3">
      <div className="flex items-center justify-between gap-3 mb-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-2.5 h-2.5 rounded-sm shrink-0"
            style={{ background: slice.color }}
          />
          <span className="text-sm text-ink truncate">{slice.name}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-sm tabular-nums text-ink-soft">
            {formatMoney(slice.spent)}
          </span>
          {capped && (
            <>
              <span className="text-ink-muted">/</span>
              <div className="flex items-center gap-1">
                <span className="text-ink-muted text-sm">{mainCurrency()}</span>
                <input
                  type="number"
                  min="0"
                  step="10"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  onBlur={save}
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  placeholder="—"
                  className="w-20 bg-ink/[0.04] border border-line rounded-md px-2 py-1 text-sm text-right tabular-nums focus:outline-none focus:border-accent-green"
                />
                <span className="w-4">
                  {busy ? (
                    <span className="text-ink-muted text-xs">…</span>
                  ) : saved ? (
                    <Check size={14} className="text-accent-green" />
                  ) : null}
                </span>
              </div>
            </>
          )}
        </div>
      </div>
      {capped && (
        <div className="h-2 rounded-full bg-ink/[0.04] overflow-hidden">
          <div
            className="h-full rounded-full transition-[width]"
            style={{ width: `${fill}%`, background: paceColor(pct) }}
          />
        </div>
      )}
    </div>
  );
}

function SplitBar({
  label,
  actual,
  target,
  color,
}: {
  label: string;
  actual: number;
  target: number;
  color: string;
}) {
  const pct = target > 0 ? Math.min(actual / target, 1) * 100 : 0;
  const over = target > 0 && actual > target;
  return (
    <div>
      <div className="flex justify-between text-xs mb-1">
        <span className="text-ink-soft">{label}</span>
        <span className="tabular-nums text-ink-muted">
          {formatMoney(actual, true)}
          {target > 0 && (
            <span className="text-ink-muted"> / {formatMoney(target, true)}</span>
          )}
        </span>
      </div>
      <div className="h-2 rounded-full bg-ink/[0.04] overflow-hidden">
        <div
          className="h-full rounded-full"
          style={{ width: `${pct}%`, background: over ? "#ffa88c" : color }}
        />
      </div>
    </div>
  );
}

export function BudgetsClient({
  categories,
  income,
  capped,
}: {
  categories: CategorySlice[];
  income: number;
  /** False on a tab with business accounts: the household caps do not apply there. */
  capped: boolean;
}) {
  const spend = categories.filter((c) => c.group !== "INCOME");
  const totalBudget = spend.reduce((s, c) => s + (c.budget ?? 0), 0);
  const totalSpent = spend.reduce((s, c) => s + c.spent, 0);
  const free = totalBudget - totalSpent;

  const groupSpent = (g: string) =>
    spend.filter((c) => c.group === g).reduce((s, c) => s + c.spent, 0);

  const groups = ["NEEDS", "WANTS", "SAVINGS"].filter((g) =>
    spend.some((c) => c.group === g),
  );

  return (
    <div className="space-y-4">
      {/* Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {capped && (
          <div className="card p-5">
            <div className="text-sm text-ink-soft mb-1">{tr("Total budget")}</div>
            <div className="text-2xl font-semibold">{formatMoney(totalBudget)}</div>
          </div>
        )}
        <div className="card p-5">
          <div className="text-sm text-ink-soft mb-1">{tr("Spent this month")}</div>
          <div className="text-2xl font-semibold text-accent-orange">
            {formatMoney(totalSpent)}
          </div>
        </div>
        {capped && (
          <div className="card p-5">
            <div className="text-sm text-ink-soft mb-1">{tr("Remaining")}</div>
            <div
              className={cn(
                "text-2xl font-semibold",
                free >= 0 ? "text-accent-green" : "text-coral",
              )}
            >
              {formatMoney(free)}
            </div>
          </div>
        )}
      </div>

      {/* 50/30/20 overview */}
      {income > 0 && (
        <div className="card p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm text-ink-soft">
              {tr("50 / 30 / 20 of income")}
            </h2>
            <span className="text-xs text-ink-muted">
              {trx("Income {income}", { income: formatMoney(income, true) })}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <SplitBar
              label={tr("Needs (50%)")}
              actual={groupSpent("NEEDS")}
              target={income * 0.5}
              color="#8fc3e6"
            />
            <SplitBar
              label={tr("Wants (30%)")}
              actual={groupSpent("WANTS")}
              target={income * 0.3}
              color="#ffa88c"
            />
            <SplitBar
              label={tr("Savings (20%)")}
              actual={groupSpent("SAVINGS")}
              target={income * 0.2}
              color="#6ee0c4"
            />
          </div>
        </div>
      )}

      {/* Per-category, grouped. Categories with no cap AND nothing spent are folded; they stay one click away to set a cap. */}
      {groups.map((g) => {
        const rows = spend.filter((c) => c.group === g);
        const used = (c: CategorySlice) => (capped && c.budget != null) || Math.abs(c.spent) >= 0.005;
        const active = rows.filter(used);
        const idle = capped ? rows.filter((c) => !used(c)) : [];
        return (
          <div key={g} className="card p-6">
            <h2 className="text-sm text-ink-soft mb-1">{GROUP_LABEL[g]}</h2>
            <div className="divide-y divide-white/5">
              {active.map((c) => (
                <BudgetRow key={c.id} slice={c} capped={capped} />
              ))}
            </div>
            {idle.length > 0 && (
              <details className="group/idle mt-3">
                <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-medium text-ink-muted hover:text-ink [&::-webkit-details-marker]:hidden">
                  <span className="transition-transform group-open/idle:rotate-90">›</span>
                  {trx("{idle} more with no cap and nothing spent", { idle: idle.length })}
                </summary>
                <div className="divide-y divide-white/5 mt-2">
                  {idle.map((c) => (
                    <BudgetRow key={c.id} slice={c} capped={capped} />
                  ))}
                </div>
              </details>
            )}
          </div>
        );
      })}

      <p className="text-xs text-ink-muted">
        {capped
          ? tr("Set a monthly cap per category. Leave it empty for no limit. A bar turns orange when you go over.")
          : tr("Budgets are counted on the {tab} tab only.", { tab: tr("Private") })}
      </p>
    </div>
  );
}
