import { prisma } from "./prisma";
import { setDailyRates, dailyRatesInfo, hasRate, setMainCurrency } from "./currency";
import { logError } from "./logger";
import { ECB_FEED_URL, backfillFrom, businessDaysSince, parseEcbXml, refreshModeFor, type EcbFeed, type EcbRate } from "./ecb";

/**
 * Server-side bridge between the `fx_rates` table and the pure lookup in
 * currency.ts. Every server entry point that converts money awaits
 * `ensureFxRates()` first; the table is re-read at most every TTL, and a failed
 * read leaves the previous rates (or the static table) in place — FX must never
 * take a page down.
 */
const TTL_MS = 10 * 60_000;
let loadedAt = 0;
let inflight: Promise<void> | null = null;

export async function ensureFxRates(force = false): Promise<void> {
  // Read every time, not cached with the rates: a change in Settings shows on the next page.
  await loadMainCurrency();
  if (!force && Date.now() - loadedAt < TTL_MS) return;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const rows = await prisma.fxRate.findMany({ select: { currency: true, date: true, perEur: true } });
      setDailyRates(
        rows.map((r) => ({
          currency: r.currency,
          date: r.date.toISOString().slice(0, 10),
          perEur: Number(r.perEur.toString()),
        })),
      );
      loadedAt = Date.now();
    } catch (err) {
      logError("fx rate load failed — static table stays in use", { err });
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** The user's main currency. The real login sorts before the demo ("admin" < "demo"). A failed read keeps the last value. */
export async function loadMainCurrency(): Promise<void> {
  try {
    const user = await prisma.user.findFirst({ orderBy: { role: "asc" }, select: { mainCurrency: true } });
    if (user) setMainCurrency(user.mainCurrency);
  } catch (err) {
    logError("main currency load failed", { err });
  }
}

export { dailyRatesInfo };

/** Upsert ECB rows. Returns how many rows were written. */
export async function saveRates(rates: EcbRate[]): Promise<number> {
  let n = 0;
  // Chunked so one 90-day backfill (~2,000 rows) is a handful of statements, not 2,000.
  for (let i = 0; i < rates.length; i += 200) {
    const chunk = rates.slice(i, i + 200);
    await prisma.$transaction(
      chunk.map((r) =>
        prisma.fxRate.upsert({
          where: { currency_date: { currency: r.currency, date: new Date(r.date + "T00:00:00Z") } },
          create: { currency: r.currency, date: new Date(r.date + "T00:00:00Z"), perEur: r.perEur.toString(), source: "ECB" },
          update: { perEur: r.perEur.toString(), source: "ECB" },
        }),
      ),
    );
    n += chunk.length;
  }
  return n;
}

/** Add rows that are not stored yet; for the full history, where a published fixing never changes. */
async function addMissingRates(rates: EcbRate[]): Promise<number> {
  let n = 0;
  for (let i = 0; i < rates.length; i += 2_000) {
    const { count } = await prisma.fxRate.createMany({
      data: rates.slice(i, i + 2_000).map((r) => ({
        currency: r.currency,
        date: new Date(r.date + "T00:00:00Z"),
        perEur: r.perEur.toString(),
        source: "ECB",
      })),
      skipDuplicates: true,
    });
    n += count;
  }
  return n;
}

/**
 * Fetch an ECB feed and store it. `hist90` holds the last ~90 days, `full` everything since 1999: from there only the
 * days from `since` on and the currencies this app can convert are kept.
 */
export async function fetchAndSaveEcb(
  mode: EcbFeed,
  since?: string,
): Promise<{ rows: number; dates: number; latest: string | null }> {
  const res = await fetch(ECB_FEED_URL[mode], { signal: AbortSignal.timeout(mode === "full" ? 60_000 : 20_000) });
  if (!res.ok) throw new Error(`ECB feed answered HTTP ${res.status}`);
  const all = parseEcbXml(await res.text(), since);
  const rates = mode === "full" ? all.filter((r) => hasRate(r.currency)) : all;
  const rows = mode === "full" ? await addMissingRates(rates) : await saveRates(rates);
  const dates = new Set(rates.map((r) => r.date));
  await ensureFxRates(true);
  return { rows, dates: dates.size, latest: [...dates].sort().pop() ?? null };
}

// ─── Auto-refresh ───────────────────────────────────
// Called without `await` from the (app) layout, so every page view can top the
// table up when it has fallen behind — but at most one fetch at a time and at most
// one attempt per 6 hours, and a failure only logs: the container may have no
// outbound network at all, which is what `npm run fx:update` on the host is for.

export const ECB_REFRESH_COOLDOWN_MS = 6 * 60 * 60_000;

export interface EcbRefreshState {
  /** ISO time of the last attempt (null = none since the process started). */
  lastAttemptAt: string | null;
  /** The last attempt's error, cleared by a success. */
  lastError: string | null;
  /** Newest fixing date in the table at the last check. */
  latest: string | null;
  /** Business days missing at the last check. */
  gapDays: number | null;
}

let refreshState: EcbRefreshState = { lastAttemptAt: null, lastError: null, latest: null, gapDays: null };
let refreshInflight: Promise<void> | null = null;
let lastAttemptMs = 0;
let lastCheckMs = 0;
/** The oldest day a full history was already fetched for, so a day the ECB does not have is asked for once. */
let backfilledFrom: string | null = null;
const CHECK_TTL_MS = 10 * 60_000; // the staleness query itself runs at most every 10 min

export function ecbRefreshState(): EcbRefreshState {
  return { ...refreshState };
}

/** Tests only: forget the cooldown and the last result. */
export function resetEcbRefreshForTests(): void {
  refreshState = { lastAttemptAt: null, lastError: null, latest: null, gapDays: null };
  refreshInflight = null;
  lastAttemptMs = 0;
  lastCheckMs = 0;
  backfilledFrom = null;
}

/** The day the oldest transaction was charged, or null without transactions. */
export async function oldestTransactionDay(): Promise<string | null> {
  const agg = await prisma.transaction.aggregate({ _min: { date: true } });
  return agg._min.date ? agg._min.date.toISOString().slice(0, 10) : null;
}

/**
 * Fetch the ECB feed when the newest stored fixing is more than 3 TARGET business
 * days old, or when the oldest transaction is older than the oldest stored fixing
 * (a new install, or an import of older statements): every transaction converts at
 * the rate of its own day. The 6 hours count after a failure for both, and between
 * two top-ups. Never throws. Resolves when the check (and any fetch) is done.
 */
export function maybeRefreshEcb(now: Date = new Date()): Promise<void> {
  if (refreshInflight) return refreshInflight;
  const cooling = lastAttemptMs > 0 && now.getTime() - lastAttemptMs < ECB_REFRESH_COOLDOWN_MS;
  if (cooling && refreshState.lastError) return Promise.resolve();
  if (lastCheckMs && now.getTime() - lastCheckMs < CHECK_TTL_MS) return Promise.resolve();
  lastCheckMs = now.getTime();
  refreshInflight = (async () => {
    try {
      const [agg, oldestTxn] = await Promise.all([
        prisma.fxRate.aggregate({ _max: { date: true }, _min: { date: true } }),
        oldestTransactionDay(),
      ]);
      const latest = agg._max.date ? agg._max.date.toISOString().slice(0, 10) : null;
      const oldest = agg._min.date ? agg._min.date.toISOString().slice(0, 10) : null;
      const today = now.toISOString().slice(0, 10);
      const gap = latest ? businessDaysSince(latest, today) : Number.POSITIVE_INFINITY;
      refreshState = { ...refreshState, latest, gapDays: Number.isFinite(gap) ? gap : null };
      let from = backfillFrom(oldestTxn, oldest);
      if (from && backfilledFrom && backfilledFrom <= from) from = null;
      const topUp = cooling ? null : refreshModeFor(gap);
      const mode: EcbFeed | null = from ? "full" : topUp;
      if (!mode) return;
      // A hole longer than 90 days is closed from the last stored day on.
      const since = from ?? (mode === "full" ? (latest ?? undefined) : undefined);
      lastAttemptMs = now.getTime();
      refreshState.lastAttemptAt = now.toISOString();
      try {
        const r = await fetchAndSaveEcb(mode, since);
        if (from) backfilledFrom = from;
        const gapAfter = r.latest ? businessDaysSince(r.latest, today) : gap;
        refreshState = { ...refreshState, lastError: null, latest: r.latest ?? latest, gapDays: Number.isFinite(gapAfter) ? gapAfter : null };
      } catch (err) {
        refreshState.lastError = err instanceof Error ? err.message : String(err);
        logError("ECB auto-refresh failed — run `npm run fx:update` on the host", { err });
      }
    } catch (err) {
      logError("ECB staleness check failed", { err });
    } finally {
      refreshInflight = null;
    }
  })();
  return refreshInflight;
}
