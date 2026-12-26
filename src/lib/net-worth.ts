/**
 * Net worth — pure maths (no database), so it is testable. For a month (its last day = the cut-off):
 *   cash         each account's latest balance on or before that day (≈ main currency at its own date). No balance = missing.
 *   investments  the same for accounts of type INVESTMENT.
 *   cards        what is owed: every negative balance (a card, an overdrawn account) as a positive amount.
 *   assets       the CAR and ASSET items; liabilities = cards + LIABILITY items.
 *   net          cash + investments + assets − liabilities.
 */
import { STALE_DAYS } from "./balances";
import { mainCurrency } from "./currency";
import { tr } from "./i18n";

export type NetWorthItemKind = "CAR" | "ASSET" | "LIABILITY";

export interface NwAccount {
  id: string;
  name: string;
  type: string; // AccountType
}

export interface NwBalance {
  accountId: string;
  asOf: string; // YYYY-MM-DD
  /** ≈ main currency at its as-of. Negative = owed (cards). */
  eur: number;
}

export interface NwItem {
  id: string;
  kind: NetWorthItemKind;
  name: string;
  /** ≈ main currency, positive. */
  eur: number;
  asOf: string;
}

export interface NetWorthLine {
  accountId: string;
  name: string;
  eur: number | null;
  asOf: string | null;
  state: "ok" | "stale" | "missing";
}

export interface NetWorthDetail {
  lines: NetWorthLine[];
  items: { id: string; kind: NetWorthItemKind; name: string; eur: number }[];
}

export interface NetWorthResult {
  month: string; // YYYY-MM-01
  cash: number;
  cards: number;
  investments: number;
  assets: number;
  liabilities: number;
  net: number;
  /** A balance is missing or old. */
  estimated: boolean;
  detail: NetWorthDetail;
}

const DAY = 86_400_000;
const toDay = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Last day of the month that `monthIso` (any day in it) falls in, YYYY-MM-DD. */
export function monthEndOf(monthIso: string): string {
  const d = new Date(toDay(monthIso));
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
}

export function monthStartOf(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

/** The last COMPLETE month before `today`, as YYYY-MM-01. */
export function lastCompleteMonth(today: string): string {
  const d = new Date(toDay(today));
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
}

/** The latest balance per account with as-of ≤ `cutoff`. */
export function balancesAsOf(balances: NwBalance[], cutoff: string): Map<string, NwBalance> {
  const out = new Map<string, NwBalance>();
  for (const b of balances) {
    if (b.asOf > cutoff) continue;
    const cur = out.get(b.accountId);
    if (!cur || b.asOf > cur.asOf) out.set(b.accountId, b);
  }
  return out;
}

export function computeNetWorth(input: {
  month: string; // any day in the month
  accounts: NwAccount[];
  balances: NwBalance[];
  items: NwItem[];
}): NetWorthResult {
  const month = monthStartOf(input.month);
  const end = monthEndOf(month);
  const latest = balancesAsOf(input.balances, end);

  let cash = 0;
  let cards = 0;
  let investments = 0;
  let estimated = false;
  const lines: NetWorthLine[] = [];
  for (const a of input.accounts) {
    const b = latest.get(a.id);
    if (!b) {
      lines.push({ accountId: a.id, name: a.name, eur: null, asOf: null, state: "missing" });
      estimated = true;
      continue;
    }
    const stale = (toDay(end) - toDay(b.asOf)) / DAY > STALE_DAYS;
    if (stale) estimated = true;
    if (b.eur < 0) cards += -b.eur;
    else if (a.type === "INVESTMENT") investments += b.eur;
    else cash += b.eur;
    lines.push({ accountId: a.id, name: a.name, eur: round2(b.eur), asOf: b.asOf, state: stale ? "stale" : "ok" });
  }

  const items = input.items.filter((i) => i.asOf <= end);
  const assets = items.filter((i) => i.kind !== "LIABILITY").reduce((s, i) => s + i.eur, 0);
  const otherDebt = items.filter((i) => i.kind === "LIABILITY").reduce((s, i) => s + i.eur, 0);
  const liabilities = cards + otherDebt;

  const net = round2(cash + investments + assets - liabilities);
  return {
    month,
    cash: round2(cash),
    cards: round2(cards),
    investments: round2(investments),
    assets: round2(assets),
    liabilities: round2(liabilities),
    net,
    estimated,
    detail: {
      lines,
      items: items.map((i) => ({ id: i.id, kind: i.kind, name: i.name, eur: round2(i.eur) })),
    },
  };
}

/** Snapshots → CSV rows (header first). */
export function netWorthCsvRows(
  snaps: { month: string; cash: number; cards: number; investments: number; assets: number; liabilities: number; net: number; estimated: boolean }[],
): (string | number | null)[][] {
  return [
    [tr("Month"), ...[tr("Cash"), tr("Cards owed"), tr("Investments"), tr("Assets"), tr("Liabilities"), tr("Net worth")].map((name) => `${name} (${mainCurrency()})`), tr("Estimated")],
    ...snaps.map((s) => [s.month.slice(0, 7), s.cash, s.cards, s.investments, s.assets, s.liabilities, s.net, s.estimated ? tr("yes") : tr("no")]),
  ];
}
