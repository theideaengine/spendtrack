/**
 * Multi-currency support. Transactions are stored in their native currency;
 * totals convert them into the main currency, through EUR.
 *
 * The table below is only the FALLBACK, used when no rate is stored: `toEur(amount, ccy, date)`
 * takes the ECB fixing for the transaction date when the server has loaded one
 * (fx_rates table, see the block further down and src/lib/fx.ts).
 *
 * Rates are EUR per 1 unit of the currency, all of ONE day: the ECB euro reference rates of
 * 2026-12-28 (https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.xml), inverted.
 * RUB, which the ECB no longer publishes, is the Bank of Russia rate in force on the same day
 * (https://www.cbr.ru/scripts/XML_daily.asp?date_req=28/12/2026).
 * BGN is fixed to EUR at 1.95583, so its rate is exact. AED is not an ECB currency:
 * it is pegged to USD at 3.6725, so its rate is derived from the USD one.
 * To refresh, replace every value with the rates of one newer day and change the date here.
 *
 * 🚨 A code that is NOT in this map has no rate, and nothing may guess one. `toEur` never falls
 * back to 1:1 (a 5,000 TRY row would count as 5,000 EUR): it throws, and every write
 * path (`POST /api/transactions/import`, the import dialog) refuses a row whose
 * currency has no rate. Add the code + rate here first, then import.
 */
export const RATES_TO_EUR: Record<string, number> = {
  EUR: 1,
  BGN: 1 / 1.95583, // fixed
  GBP: 1 / 0.83538,
  USD: 1 / 1.0677,
  CHF: 1 / 0.9237,
  RON: 1 / 5.3487,
  PHP: 1 / 68.815,
  PLN: 1 / 4.443,
  CZK: 1 / 24.518,
  HUF: 1 / 365.85,
  SEK: 1 / 11.2335,
  NOK: 1 / 10.6288,
  DKK: 1 / 7.4747,
  TRY: 1 / 55.1446,
  THB: 1 / 36.345,
  AED: 1 / (1.0677 * 3.6725), // USD peg
  // More currencies for imports from other countries.
  JPY: 1 / 173.58,
  BRL: 1 / 6.0621,
  CNY: 1 / 7.1355,
  INR: 1 / 99.8255,
  AUD: 1 / 1.6424,
  CAD: 1 / 1.5321,
  HKD: 1 / 8.3699,
  IDR: 1 / 19696.93,
  ILS: 1 / 3.55,
  ISK: 1 / 135.6,
  KRW: 1 / 1430.08,
  MXN: 1 / 21.3089,
  MYR: 1 / 4.4496,
  NZD: 1 / 1.9853,
  SGD: 1 / 1.3892,
  ZAR: 1 / 19.0743,
  RUB: 1 / 87.5963, // Bank of Russia
};

/** Currencies offered in the manual-entry pickers. */
export const SUPPORTED_CURRENCIES = [
  "EUR",
  "GBP",
  "BGN",
  "USD",
  "CHF",
  "RON",
  "PHP",
  "BRL",
  "JPY",
  "CNY",
  "INR",
  "RUB",
  "CAD",
  "AUD",
] as const;

export type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number];

export function isSupportedCurrency(code: string): code is CurrencyCode {
  return (SUPPORTED_CURRENCIES as readonly string[]).includes(code);
}

/** Every code that can be converted — the manual pickers plus import-only codes. */
export const RATED_CURRENCIES: readonly string[] = Object.keys(RATES_TO_EUR);

/** True when `code` (exact, upper-case ISO) has a rate and can be stored. */
export function hasRate(code: string | null | undefined): boolean {
  return !!code && Object.prototype.hasOwnProperty.call(RATES_TO_EUR, code);
}

export class UnknownCurrencyError extends Error {
  constructor(public readonly currency: string) {
    super(
      `No EUR rate for currency "${currency}" — add it to RATES_TO_EUR in src/lib/currency.ts. ` +
        `Refusing to count it 1:1 as EUR.`,
    );
    this.name = "UnknownCurrencyError";
  }
}

