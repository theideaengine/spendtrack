/**
 * Loaders shared by several pages (accounts, balances, recurring, receipts). They only read and shape rows; the maths is
 * in the pure modules they call, so it can be tested without a database.
 */
import { prisma } from "./prisma";
import { toMain } from "./currency";
import { ensureFxRates } from "./fx";
import { dec } from "./utils";
import type { ForecastAccount } from "./forecast";
import { buildReceiptRows, receiptTotals, type ReceiptRow, type ReceiptTripLine, type ReceiptTxn } from "./receipts";
import { ruleStatuses, type RuleStatus, type StatusRule, type StatusTxn } from "./recurring-status";
import { tr } from "./i18n";

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Every account with its latest statement balance rolled forward by the rows imported since. */
export async function getForecastAccounts(userId: string): Promise<ForecastAccount[]> {
  await ensureFxRates();
  const [accounts, balances, txns] = await Promise.all([
    prisma.account.findMany({
      where: { userId, isArchived: false },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, company: true, color: true },
    }),
    prisma.accountBalance.findMany({
      where: { userId },
      orderBy: { asOf: "desc" },
      select: { accountId: true, asOf: true, balance: true, currency: true },
    }),
    prisma.transaction.findMany({
      where: { userId, accountId: { not: null } },
      select: { id: true, accountId: true, amount: true, currency: true, type: true, date: true },
    }),
  ]);
  const latest = new Map<string, { asOf: string; balance: number; currency: string }>();
  for (const b of balances) {
    if (!latest.has(b.accountId)) latest.set(b.accountId, { asOf: iso(b.asOf), balance: dec(b.balance), currency: b.currency });
  }
  const flow = new Map<string, number>();
  const last = new Map<string, string>();
  for (const t of txns) {
    const a = t.accountId!;
    const d = iso(t.date);
    // Hand-entered placeholders (txn-*) stand in for charges the next statement will
    // bring — they are money, but they are not the edge of the imported data.
    if (!t.id.startsWith("txn-") && (!last.has(a) || d > last.get(a)!)) last.set(a, d);
    const l = latest.get(a);
    if (l && d > l.asOf) {
      const eur = toMain(dec(t.amount), t.currency, t.date);
      flow.set(a, (flow.get(a) ?? 0) + (t.type === "INCOME" ? eur : -eur));
    }
  }
  return accounts.map((a) => ({
    id: a.id,
    name: a.name,
    company: a.company,
    color: a.color,
    latest: latest.get(a.id) ?? null,
    flowSinceEur: flow.get(a.id) ?? 0,
    lastTxnDate: last.get(a.id) ?? null,
  }));
}

/** How far back the status check reads rows: a yearly bill's last occurrence + the ±7-day window. */
const STATUS_LOOKBACK_DAYS = 400;

/**
 * Due / paid / missed per active recurring rule (`ruleStatuses`), keyed by rule id.
 * Reads the rules and the last ~13 months of rows; writes nothing.
 */
export async function getRecurringStatuses(userId: string, today: Date = new Date()): Promise<Record<string, RuleStatus>> {
  const todayIso = iso(today);
  const [rules, rows] = await Promise.all([
    prisma.recurringRule.findMany({
      where: { userId, active: true },
      select: {
        id: true, merchant: true, amount: true, currency: true, type: true, cadence: true,
        nextDate: true, anchorDay: true, endDate: true, active: true, accountId: true,
      },
    }),
    prisma.transaction.findMany({
      where: { userId, date: { gte: new Date(today.getTime() - (STATUS_LOOKBACK_DAYS + 7) * 86_400_000) } },
      select: { date: true, amount: true, currency: true, type: true, accountId: true, recurringId: true },
    }),
  ]);
  const statusRules: StatusRule[] = rules.map((r) => ({
    id: r.id, merchant: r.merchant, amount: dec(r.amount), currency: r.currency, type: r.type,
    cadence: r.cadence, nextDate: iso(r.nextDate), anchorDay: r.anchorDay, endDate: r.endDate ? iso(r.endDate) : null,
    active: r.active, accountId: r.accountId,
  }));
  const statusRows: StatusTxn[] = rows.map((t) => ({
    date: iso(t.date), amount: dec(t.amount), currency: t.currency, type: t.type,
    accountId: t.accountId, recurringId: t.recurringId,
  }));
  return ruleStatuses(statusRules, statusRows, todayIso);
}

