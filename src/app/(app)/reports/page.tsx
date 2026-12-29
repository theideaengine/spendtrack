import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  defaultDashboardMonth,
  getMonthlyTrend,
  periodDate,
  periodWhere,
  scopeAccountFilter,
  type Scope,
} from "@/lib/finance";
import { ScopeTabs, parseScope, scopeLabel } from "@/components/ScopeTabs";
import { mainCurrency, toMain } from "@/lib/currency";
import { ensureFxRates } from "@/lib/fx";
import { formatMoney, dec, addMonthsUTC, fullMonths, monthStart, nextMonthStart } from "@/lib/utils";
import { TrendChart } from "@/components/charts/TrendChart";
import { CategoryDonut } from "@/components/charts/CategoryDonut";
import { CashflowSankey } from "@/components/charts/CashflowSankey";
import { buildSankey } from "@/lib/sankey";
import { expandSplits } from "@/lib/splits";
import { tr, trx, trnx, locale } from "@/lib/i18n";

export const dynamic = "force-dynamic";

const MONTHS = 18;


export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ scope?: string; year?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  const userId = session.userId;
  const sp = await searchParams;
  await ensureFxRates();

  // Reports are about your own money by default — a business would otherwise
  // drown personal spending. Toggle for the others.
  const scope: Scope = parseScope(sp.scope, "personal");

  // End on the latest month that is fully COVERED by statements, so the last bar is
  // never a half-imported month. `latestTxnMonth` only asks for 5 rows, which a
  // partly imported current month clears easily.
  const latest = await defaultDashboardMonth(userId);
  const latestYear = latest.getUTCFullYear();
  const oldest = await prisma.transaction.findFirst({ where: { userId }, orderBy: { date: "asc" }, select: { date: true } });
  const first = oldest && oldest.date < latest ? oldest.date : latest;
  const firstYear = first.getUTCFullYear();
  const yearNum = Number(sp.year);
  // ?year=YYYY = that whole calendar year (Jan–Dec; the current year runs to the
  // latest covered month). No year = the rolling 18-month view as before.
  const year =
    Number.isInteger(yearNum) && yearNum >= firstYear && yearNum <= latestYear ? yearNum : null;
  const ref = year == null || year === latestYear ? latest : new Date(Date.UTC(year, 11, 1));
  // Months before the first transaction are not months without spending: they would pull the average down.
  const since = (ref.getUTCFullYear() - firstYear) * 12 + ref.getUTCMonth() - first.getUTCMonth() + 1;
  const months = Math.max(1, Math.min(since, year == null ? MONTHS : ref.getUTCMonth() + 1));
  const rolling = Math.max(1, Math.min(MONTHS, (latestYear - firstYear) * 12 + latest.getUTCMonth() - first.getUTCMonth() + 1));
  const start = addMonthsUTC(ref, -(months - 1));
  const end = nextMonthStart(ref);
  const acctWhere = await scopeAccountFilter(userId, scope);

  const [trend, categories, txns] = await Promise.all([
    getMonthlyTrend(userId, months, scope, ref),
    prisma.category.findMany({
      where: { userId },
      select: { id: true, name: true, color: true, group: true, excludeFromTotals: true },
    }),
    prisma.transaction.findMany({
      where: { userId, ...acctWhere, ...periodWhere(start, end) },
      // A split row arrives as one row per part, each with its own category.
      select: { amount: true, currency: true, date: true, accrualDate: true, categoryId: true, type: true, splits: { select: { amount: true, categoryId: true } } },
    }).then(expandSplits),
  ]);

  const catInfo = new Map(categories.map((c) => [c.id, c]));
  const excluded = new Set(categories.filter((c) => c.excludeFromTotals).map((c) => c.id));
  const groupById = new Map(categories.map((c) => [c.id, c.group]));
  // Net refunds per category: EXPENSE adds, a refund (INCOME in a spend category)
  // subtracts. Real income is skipped, and so is pay handed back (an EXPENSE in an
  // income category) — that is less income, not spending.
  const spentByCat = new Map<string, number>();
  // What the running month holds so far: in the totals, but not in the per-month figure.
  const unfinished = new Map<string, number>();
  const thisMonth = monthStart(new Date());
  let totalIncome = 0;
  for (const t of txns) {
    if (t.categoryId && excluded.has(t.categoryId)) continue;
    const g = t.categoryId ? groupById.get(t.categoryId) : undefined;
    const eur = toMain(dec(t.amount), t.currency, t.date);
    if (t.type === "EXPENSE") {
      if (g === "INCOME") {
        totalIncome -= eur; // pay handed back
        continue;
      }
      const key = t.categoryId ?? "__uncat__";
      spentByCat.set(key, (spentByCat.get(key) ?? 0) + eur);
      if (periodDate(t) >= thisMonth) unfinished.set(key, (unfinished.get(key) ?? 0) + eur);
    } else if (t.categoryId && g != null && g !== "INCOME") {
      spentByCat.set(t.categoryId, (spentByCat.get(t.categoryId) ?? 0) - eur);
      if (periodDate(t) >= thisMonth) unfinished.set(t.categoryId, (unfinished.get(t.categoryId) ?? 0) - eur);
    } else {
      totalIncome += eur; // real income, categorised or not — same rule as the trend
    }
  }

  const breakdown = Array.from(spentByCat.entries())
    .map(([id, value]) => {
      const info = id === "__uncat__" ? null : catInfo.get(id);
      return { name: info?.name ?? tr("Uncategorised"), color: info?.color ?? "#7f97ab", value };
    })
    .filter((b) => b.value > 0)
    .sort((a, b) => b.value - a.value);

  // Header totals from the unrounded rows. Summing the trend's per-month rounded
  // bars drifted a few euros over 18 months. Same window, same rules as the chart.
  const totalExpense = [...spentByCat.values()].reduce((s, v) => s + v, 0);
  const taxId = categories.find((c) => (c.name === "Tax" || c.name === tr("Tax")))?.id;
  const taxTotal = taxId ? Math.max(0, spentByCat.get(taxId) ?? 0) : 0;
  const noTax = totalExpense - taxTotal;
  const full = fullMonths(start, months);
  const unfinishedTotal = [...unfinished.values()].reduce((s, v) => s + v, 0);
  const perMonth = full > 0 ? (totalExpense - unfinishedTotal) / full : 0;
  const noTaxPerMonth = full > 0 ? perMonth - (taxTotal - (taxId ? (unfinished.get(taxId) ?? 0) : 0)) / full : 0;

  // The same rows, same window and same exclusions, drawn as a flow.
  const sankey = buildSankey(
    txns.map((t) => ({ type: t.type, categoryId: t.categoryId, eur: toMain(dec(t.amount), t.currency, t.date) })),
    categories,
  );

  return (
    <div className="max-w-5xl">
      <div className="mb-5">
        <h1 className="mb-1">{tr("Reports")}</h1>
        <p className="text-ink-soft text-sm max-w-prose">
          {trx("{x} · {scope} · ≈ {mainCurrency} (converted)", { x: year == null
            ? tr("{rolling} months to {ref}", { rolling, ref: monthLabel(ref) })
            : tr("{start} to {ref}", { start: monthLabel(start), ref: monthLabel(ref) }), scope: scopeLabel(scope), mainCurrency: mainCurrency() })}
        </p>
      </div>

      <ScopeTabs userId={userId} scope={scope} hrefFor={(s) => reportsHref(s, year)} />

      <div className="flex flex-wrap gap-2 mb-5" aria-label={tr("Period")}>
        {[null, ...Array.from({ length: latestYear - firstYear + 1 }, (_, i) => latestYear - i)].map((y) => {
          const active = y === year;
          return (
            <Link
              key={y ?? "rolling"}
              href={reportsHref(encodeURIComponent(scope), y)}
              className={
                "rounded-lg border px-3 py-1.5 text-sm font-medium hover:no-underline transition-colors " +
                (active
                  ? "border-coral/40 bg-coral/10 text-coral"
                  : "border-line text-ink-soft hover:text-ink hover:bg-ink/[0.04]")
              }
            >
              {y ?? tr("Last {rolling} months", { rolling })}
            </Link>
          );
        })}
      </div>

      <div className="card p-5 mb-4 flex flex-wrap items-center gap-x-10 gap-y-3" data-testid="period-summary">
        <div>
          <span className="text-sm text-ink-soft">{year == null ? tr("Spent in the last {n} months", { n: rolling }) : tr("Spent in {year}", { year })}</span>
          <div className="text-2xl font-semibold tabular-nums">{formatMoney(totalExpense)}</div>
          {full > 0 && <span className="text-xs text-ink-muted">{trnx("{totalExpense} / month over {months} full month", "{totalExpense} / month over {months} full months", full, { totalExpense: formatMoney(perMonth), months: full })}</span>}
        </div>
        {taxTotal > 0 && (
          <>
        <div className="h-10 w-px bg-line hidden sm:block" />
        <div>
          <span className="text-sm text-ink-soft">{tr("Without taxes")}</span>
          <div className="text-2xl font-semibold tabular-nums text-accent-green">{formatMoney(noTax)}</div>
          <span className="text-xs text-ink-muted">{full > 0 ? trx("{taxTotal} tax · {noTax} / month", { taxTotal: formatMoney(taxTotal), noTax: formatMoney(noTaxPerMonth) }) : trx("{taxTotal} tax", { taxTotal: formatMoney(taxTotal) })}</span>
        </div>
          </>
        )}
        <div className="h-10 w-px bg-line hidden sm:block" />
        <div>
          <span className="text-sm text-ink-soft">{tr("Income")}</span>
          <div className="text-xl font-semibold tabular-nums text-ink-soft">{formatMoney(totalIncome)}</div>
          <span className="text-xs text-ink-muted">{trx("net {x}{totalIncome}", { x: totalIncome - totalExpense >= 0 ? "+" : "−", totalIncome: formatMoney(Math.abs(totalIncome - totalExpense)) })}</span>
        </div>
      </div>

      <div className="card p-6 mb-4">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
          <h2 className="text-sm text-ink-soft">{tr("Income vs expense")}</h2>
          <span className="text-xs text-ink-muted">
            {trx("Total: +{totalIncome} / −{totalExpense}", { totalIncome: formatMoney(totalIncome, true), totalExpense: formatMoney(totalExpense, true) })}
          </span>
        </div>
        <TrendChart data={trend} />
      </div>

      <div className="card p-6 mb-4">
        <h2 className="text-sm text-ink-soft mb-4">{tr("Where the money went")}</h2>
        <CashflowSankey data={sankey} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="card p-6">
          <h2 className="text-sm text-ink-soft mb-4">{tr("Spending by category")}</h2>
          <CategoryDonut data={breakdown} />
        </div>

        <div className="card p-6">
          <h2 className="text-sm text-ink-soft mb-4">{tr("Top categories")}</h2>
          {breakdown.length > 0 ? (
            <ul className="divide-y divide-ink/[0.06]">
              {breakdown.slice(0, 12).map((c) => (
                <li key={c.name} className="flex items-center gap-3 py-2.5 text-sm">
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: c.color }} />
                  <span className="flex-1 truncate text-ink-soft">{c.name}</span>
                  <span className="tabular-nums text-ink-soft">{formatMoney(c.value)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-muted">{tr("No spending recorded yet.")}</p>
          )}
        </div>
      </div>
    </div>
  );
}

function monthLabel(d: Date): string {
  return d.toLocaleDateString(locale(), { month: "long", year: "numeric", timeZone: "UTC" });
}

function reportsHref(scope: string, year: number | null): string {
  return `/reports?scope=${scope}${year == null ? "" : `&year=${year}`}`;
}