/**
 * Normalise an arbitrary currency string (e.g. from a CSV) to a known code.
 * A MISSING code defaults to EUR (a file with no currency column); an UNKNOWN
 * code is returned as-is, upper-cased, so the caller's `hasRate` check can refuse
 * it — relabelling "TRY" as "EUR" destroyed the evidence that the row was wrong.
 */
export function normalizeCurrency(code: string | null | undefined): string {
  if (!code || !code.trim()) return "EUR";
  return code.trim().toUpperCase();
}

// ─── Main currency ───────────────────────────────
// The currency every total, chart and report is shown in, chosen at first start or in Settings (users.main_currency).
// The app has one login, so this is one value for the whole process: the server loads it in `ensureFxRates()`
// (src/lib/fx.ts), the browser gets it from <MainCurrencyProvider>. Rates stay quoted against EUR; any other pair is
// crossed through EUR with the two fixings of the same day.

let MAIN = "EUR";

/** The currency totals are shown in. */
export function mainCurrency(): string {
  return MAIN;
}

/** A code without a rate (or none at all) falls back to EUR: nothing could be converted into it. */
export function setMainCurrency(code: string | null | undefined): void {
  MAIN = hasRate(code) ? code! : "EUR";
}

/**
 * Convert a native amount to the main currency. An amount already in it is returned untouched (no round trip through
 * EUR). Throws on a currency with no rate, exactly like `toEur`: nothing is ever counted 1:1.
 */
export function toMain(amount: number, currency: string, date?: Date | string | null): number {
  if (currency === MAIN) return amount;
  const eur = toEur(amount, currency, date);
  return MAIN === "EUR" ? eur : eur / rateFor(MAIN, date).eurPerUnit;
}

/** A stored plan amount (budget, target, snapshot figure) shown in the main currency, to the cent. */
export function storedInMain(
  amount: { toString(): string } | null | undefined,
  currency: string | null | undefined,
  date?: Date | string | null,
): number | null {
  if (amount == null) return null;
  return Math.round(toMain(Number(amount.toString()), currency || "EUR", date) * 100) / 100;
}

/** The currencies a picker offers: the usual ones, the main currency, and whatever the row being edited holds. */
export function pickerCurrencies(current?: string): string[] {
  return [...new Set<string>([...SUPPORTED_CURRENCIES, MAIN, ...(current ? [current] : [])])];
}

// ─── ECB daily rates ─────────────────────────────
// The static table above is now the FALLBACK. When the server has loaded ECB
// reference rates (src/lib/fx.ts → `setDailyRates`), `toEur(amount, ccy, date)`
// uses the rate published for that date, or the nearest EARLIER business day
// (weekends and TARGET holidays have no fixing, so a Saturday charge takes
// Friday's rate). A date before the first loaded fixing — or a code the ECB does
// not publish, or no longer publishes (the rouble since March 2022) — falls back to
// RATES_TO_EUR. Without a `date` the newest loaded fixing is used (that is what
// "today's rate" means for a forecast or a rule).
//
// Pegs are never looked up: BGN is fixed at 1.95583 by treaty, AED at 3.6725 per
// USD — so AED follows the USD fixing of the same day.
//
// `hasRate` deliberately stays tied to the STATIC table: which codes may be
// stored is a separate decision from how precisely they convert, and a code the
// importer has never been told about must still be refused.

type DailySeries = { dates: string[]; eurPerUnit: number[] };
let DAILY: Map<string, DailySeries> = new Map();
let DAILY_LATEST: string | null = null;

/** One ECB fixing: `perEur` units of `currency` per 1 EUR on `date` (YYYY-MM-DD). */
export interface DailyRate {
  currency: string;
  date: string;
  perEur: number;
}

/** Replace the loaded daily rates. Pass [] to go back to the static table only. */
export function setDailyRates(rows: DailyRate[]): void {
  const by = new Map<string, { date: string; eur: number }[]>();
  for (const r of rows) {
    if (!(r.perEur > 0) || !Number.isFinite(r.perEur)) continue;
    const list = by.get(r.currency) ?? [];
    list.push({ date: r.date.slice(0, 10), eur: 1 / r.perEur });
    by.set(r.currency, list);
  }
  const next = new Map<string, DailySeries>();
  let latest: string | null = null;
  for (const [ccy, list] of by) {
    list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    next.set(ccy, { dates: list.map((x) => x.date), eurPerUnit: list.map((x) => x.eur) });
    const last = list[list.length - 1].date;
    if (!latest || last > latest) latest = last;
  }
  DAILY = next;
  DAILY_LATEST = latest;
}

