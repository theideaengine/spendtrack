/**
 * Holiday maths, kept out of the React component so it can be tested.
 *
 * Two different numbers live on a holiday and they must never be added together:
 *
 *   PLANNED  — the `TripCost` lines. What the trip is quoted/expected to cost.
 *              Excluded from every spending total in the app, by design.
 *   CHARGED  — the real `Transaction` rows tagged to the trip via `tripId`.
 *              These ARE the spending totals; tagging only labels them.
 *
 * Summing both is the double count the whole design exists to avoid: the same
 * hotel would appear once as a plan and once as the card charge that paid it.
 */
import { toMain } from "./currency";

export interface CostLike {
  amount: number;
  currency: string;
  status: string;
  kind: string;
}

export interface ChargeLike {
  amount: number;
  currency: string;
  /** INCOME = a refund of a trip cost; it subtracts. Missing = EXPENSE. */
  type?: "EXPENSE" | "INCOME";
}

/** A cost line whose money has actually left, per its own status. */
export const costIsPaid = (c: CostLike) =>
  c.status === "PAID" || c.status === "REIMBURSED";

export function eurTotal(items: { amount: number; currency: string }[]): number {
  return items.reduce((s, i) => s + toMain(i.amount, i.currency), 0);
}

export function plannedEur(costs: CostLike[]): number {
  return eurTotal(costs);
}

export function plannedPaidEur(costs: CostLike[]): number {
  return eurTotal(costs.filter(costIsPaid));
}

/**
 * A refund linked to the trip (an INCOME row, e.g. Trip.com giving an amount back) SUBTRACTS. Until
 * it was added, which overstated the trip cost.
 */
export function chargedEur(charges: ChargeLike[]): number {
  return charges.reduce((s, c) => s + (c.type === "INCOME" ? -1 : 1) * toMain(c.amount, c.currency), 0);
}

/**
 * What the trip costs ALL IN: every real charge linked to it, plus the
 * planned lines not paid yet (a booking still to be charged, parking paid on the day). A paid planned line
 * is already one of the charges, so it is not added twice.
 */
export function allCostsEur(costs: CostLike[], charges: ChargeLike[]): number {
  return chargedEur(charges) + eurTotal(costs.filter((c) => !costIsPaid(c)));
}

/** Split a total across the people the trip is paid for. */
export function perPerson(total: number, travellers: number): number {
  return travellers > 0 ? total / travellers : total;
}

/** Whole days between two YYYY-MM-DD strings (UTC, so no DST drift). */
export function daysBetween(from: string, to: string): number {
  const a = Date.parse(from + "T00:00:00Z");
  const b = Date.parse(to + "T00:00:00Z");
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

/** Nights the dates imply — 21 → 25 Oct is 4 nights, not 5 days. */
export function nightsBetween(
  start: string | null,
  end: string | null,
): number | null {
  if (!start || !end) return null;
  const n = daysBetween(start, end);
  return n > 0 ? n : null;
}

export interface BudgetState {
  /** Spend as a share of budget, clamped to 100 for bar width. */
  pct: number;
  over: boolean;
  /** Always positive: how much is left, or how much it is over by. */
  delta: number;
}

export function budgetState(
  total: number,
  budget: number | null,
): BudgetState | null {
  if (budget == null || budget <= 0) return null;
  return {
    pct: Math.min(100, (total / budget) * 100),
    over: total > budget,
    delta: Math.abs(budget - total),
  };
}

/** Cost split by kind, biggest first, for the stacked bar. */
export function kindBreakdown(costs: CostLike[]) {
  const total = plannedEur(costs);
  if (total <= 0) return [];
  const byKind = new Map<string, number>();
  for (const c of costs) {
    byKind.set(c.kind, (byKind.get(c.kind) ?? 0) + toMain(c.amount, c.currency));
  }
  return [...byKind.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([kind, amt]) => ({ kind, amt, pct: (amt / total) * 100 }));
}

export interface DatedLike {
  startDate: string | null;
  endDate: string | null;
}

/**
 * Upcoming first (soonest at the top), then finished ones newest-first. A
 * holiday with no end date counts as upcoming — an open plan is not history.
 */
export function splitByTime<T extends DatedLike>(items: T[], today: string) {
  const upcoming = items
    .filter((h) => !h.endDate || h.endDate >= today)
    .sort((a, b) =>
      (a.startDate ?? "9999-99-99").localeCompare(b.startDate ?? "9999-99-99"),
    );
  const past = items
    .filter((h) => h.endDate && h.endDate < today)
    .sort((a, b) => (b.startDate ?? "").localeCompare(a.startDate ?? ""));
  return { upcoming, past };
}

/** Days until the next holiday that has not started yet, or null. */
export function daysToNext<T extends DatedLike>(
  upcoming: T[],
  today: string,
): { trip: T; days: number } | null {
  const next = upcoming.find((h) => h.startDate && h.startDate >= today);
  if (!next?.startDate) return null;
  return { trip: next, days: daysBetween(today, next.startDate) };
}

/**
 * Should linking this charge also move it into the holiday's month?
 * A cost belongs to the month of the trip, not the month of the
 * charge. Only worth offering when the two months actually differ.
 */
export function suggestsAccrual(
  chargeDate: string,
  tripStart: string | null,
): boolean {
  if (!tripStart) return false;
  return chargeDate.slice(0, 7) !== tripStart.slice(0, 7);
}
