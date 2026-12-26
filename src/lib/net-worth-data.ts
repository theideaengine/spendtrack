/** Loads what `computeNetWorth` needs for one month and stores snapshots. The maths is in net-worth.ts. */
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { mainCurrency, storedInMain, toMain } from "./currency";
import { ensureFxRates } from "./fx";
import { dec } from "./utils";
import {
  computeNetWorth,
  lastCompleteMonth,
  monthEndOf,
  monthStartOf,
  type NetWorthResult,
  type NwItem,
} from "./net-worth";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const at = (s: string) => new Date(`${s}T00:00:00Z`);

/**
 * Net worth for the month containing `monthIso`. For the running month the
 * cut-off is today (a figure "as of now"); for a past month it is the month end.
 */
export async function computeNetWorthFor(userId: string, monthIso: string, now: Date = new Date()): Promise<NetWorthResult> {
  await ensureFxRates();
  const today = iso(now);
  const month = monthStartOf(monthIso);
  const end = monthEndOf(month);
  const cutoff = end < today ? end : today;

  const [accounts, balances, items] = await Promise.all([
    prisma.account.findMany({
      where: { userId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, type: true, isArchived: true },
    }),
    prisma.accountBalance.findMany({
      where: { userId, asOf: { lte: at(cutoff) } },
      select: { accountId: true, asOf: true, balance: true, currency: true },
    }),
    prisma.netWorthItem.findMany({
      where: { userId, asOf: { lte: at(cutoff) } },
      select: { id: true, kind: true, name: true, amount: true, currency: true, asOf: true },
    }),
  ]);

  const withBalance = new Set(balances.map((b) => b.accountId));
  // An archived account still counts in a month it had a balance; without one it is gone, not missing.
  const live = accounts.filter((a) => !a.isArchived || withBalance.has(a.id));

  const nwItems: NwItem[] = items.map((i) => ({
    id: i.id,
    kind: i.kind,
    name: i.name,
    eur: toMain(dec(i.amount), i.currency, i.asOf),
    asOf: iso(i.asOf),
  }));

  return computeNetWorth({
    month,
    accounts: live.map((a) => ({ id: a.id, name: a.name, type: a.type })),
    balances: balances.map((b) => ({ accountId: b.accountId, asOf: iso(b.asOf), eur: toMain(dec(b.balance), b.currency, b.asOf) })),
    items: nwItems,
  });
}

/** Compute and store (replace) the snapshot of one month. */
export async function snapshotMonth(userId: string, monthIso: string, now: Date = new Date()): Promise<NetWorthResult> {
  const r = await computeNetWorthFor(userId, monthIso, now);
  const data = {
    cash: r.cash,
    cards: r.cards,
    investments: r.investments,
    assets: r.assets,
    liabilities: r.liabilities,
    net: r.net,
    detail: r.detail as unknown as Prisma.InputJsonValue,
    estimated: r.estimated,
    currency: mainCurrency(),
  };
  await prisma.netWorthSnapshot.upsert({
    where: { userId_month: { userId, month: at(r.month) } },
    create: { userId, month: at(r.month), ...data },
    update: data,
  });
  return r;
}

/** The last complete month is snapshotted once, the first time the page is opened after it ends. */
export async function ensureLastCompleteSnapshot(userId: string, now: Date = new Date()): Promise<boolean> {
  const month = lastCompleteMonth(iso(now));
  const exists = await prisma.netWorthSnapshot.findUnique({
    where: { userId_month: { userId, month: at(month) } },
    select: { id: true },
  });
  if (exists) return false;
  await snapshotMonth(userId, month, now);
  return true;
}

export interface SnapshotRow {
  month: string;
  cash: number;
  cards: number;
  investments: number;
  assets: number;
  liabilities: number;
  net: number;
  estimated: boolean;
  updatedAt: string;
}

export async function listSnapshots(userId: string): Promise<SnapshotRow[]> {
  await ensureFxRates();
  const rows = await prisma.netWorthSnapshot.findMany({
    where: { userId },
    orderBy: { month: "asc" },
    select: { month: true, cash: true, cards: true, investments: true, assets: true, liabilities: true, net: true, estimated: true, updatedAt: true, currency: true },
  });
  return rows.map((s) => {
    // Converted at the rate of the month's own end, so an old month does not move with today's rate.
    const end = monthEndOf(iso(s.month));
    const main = (v: { toString(): string }) => storedInMain(v, s.currency, end)!;
    return {
      month: iso(s.month),
      cash: main(s.cash),
      cards: main(s.cards),
      investments: main(s.investments),
      assets: main(s.assets),
      liabilities: main(s.liabilities),
      net: main(s.net),
      estimated: s.estimated,
      updatedAt: s.updatedAt.toISOString(),
    };
  });
}
