/**
 * Car maths, kept out of the component so it can be tested.
 *
 * The one rule this file exists to hold: a vehicle's outgoings are REAL
 * transaction rows tagged with `vehicleId`. There is no separate cost table, so
 * nothing here can double-count the money — but two things still need care:
 *
 *  1. **Sign.** An INCOME row tagged to the car is a refund, a reversal or a
 *     cancelled pre-auth (a fuel station hold and its reversal, say). It must SUBTRACT, or
 *     a reversed charge shows up as money spent twice over.
 *  2. **Capital vs running.** The purchase is capitalised — it sits in a
 *     category flagged `excludeFromTotals`, so it is deliberately outside every
 *     spending figure in the app. Adding it to the running costs would make
 *     "what this car costs me a month" meaningless. They are reported apart and
 *     never summed into one headline without saying so.
 */

import { toMain } from "./currency";
import { tr } from "./i18n";

export interface VehicleCharge {
  id: string;
  merchant: string;
  date: string; // YYYY-MM-DD
  amount: number; // always positive; sign comes from `type`
  currency: string;
  type: "EXPENSE" | "INCOME";
  account: string | null;
  category: string | null;
  /** The charge's category is flagged out of the app's spending totals. */
  capitalised: boolean;
}

/** ≈EUR, signed: an expense is positive, a refund/reversal negative. */
export function signedEur(c: VehicleCharge): number {
  const eur = toMain(c.amount, c.currency);
  return c.type === "INCOME" ? -eur : eur;
}

function sum(charges: VehicleCharge[]): number {
  return charges.reduce((s, c) => s + signedEur(c), 0);
}

export interface CategoryTotal {
  category: string;
  total: number;
  count: number;
}

/**
 * Running costs grouped by the category the charge already carries — no second
 * taxonomy to keep in step with the first. Biggest first; a group that nets to
 * zero (a charge and its reversal) is kept, because "this happened and came
 * back" is information.
 */
export function byCategory(charges: VehicleCharge[]): CategoryTotal[] {
  const groups = new Map<string, CategoryTotal>();
  for (const c of charges) {
    const key = c.category ?? tr("Uncategorised");
    const g = groups.get(key) ?? { category: key, total: 0, count: 0 };
    g.total += signedEur(c);
    g.count += 1;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.total - a.total);
}

/** Total per calendar month, oldest first — the running-cost trend. */
export function byMonth(charges: VehicleCharge[]): { month: string; total: number }[] {
  const months = new Map<string, number>();
  for (const c of charges) {
    const key = c.date.slice(0, 7); // YYYY-MM
    months.set(key, (months.get(key) ?? 0) + signedEur(c));
  }
  return [...months.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, total]) => ({ month, total }));
}

/**
 * Whole months between two YYYY-MM-DD dates, floored at 1.
 *
 * Month INDEX arithmetic, not a day count: "owned since 17 March, it is now
 * 20 September" is 6 months, and dividing by a 187-day count / 67.99 would
 * quietly drift. Floored at 1 so a car bought this week never divides the
 * running costs by zero.
 */
export function monthsOwned(from: string | null, today: string): number {
  if (!from) return 1;
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  if (!fy || !ty) return 1;
  let months = (ty - fy) * 12 + (tm - fm);
  if (td < fd) months -= 1; // the current month has not completed yet
  return Math.max(1, months);
}

export interface VehicleSummary {
  /** The purchase and anything else capitalised — outside the app's spending totals. */
  capital: number;
  /** Everything else: insurance, fuel, servicing, parking. In the spending totals. */
  running: number;
  /** capital + running. Only ever shown with both halves named beside it. */
  allIn: number;
  monthsOwned: number;
  /** Calendar months from the first running charge to today: what the running costs really cover. */
  monthsCharged: number;
  /** Running costs per month charged. The purchase is deliberately not in here. */
  runningPerMonth: number;
  capitalCharges: VehicleCharge[];
  runningCharges: VehicleCharge[];
  categories: CategoryTotal[];
  months: { month: string; total: number }[];
}

/** The last day a car's months are counted to: its sale, or today while it is owned. */
export function countUntil(vehicles: { status: string; soldDate: string | null }[], today: string): string {
  const sold = vehicles.map((v) => (v.status === "SOLD" ? v.soldDate : null));
  if (sold.length === 0 || sold.some((d) => !d)) return today;
  return (sold as string[]).sort().at(-1)!;
}

export function summariseVehicle(
  charges: VehicleCharge[],
  purchaseDate: string | null,
  today: string,
): VehicleSummary {
  const capitalCharges = charges.filter((c) => c.capitalised);
  const runningCharges = charges.filter((c) => !c.capitalised);
  const capital = sum(capitalCharges);
  const running = sum(runningCharges);
  const owned = monthsOwned(purchaseDate, today);
  // Statements often start long after the purchase: dividing by the months owned would understate the cost.
  const first = runningCharges.map((c) => c.date).sort()[0] ?? today;
  const monthsCharged = Math.max(1, (Number(today.slice(0, 4)) - Number(first.slice(0, 4))) * 12 + Number(today.slice(5, 7)) - Number(first.slice(5, 7)) + 1);

  return {
    capital,
    running,
    allIn: capital + running,
    monthsOwned: owned,
    monthsCharged,
    runningPerMonth: running / monthsCharged,
    capitalCharges,
    runningCharges,
    categories: byCategory(runningCharges),
    months: byMonth(runningCharges),
  };
}

/**
 * Days until a renewal date — insurance, road tax, MOT. Negative = already
 * lapsed, which is the case worth shouting about.
 */
export function daysUntil(date: string | null, today: string): number | null {
  if (!date) return null;
  const then = Date.parse(date + "T00:00:00Z");
  const now = Date.parse(today + "T00:00:00Z");
  if (Number.isNaN(then) || Number.isNaN(now)) return null;
  return Math.round((then - now) / 86_400_000);
}
