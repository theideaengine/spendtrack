import Link from "next/link";
import { redirect } from "next/navigation";
import {
  TrendingUp,
  TrendingDown,
  Scale,
  Percent,
  Landmark,
  ArrowLeftRight,
} from "lucide-react";
import { getSession } from "@/lib/auth";
import { getBusinessOverview, getCompanies } from "@/lib/finance";
import { formatMoney, formatDate, cn } from "@/lib/utils";
import { mainCurrency } from "@/lib/currency";
import { tr, trx, trnx, locale } from "@/lib/i18n";
import { monthName } from "@/lib/labels";

export const dynamic = "force-dynamic";


export default async function BusinessPage({
  searchParams,
}: {
  searchParams: Promise<{ entity?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  const sp = await searchParams;

  const companies = await getCompanies(session.userId);
  if (companies.length === 0) {
    return (
      <div className="max-w-5xl">
        <h1 className="mb-1">{tr("Business")}</h1>
        <div className="card p-6 mt-5">
          <p>{tr("No account belongs to a business yet.")}</p>
          <p className="text-sm text-ink-muted mt-1">
            {trx("Open {link}, edit an account and type the name of your business. It then shows up here.", { link: <Link href="/accounts" className="text-coral underline">{tr("Accounts")}</Link> })}
          </p>
        </div>
      </div>
    );
  }
  const entity = sp.entity && companies.includes(sp.entity) ? sp.entity : companies[0];
  const ov = await getBusinessOverview(session.userId, entity);

  const maxBar = Math.max(1, ...ov.byMonth.map((m) => Math.max(m.income, m.expense)));
  const maxCat = ov.byCategory.reduce((m, c) => Math.max(m, c.total), 0) || 1;
  const maxSrc = ov.bySource.reduce((m, s) => Math.max(m, s.total), 0) || 1;
  const profitable = ov.netYtd >= 0;
  const effectiveTaxRate =
    ov.incomeYtd > 0 ? (ov.taxYtd / ov.incomeYtd) * 100 : null;

  return (
    <div className="max-w-6xl">
      <div className="mb-5">
        <h1 className="mb-1">
          {tr("Business")}
        </h1>
        <p className="text-ink-soft text-sm max-w-prose">
          {trx("{company} · {year} · ≈ {mainCurrency} · cash basis, transfers excluded{nextIncome}", { company: ov.company, year: ov.year, mainCurrency: mainCurrency(), nextIncome: ov.nextIncome && (
            <>
              {trx(" · next payment {bold} due {date}", { bold: <strong>{formatMoney(ov.nextIncome.amount, true)}</strong>, date: formatDate(ov.nextIncome.date) })}
            </>
          ) })}
        </p>
      </div>

      {/* entity toggle */}
      <div className="inline-flex rounded-xl border border-line overflow-hidden mb-5">
        {companies.map((name) => (
          <Link
            key={name}
            href={`/business?entity=${encodeURIComponent(name)}`}
            aria-current={name === entity ? "page" : undefined}
            className={cn("px-4 py-2 text-sm font-medium transition-colors hover:no-underline", name === entity ? "bg-coral/15 text-ink" : "text-ink-soft hover:text-ink hover:bg-ink/[0.04]")}
          >
            {name}
          </Link>
        ))}
      </div>

      {/* headline */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
        <div className="card p-5">
          <span className="flex items-center gap-2 text-sm text-ink-soft mb-2">
            <TrendingUp size={16} className="text-accent-green" />{trx(" Turnover {year}", { year: ov.year })}
          </span>
          <div className="text-2xl font-semibold text-accent-green">
            {formatMoney(ov.incomeYtd, true)}
          </div>
          <div className="text-xs text-ink-muted mt-1">
            {trx("money in, excl. own transfers{setAside}", { setAside: ov.setAside
              .filter((s) => s.type === "INCOME")
              .map((s) => tr(" · excl. {name} {total}", { name: s.name, total: formatMoney(s.total, true) }))
              .join("") })}
          </div>
        </div>

        <div className="card p-5">
          <span className="flex items-center gap-2 text-sm text-ink-soft mb-2">
            <TrendingDown size={16} className="text-coral" />{trx(" Costs {year}", { year: ov.year })}
          </span>
          <div className="text-2xl font-semibold text-coral">
            {formatMoney(ov.expenseYtd, true)}
          </div>
          <div className="text-xs text-ink-muted mt-1">
            {trx("refunds netted off{setAside}", { setAside: ov.setAside
              .filter((s) => s.type === "EXPENSE")
              .map((s) => tr(" · excl. {name} {total}", { name: s.name, total: formatMoney(s.total, true) }))
              .join("") })}
          </div>
        </div>

        <div className="card p-5">
          <span className="flex items-center gap-2 text-sm text-ink-soft mb-2">
            <Scale size={16} className={profitable ? "text-accent-green" : "text-coral"} />{" "}{ov.taxYtd > 0 ? tr("Net (after tax paid)") : tr("Net")}
          </span>
          <div
            className={cn(
              "text-2xl font-semibold",
              profitable ? "text-accent-green" : "text-coral",
            )}
          >
            {formatMoney(ov.netYtd, true)}
          </div>
          <div className="text-xs text-ink-muted mt-1">
            {profitable ? tr("in profit year to date") : tr("running at a loss year to date")}
          </div>
        </div>

        <div className="card p-5">
          <span className="flex items-center gap-2 text-sm text-ink-soft mb-2">
            <Percent size={16} className="text-coral" />{tr(" Tax paid")}
          </span>
          <div className="text-2xl font-semibold text-coral">
            {formatMoney(ov.taxYtd, true)}
          </div>
          <div className="text-xs text-ink-muted mt-1">
            {effectiveTaxRate != null
              ? tr("{effectiveTaxRate}% of turnover", { effectiveTaxRate: effectiveTaxRate.toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })
              : tr("no turnover booked yet")}
          </div>
        </div>
      </div>

      {/* accounts */}
      <div className="card p-5 mb-4">
        <h2 className="flex items-center gap-2 font-semibold mb-3">
          <Landmark size={17} className="text-ink-soft" />{tr(" Accounts")}
        </h2>
        {ov.accounts.length === 0 ? (
          <p className="text-sm text-ink-muted">
            {trx("No accounts belong to this business. Set the name on {link}.", { link: <Link href="/accounts">{tr("Accounts")}</Link> })}
          </p>
        ) : (
          <div className="space-y-2">
            {ov.accounts.map((a) => (
              <div
                key={a.id}
                className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1 py-2 border-b border-line last:border-0"
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ background: a.color }}
                />
                <span className="font-medium flex-1 min-w-0 truncate basis-[calc(100%-1.375rem)] sm:basis-0">{a.name}</span>
                <span className="text-xs text-ink-muted tabular-nums ml-5.5 sm:ml-0 sm:w-24 sm:text-right">
                  {trnx("{txns} txn", "{txns} txns", a.txns, { txns: a.txns })}
                </span>
                <span className="text-xs text-ink-muted tabular-nums sm:w-24 sm:text-right">
                  {a.lastDate ? formatDate(a.lastDate) : "—"}
                </span>
                <span
                  className={cn(
                    "text-sm font-semibold tabular-nums ml-auto sm:ml-0 sm:w-32 text-right",
                    a.netYtd >= 0 ? "text-accent-green" : "text-coral",
                  )}
                >
                  {formatMoney(a.netYtd, true)}
                </span>
              </div>
            ))}
          </div>
        )}
        <p className="text-xs text-ink-muted mt-3 flex items-center gap-1.5">
          <ArrowLeftRight size={13} />
          {trx("Account net {transfersYtd} of transfers is included here as real cash movement, but kept out of turnover and costs above.", { transfersYtd: formatMoney(ov.transfersYtd, true) })}
        </p>
      </div>

      {/* month bars */}
      <div className="card p-5 mb-4">
        <h2 className="font-semibold mb-4">{tr("In vs out by month")}</h2>
        <div className="flex items-end gap-2 h-40">
          {ov.byMonth.map((m) => (
            <div key={m.month} className="group flex-1 min-w-0 flex flex-col items-center gap-1">
              <div className="w-full flex items-end justify-center gap-0.5 h-32">
                <div
                  className="w-1/2 max-w-3 rounded-t bg-accent-green/70"
                  style={{ height: `${(m.income / maxBar) * 100}%` }}
                  title={tr("In {income}", { income: formatMoney(m.income, true) })}
                />
                <div
                  className="w-1/2 max-w-3 rounded-t bg-coral/70"
                  style={{ height: `${(Math.max(0, m.expense) / maxBar) * 100}%` }}
                  title={tr("Out {expense}", { expense: formatMoney(m.expense, true) })}
                />
              </div>
              <span className={cn("text-xs text-ink-muted whitespace-nowrap", ov.byMonth.length > 6 && "max-sm:group-even:invisible")}>{monthName(m.month)}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
        {/* costs by category */}
        <div className="card p-5">
          <h2 className="font-semibold mb-3">{tr("Costs by category")}</h2>
          {ov.byCategory.length === 0 ? (
            <p className="text-sm text-ink-muted">{tr("No costs booked this year.")}</p>
          ) : (
            <div className="space-y-2.5">
              {ov.byCategory.slice(0, 10).map((c) => (
                <div key={c.name}>
                  <div className="flex justify-between text-sm mb-1">
                    <span className="truncate">{c.name}</span>
                    <span className="tabular-nums font-medium">
                      {formatMoney(c.total, true)}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-ink/[0.06] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${(c.total / maxCat) * 100}%`, background: c.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* income sources */}
        <div className="card p-5">
          <h2 className="font-semibold mb-3">{tr("Where the money came from")}</h2>
          {ov.bySource.length === 0 ? (
            <p className="text-sm text-ink-muted">{tr("No turnover booked this year.")}</p>
          ) : (
            <div className="space-y-2.5">
              {ov.bySource.map((s) => (
                <div key={s.name}>
                  <div className="flex justify-between text-sm mb-1">
                    <span className="truncate">{s.name}</span>
                    <span className="tabular-nums font-medium text-accent-green">
                      {formatMoney(s.total, true)}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-ink/[0.06] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-accent-green/70"
                      style={{ width: `${(s.total / maxSrc) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* tax detail */}
      <div className="card p-5 mb-4">
        <h2 className="flex items-center gap-2 font-semibold mb-3">
          <Percent size={17} className="text-coral" />{trx(" Tax & contributions paid {year}", { year: ov.year })}
        </h2>
        {ov.taxRows.length === 0 ? (
          <p className="text-sm text-ink-muted">{tr("Nothing categorised as Tax this year.")}</p>
        ) : (
          <div className="space-y-1">
            {ov.taxRows.map((t, i) => (
              <div
                key={`${t.date}-${i}`}
                className="flex items-center gap-3 py-1.5 border-b border-line last:border-0 text-sm"
              >
                <span className="text-ink-muted tabular-nums w-24 shrink-0">
                  {formatDate(t.date)}
                </span>
                <span className="flex-1 min-w-0 truncate">{t.merchant}</span>
                <span className="tabular-nums font-semibold text-coral shrink-0">
                  {t.amount.toLocaleString(locale(), { minimumFractionDigits: 2 })} {t.currency}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* recent */}
      <div className="card p-5">
        <h2 className="font-semibold mb-3">{tr("Recent activity")}</h2>
        {ov.recent.length === 0 ? (
          <p className="text-sm text-ink-muted">{tr("Nothing booked to this entity yet.")}</p>
        ) : (
          <div className="space-y-1">
            {ov.recent.map((t, i) => (
              <div
                key={`${t.date}-${i}`}
                className="flex items-center gap-3 py-1.5 border-b border-line last:border-0 text-sm"
              >
                <span className="text-ink-muted tabular-nums w-24 shrink-0">
                  {formatDate(t.date)}
                </span>
                <span className="flex-1 min-w-0 truncate">{t.merchant}</span>
                <span className="text-xs text-ink-muted shrink-0 hidden sm:inline">
                  {t.category ?? "—"} · {t.account}
                </span>
                <span
                  className={cn(
                    "tabular-nums font-semibold shrink-0 w-28 text-right",
                    t.type === "INCOME" ? "text-accent-green" : "text-coral",
                  )}
                >
                  {t.type === "INCOME" ? "+" : "−"}
                  {t.amount.toLocaleString(locale(), { minimumFractionDigits: 2 })} {t.currency}
                </span>
              </div>
            ))}
          </div>
        )}
        <div className="mt-3">
          <Link href="/transactions" className="text-sm text-coral">
            {tr("All transactions →")}
          </Link>
        </div>
      </div>
    </div>
  );
}