/** The newest loaded fixing of every currency: what the browser needs to convert like the server does. */
export function latestDailyRates(): DailyRate[] {
  return [...DAILY].map(([currency, s]) => ({
    currency,
    date: s.dates[s.dates.length - 1],
    perEur: 1 / s.eurPerUnit[s.eurPerUnit.length - 1],
  }));
}

/** Load `rows` where no rates are loaded yet or where they are newer, so a full history is never replaced by one day of it. */
export function seedDailyRates(rows: DailyRate[]): void {
  if (rows.some((r) => DAILY.size === 0 || r.date > (DAILY_LATEST ?? ""))) setDailyRates(rows);
}

/** How many currencies have daily rates loaded, and the newest fixing date. */
export function dailyRatesInfo(): { currencies: number; latest: string | null } {
  return { currencies: DAILY.size, latest: DAILY_LATEST };
}

function isoOf(date: Date | string): string {
  return typeof date === "string" ? date.slice(0, 10) : date.toISOString().slice(0, 10);
}

/** Index of the last fixing on or before `iso`, or -1. */
function lastOnOrBefore(dates: string[], iso: string): number {
  let lo = 0;
  let hi = dates.length - 1;
  let hit = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (dates[mid] <= iso) {
      hit = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return hit;
}

/** Longest run of days without a fixing that is still a holiday and not a currency the ECB dropped. */
const MAX_FIXING_AGE_DAYS = 14;

const daysBetween = (from: string, to: string): number => (Date.parse(to) - Date.parse(from)) / 86_400_000;

/**
 * True when `fixing` is no rate for `iso`: the ECB went on publishing other currencies but not this one. When the whole
 * table simply ends earlier (no network for weeks) the last fixing stays in use.
 */
function outdated(fixing: string, iso: string): boolean {
  return daysBetween(fixing, DAILY_LATEST && DAILY_LATEST < iso ? DAILY_LATEST : iso) > MAX_FIXING_AGE_DAYS;
}

export interface RateUsed {
  /** EUR per 1 unit of the currency. */
  eurPerUnit: number;
  /** "ECB" when a published fixing was used, "static" for the fallback table, "peg" for a treaty peg. */
  source: "ECB" | "static" | "peg";
  /** The fixing date actually used (ECB only). */
  date: string | null;
}

/**
 * The rate `toEur` would use for `currency` on `date`. Throws UnknownCurrencyError on
 * a code with no static rate — the same refusal as before daily rates existed.
 */
export function rateFor(currency: string, date?: Date | string | null): RateUsed {
  if (!hasRate(currency)) throw new UnknownCurrencyError(currency);
  if (currency === "EUR") return { eurPerUnit: 1, source: "peg", date: null };
  if (currency === "BGN") return { eurPerUnit: RATES_TO_EUR.BGN, source: "peg", date: null };
  if (currency === "AED") {
    const usd = rateFor("USD", date);
    return { eurPerUnit: usd.eurPerUnit / 3.6725, source: usd.source === "ECB" ? "ECB" : "static", date: usd.date };
  }
  const series = DAILY.get(currency);
  if (series && series.dates.length) {
    const iso = date ? isoOf(date) : (DAILY_LATEST ?? series.dates[series.dates.length - 1]);
    const i = lastOnOrBefore(series.dates, iso);
    if (i >= 0 && !outdated(series.dates[i], iso)) return { eurPerUnit: series.eurPerUnit[i], source: "ECB", date: series.dates[i] };
  }
  return { eurPerUnit: RATES_TO_EUR[currency], source: "static", date: null };
}

/**
 * Convert a native amount to the EUR base. Throws on a currency with no rate.
 * `date` (the day the money moved) picks the ECB fixing for that day or the
 * nearest earlier business day; see the block comment above.
 */
export function toEur(amount: number, currency: string, date?: Date | string | null): number {
  if (!hasRate(currency)) throw new UnknownCurrencyError(currency);
  if (currency === "EUR") return amount;
  return amount * rateFor(currency, date).eurPerUnit;
}
