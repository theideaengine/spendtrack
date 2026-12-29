import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { MonthBars } from "@/components/MonthBars";
import { MonthPicker } from "@/components/MonthPicker";
import { ScopeTabs, parseScope } from "@/components/ScopeTabs";
import { getSession } from "@/lib/auth";
import { getCompanies, getDashboard, getMonthlyTrend, latestTxnMonth, type CategorySlice, type Scope } from "@/lib/finance";
import { ecbRefreshState } from "@/lib/fx";
import { getGoals } from "@/lib/goals-data";
import { getBalanceRows, getRecurringStatuses } from "@/lib/money-data";
import { getUsual, overUsual } from "@/lib/overview";
import { budgetsApply } from "@/lib/scope";
import { getUnusual } from "@/lib/unusual-data";
import { statusSummary } from "@/lib/recurring-status";
import { cn, formatAmount, formatDate, formatMoney, monthLabel, roundToTotal } from "@/lib/utils";
import { tr, trx, trn, mark } from "@/lib/i18n";
import { monthName } from "@/lib/labels";
import { inEveryLanguage } from "@/lib/language";

export const dynamic = "force-dynamic";

/** The three costs pinned to the picture: the fridge side, the lamp and the front door. By name, because users rename freely. */
const PINS = mark([
  { match: /grocer|food|supermarket/i, category: "Groceries", left: "27%", top: "37%" },
  { match: /utilit|energy|electric|power/i, category: "Utilities", left: "50%", top: "13%" },
  { match: /^rent|mortgage|housing/i, category: "Rent", left: "77%", top: "36%" },
]);
const whole = (n: number) => formatMoney(Math.round(Math.abs(n)), true);

