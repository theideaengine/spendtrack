/**
 * Account balances — pure, so it is testable without a database. A balance is the figure a bank printed, or one the user
 * typed in. It is never added up from transactions: imported rows have no opening balance.
 */

/** An as-of older than this many days is shown as stale. */
export const STALE_DAYS = 35;

export type BalanceState = "missing" | "stale" | "fresh";
export type BalanceOrigin = "STATEMENT" | "MANUAL";

const DAY = 86_400_000;
const isoMs = (iso: string) => Date.parse(iso + "T00:00:00Z");

/** Whole days from `asOf` to `today` (both YYYY-MM-DD). */
export function ageDays(asOf: string, today: string): number {
  return Math.round((isoMs(today) - isoMs(asOf)) / DAY);
}

export function balanceState(asOf: string | null, today: string, staleDays: number = STALE_DAYS): BalanceState {
  if (!asOf) return "missing";
  return ageDays(asOf, today) > staleDays ? "stale" : "fresh";
}

/** The newest row per account (by as-of date). */
export function latestByAccount<T extends { accountId: string; asOf: string }>(rows: T[]): Map<string, T> {
  const out = new Map<string, T>();
  for (const r of rows) {
    const cur = out.get(r.accountId);
    if (!cur || r.asOf > cur.asOf) out.set(r.accountId, r);
  }
  return out;
}