export interface BalanceRow {
  accountId: string;
  name: string;
  institution: string | null;
  type: string;
  company: string | null;
  accountCurrency: string;
  /** Non-null = this money is set aside; the text says what for. */
  earmark: string | null;
  /** The latest stored balance; every field below is null when there is none. */
  balanceId: string | null;
  balance: number | null;
  currency: string | null;
  asOf: string | null;
  source: string | null;
  origin: "STATEMENT" | "MANUAL" | null;
  /** ≈EUR of the stored figure at its as-of date — NOT rolled forward. */
  eur: number | null;
  /** How many balances are stored for the account (the latest one counts). */
  stored: number;
}

/** Every account in use, except investments, with its latest stored balance. */
export async function getBalanceRows(userId: string): Promise<BalanceRow[]> {
  await ensureFxRates();
  const [accounts, balances] = await Promise.all([
    prisma.account.findMany({
      where: { userId, isArchived: false, type: { not: "INVESTMENT" } },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, institution: true, type: true, company: true, currency: true, earmark: true },
    }),
    prisma.accountBalance.findMany({
      where: { userId },
      orderBy: { asOf: "desc" },
      select: { id: true, accountId: true, asOf: true, balance: true, currency: true, source: true, origin: true },
    }),
  ]);
  const count = new Map<string, number>();
  for (const b of balances) count.set(b.accountId, (count.get(b.accountId) ?? 0) + 1);
  return accounts.map((a) => {
    const l = balances.find((b) => b.accountId === a.id); // ordered newest first
    return {
      accountId: a.id,
      name: a.name,
      institution: a.institution,
      type: a.type,
      company: a.company,
      accountCurrency: a.currency,
      earmark: a.earmark,
      balanceId: l?.id ?? null,
      balance: l ? dec(l.balance) : null,
      currency: l?.currency ?? null,
      asOf: l ? iso(l.asOf) : null,
      source: l?.source ?? null,
      origin: l?.origin ?? null,
      eur: l ? Math.round(toMain(dec(l.balance), l.currency, l.asOf) * 100) / 100 : null,
      stored: count.get(a.id) ?? 0,
    };
  });
}

export interface ReceiptData {
  rows: ReceiptRow[];
  totals: { missing: number; missingEur: number; covered: number };
}

/**
 * Costs that need a receipt (rules in `receipts.ts`): every expense on a business account outside the excluded
 * categories, and committed cost lines on work trips. `from` limits the window by date (default: everything).
 */
export async function getReceiptRows(userId: string, from?: Date): Promise<ReceiptData> {
  await ensureFxRates();
  const dateWhere = from ? { date: { gte: from } } : {};
  const [txns, lines] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        userId,
        type: "EXPENSE",
        ...dateWhere,
        account: { company: { not: null } },
        NOT: { category: { excludeFromTotals: true } },
      },
      orderBy: { date: "desc" },
      select: {
        id: true, date: true, merchant: true, amount: true, currency: true, accountId: true,
        receiptRef: true,
        account: { select: { name: true, company: true } },
        category: { select: { name: true } },
        _count: { select: { attachments: true } },
      },
    }),
    prisma.tripCost.findMany({
      where: {
        userId,
        status: { not: "PLANNED" },
        amount: { gt: 0 },
        // Somebody else pays a reimbursable line back, so it is not a cost of the business.
        reimbursable: false,
        trip: { kind: "WORK" },
        ...(from ? { OR: [{ date: null }, { date: { gte: from } }] } : {}),
      },
      select: {
        id: true, date: true, label: true, amount: true, currency: true, status: true, receiptUrl: true,
        trip: { select: { name: true } },
      },
    }),
  ]);
  const rt: ReceiptTxn[] = txns.map((t) => ({
    id: t.id,
    date: iso(t.date),
    merchant: t.merchant,
    amount: dec(t.amount),
    amountEur: Math.round(toMain(dec(t.amount), t.currency, t.date) * 100) / 100,
    currency: t.currency,
    account: t.account?.name ?? null,
    accountId: t.accountId,
    category: t.category?.name ?? null,
    reason: t.account?.company ?? tr("Business"),
    receiptRef: t.receiptRef,
    attachments: t._count.attachments,
  }));
  const rl: ReceiptTripLine[] = lines.map((l) => ({
    id: l.id,
    date: l.date ? iso(l.date) : null,
    label: l.label,
    amount: dec(l.amount),
    amountEur: Math.round(toMain(dec(l.amount), l.currency, l.date) * 100) / 100,
    currency: l.currency,
    tripName: l.trip.name,
    status: l.status,
    receiptUrl: l.receiptUrl,
  }));
  const rows = buildReceiptRows(rt, rl);
  return { rows, totals: receiptTotals(rows) };
}