/** Bank texts are long; the list shows the part a person recognises. */
function readableMerchant(m: string | undefined | null): string {
  const s = (m ?? "").trim();
  if (/\b(amzn|amazon)\b/i.test(s)) return tr("Amazon");
  return (
    s
      .replace(/^Card transaction of .*? issued by /i, "")
      .replace(/\s*[•·(].*$/, "")
      .replace(/^(MOS|MOA|CAR|FEE)\s+(To\s+)?/i, "")
      .replace(/\*\S+/g, "")
      .replace(/\s+(Visa|Mastercard)\b.*$/i, "")
      .replace(/\s{2,}/g, " ")
      .trim() || s
  );
}

export default async function OverviewPage({ searchParams }: { searchParams: Promise<{ month?: string; scope?: string }> }) {
  const session = await getSession();
  if (!session) redirect("/login");
  const userId = session.userId;
  const sp = await searchParams;
  const scope: Scope = parseScope(sp.scope, "personal");
  const ref = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? new Date(`${sp.month}-01T00:00:00Z`) : await latestTxnMonth(userId);
  const month = ref.toISOString().slice(0, 7);
  const now = new Date();
  const running = month === now.toISOString().slice(0, 7);

  const [d, cmp, trend, statuses, goals, balances, unusual, companies] = await Promise.all([
    getDashboard(userId, ref, scope),
    getUsual(userId, ref, running ? now.getUTCDate() : 31, scope),
    getMonthlyTrend(userId, 12, scope, ref),
    getRecurringStatuses(userId),
    getGoals(userId),
    getBalanceRows(userId),
    getUnusual(userId, ref, scope),
    getCompanies(userId),
  ]);
  const fx = ecbRefreshState();
  const name = monthName(ref.getUTCMonth(), "long");
  const over = overUsual(cmp);
  const capped = budgetsApply(scope, companies);
  const left = d.totalBudget - d.spent;
  const spend = d.categories
    .filter((c) => c.group !== "INCOME" && Math.abs(c.spent) >= 0.005)
    .sort((a, b) => b.spent - a.spent)
    .map((c) => (capped ? c : { ...c, budget: null }));
  const rest = spend.slice(7).reduce((n, c) => n + c.spent, 0);
  // The rows, the "smaller" line and the pins add up to the headline.
  const parts = spend.slice(0, 7).map((c) => c.spent);
  if (Math.abs(rest) >= 0.5) parts.push(rest);
  const rounded = roundToTotal(parts, Math.round(d.spent));
  const shown = spend.slice(0, 7).map((c, i) => ({ ...c, rounded: rounded[i] }));
  const missed = statusSummary(Object.values(statuses)).missed;
  const ahead = d.upcoming.filter((u) => u.daysUntil >= 0);
  const late = d.upcoming.length - ahead.length;
  const pins = PINS.flatMap((p) => {
    const c = spend.find((x) => p.match.test(x.name) || inEveryLanguage(p.category).includes(x.name));
    return c && c.spent > 0 ? [{ ...p, name: c.name, amount: shown.find((s) => s.id === c.id)?.rounded ?? c.spent }] : [];
  });
  const query = `month=${month}`;
  // The biggest thing out of the ordinary; the transactions page has the rest.
  const odd = unusual.flags[0];
  const oddText = odd && (odd.kind === "CATEGORY" ? tr("{categoryName} is higher than usual: {amount}.", { categoryName: odd.categoryName, amount: whole(odd.amount) }) : odd.kind === "LARGE" ? tr("Big charge: {merchant}, {amount}.", { merchant: readableMerchant(odd.merchant), amount: whole(odd.amount) }) : tr("New payee: {merchant}, {amount}.", { merchant: readableMerchant(odd.merchant), amount: whole(odd.amount) }));

  if (d.recent.length === 0 && d.spent === 0 && d.income === 0 && !sp.month) return <FirstSteps />;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ScopeTabs userId={userId} scope={scope} hrefFor={(s) => `/dashboard?${query}&scope=${s}`} />
      </div>
      {fx.lastError && (
        <p className="mb-4 text-sm text-coral" title={fx.lastError}>
          {fx.gapDays != null ? trn("Exchange rates are {n} business day old.", "Exchange rates are {n} business days old.", fx.gapDays, { n: fx.gapDays }) : tr("Exchange rates are old.")} {tr("The European Central Bank could not be reached.")}
        </p>
      )}

      {/* Picture in the middle, cards on both sides; in a narrower window the middle comes first. */}
      <div className="grid gap-4 @xl:grid-cols-2 @5xl:grid-cols-[1fr_1.42fr_1fr]">
        <div className="flex min-w-0 flex-col gap-4 @xl:col-span-2 @5xl:order-2 @5xl:col-span-1">
          <section className="flex flex-col overflow-hidden rounded-[20px] bg-panel @3xl:@max-5xl:flex-row @3xl:@max-5xl:items-center" data-testid="overview-hero">
            <div className="p-6 pb-0 @3xl:@max-5xl:w-[42%] @3xl:@max-5xl:shrink-0 @3xl:@max-5xl:pb-6 @6xl:p-8 @6xl:pb-0">
              <h1 className="text-[2.5rem] leading-[1.08] tracking-[-0.03em] @xl:text-5xl @3xl:text-[2.5rem] @6xl:text-5xl">
                <span className="block">{trx("{spent} spent.", { spent: whole(d.spent) })}</span>
                {over != null && Math.abs(over) >= 1 && (
                  <span className={cn("block", over > 0 ? "text-coral" : "text-accent-green")}>
                    {over > 0 ? tr("{amount} over usual.", { amount: whole(over) }) : tr("{amount} under usual.", { amount: whole(over) })}
                  </span>
                )}
                {capped && d.hasBudget && <span className="block">{left >= 0 ? tr("{left} to go.", { left: whole(left) }) : tr("{left} over budget.", { left: whole(left) })}</span>}
              </h1>
              <p className="mt-4 mb-5 max-w-[34em] leading-relaxed text-ink-soft">
                {running ? tr("This is {month} up to today.", { month: name }) : tr("This is {month} {year}.", { month: name, year: ref.getUTCFullYear() })}{" "}
                {d.toReviewCount > 0 && (
                  <Link href="/transactions?filter=review" className="text-ink-soft underline underline-offset-4">
                    {trn("{n} purchase still needs a category.", "{n} purchases still need a category.", d.toReviewCount, { n: d.toReviewCount })}
                  </Link>
                )}{" "}
                {missed > 0 && (
                  <Link href="/recurring?status=missed" className="text-ink-soft underline underline-offset-4">
                    {trn("{n} bill has not shown up yet.", "{n} bills have not shown up yet.", missed, { n: missed })}
                  </Link>
                )}{" "}
                {oddText && (
                  <Link href={`/transactions?${query}`} className="text-ink-soft underline underline-offset-4">
                    {oddText}
                  </Link>
                )}{" "}
                {capped && !d.hasBudget && (
                  <Link href="/budgets" className="text-ink-soft underline underline-offset-4">
                    {tr("Set a budget to see what is left.")}
                  </Link>
                )}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <Link href="/transactions" className="btn-primary text-sm hover:no-underline">{tr("Add or import")}</Link>
                <MonthPicker value={month} basePath="/dashboard" extraQuery={`scope=${encodeURIComponent(scope)}`} />
              </div>
            </div>
            <figure className="home-picture relative mt-auto aspect-[1.355] @3xl:@max-5xl:mt-0 @3xl:@max-5xl:flex-1">
              <Image src="/home.webp" alt={tr("A small home: a kitchen with a grocery bag, a table with a lamp above it, and the front door with its key")} fill priority unoptimized className="object-cover" />
              {pins.map((p) => (
                <span key={p.name} className="pin" style={{ left: p.left, top: p.top }}>
                  {p.name} <b>{whole(p.amount)}</b>
                </span>
              ))}
            </figure>
          </section>
          <Card title={tr("Month by month")} href="/reports" link={tr("Reports")} className="flex grow flex-col">
            <MonthBars data={trend.map((t) => ({ month: t.monthRef, label: t.label, value: t.expense }))} current={month} scope={scope} />
          </Card>
        </div>
        <div className="flex min-w-0 flex-col gap-4 @5xl:order-1">
          <Card title={tr("Where it went")} href={`/budgets?${query}&scope=${encodeURIComponent(scope)}`} link={tr("Budgets")}>
            {shown.length === 0 ? <p className="text-sm text-ink-muted">{trx("Nothing spent in {ref}.", { ref: monthLabel(ref) })}</p> : <CategoryBars list={shown} />}
            {Math.abs(rest) >= 0.5 && (
              <p className="mt-2 flex justify-between text-sm text-ink-muted">
                <span>{tr("{n} smaller", { n: spend.length - 7 })}</span>
                <span className="tabular-nums">{whole(rounded[shown.length])}</span>
              </p>
            )}
          </Card>
          <Card title={tr("Your goals")} href="/goals" link={tr("Goals")}>
            {goals.filter((g) => !g.archived).length === 0 ? (
              <p className="text-sm text-ink-muted">{tr("No goals yet. Add one to track it here.")}</p>
            ) : (
              <ul className="space-y-4">
                {goals.filter((g) => !g.archived).slice(0, 3).map((g) => (
                  <li key={g.id}>
                    <p className="mb-1.5 flex flex-wrap justify-between gap-x-3">
                      <span>{g.name}</span>
                      <span className="tabular-nums">
                        <b className="font-semibold">{g.current == null ? "—" : whole(g.current)}</b> <span className="text-ink-muted">{trx("of {target}", { target: whole(g.target) })}</span>
                      </span>
                    </p>
                    <span className="track" aria-hidden><i style={{ width: `${Math.min(100, Math.max(0, (g.pct ?? 0) * 100))}%` }} /></span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {balances.length > 0 && (
            <Card title={tr("Accounts")} href="/accounts" link={tr("All accounts")}>
              <ul className="rows">
                {balances.slice(0, 5).map((b) => (
                  <li key={b.accountId}>
                    <span>
                      {b.name}
                      {b.asOf && <small>{trx("on {asOf}", { asOf: formatDate(b.asOf) })}</small>}
                    </span>
                    <b>{b.eur == null ? tr("no balance") : formatMoney(b.eur, true)}</b>
                  </li>
                ))}
              </ul>
              {balances.length > 5 && <Link href="/balances" className="mt-1 inline-block text-sm card-link underline underline-offset-4">{trx("{balances} more", { balances: balances.length - 5 })}</Link>}
            </Card>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-4 @5xl:order-3">
          <Card title={tr("Coming up")} href="/recurring" link={tr("Recurring")} className="card-hot">
            {ahead.length + late === 0 ? (
              <p className="text-sm">{tr("No bills entered yet. Rent, electricity and subscriptions go here.")}</p>
            ) : (
              <ul className="rows">
                {ahead.slice(0, late ? 4 : 5).map((u) => (
                  <li key={u.id}>
                    <span title={u.merchant}>
                      {readableMerchant(u.merchant)}
                      <small>{u.daysUntil === 0 ? tr("today") : u.daysUntil === 1 ? tr("tomorrow") : formatDate(u.nextDate)}</small>
                    </span>
                    <b>{u.type === "INCOME" ? "+" : ""}{formatAmount(u.amount, u.currency)}</b>
                  </li>
                ))}
                {late > 0 && (
                  <li>
                    <Link href="/recurring" className="card-link underline underline-offset-4">
                      {trn("{n} earlier one is not booked yet", "{n} earlier ones are not booked yet", late, { n: late })}
                    </Link>
                  </li>
                )}
              </ul>
            )}
          </Card>
          <Card title={tr("Latest")} href="/transactions" link={tr("Transactions")}>
            <ul className="rows">
              {d.recent.slice(0, 5).map((t) => (
                <li key={t.id}>
                  <span title={t.merchant}>
                    {readableMerchant(t.merchant)}
                    <small>
                      {formatDate(t.date)} ·{" "}
                      {t.categoryName ?? (
                        <Link href="/transactions?filter=review" className="font-semibold text-coral">{tr("choose a category")}</Link>
                      )}
                    </small>
                  </span>
                  <b className={t.type === "INCOME" ? "text-accent-green" : undefined}>{t.type === "INCOME" ? "+" : ""}{formatAmount(t.amount, t.currency)}</b>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Card({ title, href, link, className, children }: { title: string; href: string; link: string; className?: string; children: React.ReactNode }) {
  return (
    <section className={cn("card min-w-0 p-5 @6xl:p-6", className)}>
      <div className="mb-3.5 flex items-baseline justify-between gap-3">
        <h2 className="text-[17px] font-semibold">{title}</h2>
        <Link href={href} className="text-sm underline underline-offset-4 card-link">{link}</Link>
      </div>
      {children}
    </section>
  );
}

/** One bar per category. The scale ends at the biggest amount or budget, except when one cost (the rent) dwarfs the rest. */
function CategoryBars({ list }: { list: (CategorySlice & { rounded: number })[] }) {
  const tops = list.map((c) => Math.max(c.spent, c.budget ?? 0)).sort((a, b) => b - a);
  const max = tops.length > 2 && tops[0] > 2 * tops[1] ? tops[1] : tops[0] || 1;
  const w = (n: number) => `${Math.min(100, Math.max(0, (n / max) * 100))}%`;
  return (
    <ul>
      {list.map((c) => {
        const over = c.budget != null && c.budget > 0 && c.spent > c.budget + 0.5;
        return (
          <li key={c.id} className="grid grid-cols-[minmax(0,6.6rem)_1fr_auto] items-center gap-3 py-2 text-[15px]">
            <span className="min-w-0 leading-tight">
              <span className="block truncate">{c.name}</span>
              {c.budget != null && c.budget > 0 && <small className={cn("text-xs", over ? "font-semibold text-coral" : "text-ink-muted")}>{over ? tr("over by {amount}", { amount: whole(c.spent - c.budget) }) : tr("of {budget}", { budget: whole(c.budget) })}</small>}
            </span>
            <span className="track" title={c.budget ? tr("{category}: {spent} of {budget} budget", { category: c.name, spent: formatMoney(c.spent), budget: formatMoney(c.budget) }) : `${c.name}: ${formatMoney(c.spent)}`}>
              <i className={over ? "over" : undefined} style={{ width: w(c.spent) }} />
              {c.budget != null && c.budget > 0 && c.budget <= max && <u style={{ left: `calc(${w(c.budget)} - 2px)` }} />}
            </span>
            <span className="min-w-[3.6rem] text-right font-semibold tabular-nums">{c.spent < 0 ? "+" : ""}{whole(c.rounded)}</span>
          </li>
        );
      })}
    </ul>
  );
}

function FirstSteps() {
  return (
    <section className="grid items-center gap-10 @4xl:grid-cols-[1fr_1.28fr]">
      <div>
        <h1>{tr("Where your money goes")}</h1>
        <ol className="mt-5 mb-6 list-decimal space-y-2 pl-5 text-lg text-ink-muted">
          <li>{tr("Download your transactions from your bank as a CSV file.")}</li>
          <li>{tr("Import the file. The app finds the columns by itself.")}</li>
          <li>{tr("Give the purchases a category. The app remembers it for next time.")}</li>
        </ol>
        <Link href="/transactions" className="btn-primary hover:no-underline">{tr("Import or add")}</Link>
      </div>
      <figure className="relative aspect-[1.355] overflow-hidden rounded-[20px] bg-panel">
        <Image src="/home.webp" alt="" fill priority unoptimized className="object-cover" />
      </figure>
    </section>
  );
}
