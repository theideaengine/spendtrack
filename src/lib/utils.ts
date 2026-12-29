import { mainCurrency } from "./currency";
import { locale } from "./i18n";
import { moneyLocale } from "./labels";

/** Tailwind-friendly className joiner. */
export function cn(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

const mainCache = new Map<string, Intl.NumberFormat>();

/**
 * Format a total in the main currency. Pass `whole` to drop the cents. Without it the currency's own number of
 * decimals is used (2 for EUR, none for JPY).
 */
export function formatMoney(amount: number, whole = false): string {
  const currency = mainCurrency();
  const lang = moneyLocale(currency);
  const key = `${lang}:${currency}:${whole}`;
  let fmt = mainCache.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat(lang, {
      style: "currency",
      currency,
      ...(whole ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : {}),
    });
    mainCache.set(key, fmt);
  }
  return fmt.format(amount);
}

const fmtCache = new Map<string, Intl.NumberFormat>();

/** Format an amount in its native currency, e.g. £03.27, лв.30,00, ₱500. */
export function formatAmount(
  amount: number,
  currency = "EUR",
  whole = false,
): string {
  const lang = moneyLocale(currency);
  const key = `${lang}:${currency}:${whole}`;
  let fmt = fmtCache.get(key);
  if (!fmt) {
    const digits = { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 };
    try {
      fmt = new Intl.NumberFormat(lang, { style: "currency", currency, ...digits });
    } catch {
      fmt = new Intl.NumberFormat(lang, { style: "currency", currency: "EUR", ...digits }); // unknown code → EUR fallback
    }
    fmtCache.set(key, fmt);
  }
  return fmt.format(amount);
}

/** Convert a Prisma Decimal (or null) to a plain number. */
export function dec(value: { toString(): string } | null | undefined): number {
  if (value == null) return 0;
  return Number(value.toString());
}

export function formatDate(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  // Stored dates are UTC midnight: in local time they are the day before for everyone west of Greenwich.
  return d.toLocaleDateString(locale(), {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatDateShort(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString(locale(), { day: "2-digit", month: "short", timeZone: "UTC" });
}

/** First instant of the month containing `ref` (UTC, midnight). */
export function monthStart(ref: Date = new Date()): Date {
  return new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), 1));
}

/** First instant of the month AFTER the one containing `ref` (exclusive end). */
export function nextMonthStart(ref: Date = new Date()): Date {
  return new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() + 1, 1));
}

export function addMonthsUTC(ref: Date, months: number): Date {
  return new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() + months, 1));
}

/** How many of the `months` months from `start` are over: the running month is not a full one. */
export function fullMonths(start: Date, months: number, now: Date = new Date()): number {
  const before = (now.getUTCFullYear() - start.getUTCFullYear()) * 12 + now.getUTCMonth() - start.getUTCMonth();
  return Math.max(0, Math.min(months, before));
}

export function daysInMonth(ref: Date = new Date()): number {
  return new Date(
    Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() + 1, 0),
  ).getUTCDate();
}

/** "June 2026" */
export function monthLabel(ref: Date = new Date()): string {
  return ref.toLocaleDateString(locale(), {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * The day of month to step from: the rule's own day when its stored date is that day, or a short month's
 * stand-in for it. A date that was since moved by hand says the day itself.
 */
export function billDay(date: Date, anchorDay?: number | null): number {
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  return anchorDay && date.getUTCDate() === Math.min(anchorDay, lastDay) ? anchorDay : date.getUTCDate();
}

/**
 * For a rule without its own day. The day of month a bill falls on, when `date` is a month end that may only be a short month's stand-in
 * (28 Feb for a bill on the 31st). `earlier` = the dates the rule was booked on before, in any order.
 */
export function anchorDayOf(date: Date, earlier: Date[]): number {
  const isMonthEnd = (d: Date) => new Date(d.getTime() + 86_400_000).getUTCDate() === 1;
  const day = date.getUTCDate();
  if (day === 31 || !isMonthEnd(date)) return day;
  // The day most earlier bookings show, leaving out those cut short themselves; one bank-shifted
  // booking does not outvote the others. A tie goes to the newer one.
  const count = new Map<number, number>();
  for (const d of [...earlier].sort((a, b) => b.getTime() - a.getTime())) {
    if (d < date && (d.getUTCDate() === 31 || !isMonthEnd(d))) count.set(d.getUTCDate(), (count.get(d.getUTCDate()) ?? 0) + 1);
  }
  const known = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  return known && known > day ? known : day;
}

/**
 * Advance a date by one cadence step (used to roll a recurring rule forward).
 *
 * Month steps go by month INDEX with the day clamped to the target month's
 * length — `setUTCMonth(+1)` on the 31st overflows (31 Jan → 3 Mar skips
 * February outright, 31 Aug → 1 Oct and the rule then sits on the 1st for good).
 * Same rule as `occurrenceMonths` in finance.ts. `anchorDay` lets a caller that
 * knows the rule's intended day-of-month restore it after a short month
 * (28 Feb → 31 Mar); without it the clamped day carries forward.
 */
export function advanceByCadence(
  date: Date,
  cadence: "WEEKLY" | "MONTHLY" | "QUARTERLY" | "YEARLY",
  anchorDay?: number,
): Date {
  if (cadence === "WEEKLY") {
    const d = new Date(date);
    d.setUTCDate(d.getUTCDate() + 7);
    return d;
  }
  const step = cadence === "MONTHLY" ? 1 : cadence === "QUARTERLY" ? 3 : 12;
  const monthIdx = date.getUTCFullYear() * 12 + date.getUTCMonth() + step;
  const y = Math.floor(monthIdx / 12);
  const m = monthIdx % 12;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const day = Math.min(anchorDay ?? date.getUTCDate(), lastDay);
  return new Date(
    Date.UTC(
      y,
      m,
      day,
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
      date.getUTCMilliseconds(),
    ),
  );
}

/** A pleasant default palette for new categories (cycled by index). */
export const CATEGORY_COLORS = [
  "#6ee0c4",
  "#06b6d4",
  "#7c3aed",
  "#f59e0b",
  "#ef4444",
  "#ec4899",
  "#3b82f6",
  "#6ee0c4",
  "#a78bfa",
  "#14b8a6",
  "#ffa88c",
  "#22d3ee",
];
