import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getIncomeOverview } from "@/lib/finance";
import { formatMoney, formatDate, cn } from "@/lib/utils";
import { mainCurrency } from "@/lib/currency";
import { TrendChart } from "@/components/charts/TrendChart";
import { ScopeTabs, parseScope, scopeLabel } from "@/components/ScopeTabs";
import { tr, trx, trnx } from "@/lib/i18n";
import { codeLabelLower } from "@/lib/labels";

export const dynamic = "force-dynamic";

// Calm layout, like the overview: one answer on top - what came in this
// year and what is still due - then the months, the coming payments and the sources. The 12-month trend
// and the fixed outgoings sit in a closed "More detail" section.
export default async function IncomePage({
  searchParams,
}: {
  searchParams: Promise<{ scope?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  const sp = await searchParams;
  const scope = parseScope(sp.scope, "all");

  const ov = await getIncomeOverview(session.userId, new Date(), scope);

  // "What's left each month" needs the ONGOING monthly income, not the soonest payment (every ongoing
  // stream counts, not just the largest).
  const net = ov.streams
    .filter((s) => !s.ended && s.cadence === "MONTHLY" && s.remainingPayments >= 2)
    .reduce((s, x) => s + x.amount, 0);
  const bills = ov.fixedOutgoings.filter((o) => !o.isTax);
  const taxBills = ov.fixedOutgoings.filter((o) => o.isTax);
  const maxSource = ov.bySource.reduce((m, s) => Math.max(m, s.value), 0);
  const maxMonth = Math.max(1, ...ov.byMonth.map((m) => m.actual + m.projected));
  const stillDue = ov.projection?.remainingSalary ?? 0;
  const projectedTotal = ov.projection?.projectedTotal ?? ov.totalYtd;
  const coming = ov.streams.filter((s) => !s.ended && s.remainingPayments > 0);

  const subtitle = scope === "personal" ? tr("your own accounts") : scope === "all" ? tr("all accounts") : scopeLabel(scope);

  return (
    <div className="max-w-6xl">
      <div className="mb-5">
        <h1 className="mb-1">{tr("Income")}</h1>
        <p className="text-ink-soft text-sm max-w-prose">
          {trx("{year} · {subtitle} · ≈ {mainCurrency} · transfers between your own accounts excluded", { year: ov.year, subtitle, mainCurrency: mainCurrency() })}
        </p>
      </div>

      <ScopeTabs userId={session.userId} scope={scope} hrefFor={(s) => `/income?scope=${s}`} />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 mb-4">
        <section className="card p-6 sm:p-8 lg:col-span-3 flex flex-col" data-testid="income-hero">
          <p className="text-xs font-semibold text-coral">{trx("Received in {year}", { year: ov.year })}</p>
          <div className="mt-2 text-5xl sm:text-6xl font-semibold tracking-tight tabular-nums text-ink">
            {formatMoney(ov.totalYtd, true)}
          </div>
          <p className="mt-2 text-sm text-ink-soft">
            {trnx("in {monthsWithIncome} month", "in {monthsWithIncome} months", ov.monthsWithIncome, { monthsWithIncome: ov.monthsWithIncome })}
          </p>
          <dl className="mt-auto pt-8 grid grid-cols-2 gap-6">
            <div>
              <dt className="text-xs text-ink-muted">{trx("Still due in {year}", { year: ov.year })}</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums text-mint">{formatMoney(stillDue, true)}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">{tr("Whole year, expected")}</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums text-ink">{formatMoney(projectedTotal, true)}</dd>
            </div>
          </dl>
        </section>

        <section className="card p-6 lg:col-span-2 flex flex-col">
          <h2 className="text-sm font-medium text-ink-soft">{tr("Month by month")}</h2>
          <div className="mt-5 flex flex-1 items-end gap-1.5 min-h-[150px]">
            {ov.byMonth.map((m) => {
              const total = m.actual + m.projected;
              const h = (total / maxMonth) * 120;
              return (
                <div
                  key={m.monthIndex}
                  className="flex flex-1 flex-col items-center justify-end h-full gap-1.5"
                  title={`${m.label}: ${formatMoney(total)}${m.projected > 0 ? tr(" ({projected} still due)", { projected: formatMoney(m.projected) }) : ""}`}
                >
                  <div className="w-full max-w-[22px] rounded-sm overflow-hidden flex flex-col" style={{ height: `${Math.max(total > 0 ? 3 : 0, h)}px` }}>
                    <div className="bg-mint/35" style={{ height: `${total > 0 ? (m.projected / total) * 100 : 0}%` }} />
                    <div className="bg-mint flex-1" />
                  </div>
                  <span className="text-xs text-ink-muted">{m.label.slice(0, 1)}</span>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-ink-muted">{tr("Dark = received · light = still due")}</p>
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 mb-6">
        <section className="card p-6 lg:col-span-3">
          <h2 className="text-sm font-medium text-ink-soft">{tr("Coming in")}</h2>
          {coming.length === 0 ? (
            <p className="mt-5 text-sm text-ink-muted">{tr("No payments expected in this view.")}</p>
          ) : (
            <ul className="mt-4 divide-y divide-line">
              {coming.map((s) => (
                <li key={s.id} className="flex items-baseline justify-between gap-4 py-3">
                  <span className="min-w-0">
                    <span className="block truncate text-sm text-ink">{s.merchant}</span>
                    <span className="block text-xs text-ink-muted">
                      {s.daysUntil >= 0 ? tr("{nextPayDate} · in {daysUntil} days", { nextPayDate: formatDate(s.nextPayDate), daysUntil: s.daysUntil }) : tr("was due {nextPayDate} · not received", { nextPayDate: formatDate(s.nextPayDate) })}
                      {s.remainingPayments > 1 ? tr(" · {remainingPayments} payments left this year", { remainingPayments: s.remainingPayments }) : ""}
                    </span>
                  </span>
                  <span className={cn("shrink-0 text-sm font-semibold tabular-nums", s.daysUntil < 0 ? "text-coral" : "text-ink")}>
                    {formatMoney(s.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card p-6 lg:col-span-2">
          <h2 className="text-sm font-medium text-ink-soft">{tr("Where it came from")}</h2>
          {ov.bySource.length === 0 ? (
            <p className="mt-5 text-sm text-ink-muted">{tr("Nothing received in this view this year.")}</p>
          ) : (
            <ul className="mt-5 space-y-3.5">
              {ov.bySource.map((s) => (
                <li key={s.name} className="text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-ink">{s.name}</span>
                    <span className="tabular-nums font-semibold text-ink">{formatMoney(s.value)}</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-ink/[0.05] overflow-hidden">
                    <div className="h-full rounded-full bg-mint" style={{ width: `${maxSource > 0 ? (s.value / maxSource) * 100 : 0}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <details className="group mb-8">
        <summary className="flex cursor-pointer list-none items-center gap-2 rounded-xl border border-line bg-panel/60 px-5 py-3 text-sm font-medium text-ink-soft hover:text-ink [&::-webkit-details-marker]:hidden">
          <span className="transition-transform group-open:rotate-90">›</span>
          {trx("More detail{part}", { part: <span className="hidden sm:inline text-xs font-normal text-ink-muted">{tr("12 months in and out · fixed monthly bills")}</span> })}
        </summary>
        <div className="mt-4 space-y-4">
          <div className="card p-6">
            <h2 className="text-sm text-ink-soft mb-4">{tr("12 months: money in and money out")}</h2>
            <TrendChart data={ov.trend} />
          </div>

          <div className="card p-6">
            <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
              <h2 className="text-sm text-ink-soft">{tr("Fixed monthly bills")}</h2>
              <span className="text-lg font-semibold tabular-nums text-coral">{trx("−{fixedOutgoingsTotal}/mo", { fixedOutgoingsTotal: formatMoney(ov.fixedOutgoingsTotal) })}</span>
            </div>
            {ov.fixedOutgoings.length > 0 ? (
              [
                { title: null as string | null, rows: bills },
                { title: tr("of which tax & social insurance"), rows: taxBills },
              ]
                .filter((g) => g.rows.length > 0)
                .map((g) => (
                  <div key={g.title ?? "bills"}>
                    {g.title && (
                      <div className="text-xs font-semibold text-ink-muted mt-4 mb-1">
                        {trx("{title} · {rows}/mo", { title: g.title, rows: formatMoney(g.rows.reduce((s, o) => s + o.monthly, 0)) })}
                      </div>
                    )}
                    <ul className="divide-y divide-line text-sm">
                      {g.rows.map((o) => (
                        <li key={o.merchant} className="flex items-center justify-between py-2 gap-3">
                          <span className="text-ink-soft flex items-center gap-2 min-w-0">
                            <span className="truncate">{o.merchant}</span>
                            {o.cadence !== "MONTHLY" && (
                              <span className="text-xs text-ink-muted bg-ink/[0.04] px-1.5 py-0.5 rounded shrink-0">
                                {tr("{cadence} ÷ mo", { cadence: codeLabelLower(o.cadence) })}
                              </span>
                            )}
                          </span>
                          <span className="tabular-nums text-ink-soft shrink-0">{formatMoney(o.monthly)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
            ) : (
              <p className="text-sm text-ink-muted">{tr("No recurring bills set up yet.")}</p>
            )}
            {net > 0 && (
              <div className="mt-4 pt-3 border-t border-line flex items-center justify-between text-sm flex-wrap gap-2">
                <span className="text-ink-soft">
                  {trx("Monthly income {net} − {fixedOutgoingsTotal} fixed bills", { net: formatMoney(net), fixedOutgoingsTotal: formatMoney(ov.fixedOutgoingsTotal, true) })}
                </span>
                <span className={cn("font-semibold tabular-nums", net - ov.fixedOutgoingsTotal >= 0 ? "text-accent-green" : "text-coral")}>
                  {trx("{net}/mo left", { net: formatMoney(net - ov.fixedOutgoingsTotal) })}
                </span>
              </div>
            )}
            <p className="text-xs text-ink-muted mt-3 leading-relaxed">
              {tr("From your recurring bills; quarterly and yearly ones are shown per month. Card balances are not bills.")}
            </p>
          </div>
        </div>
      </details>
    </div>
  );
}
