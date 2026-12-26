/**
 * Does an imported row exist already? Pure, so it is tested without a database. Phase 1 compares the exact key, phase 2
 * ignores the merchant text (banks print it differently in different exports), phase 3 reports a row whose only match has
 * the opposite sign: a correction, not a new transaction.
 */

export type TxnType = "EXPENSE" | "INCOME";

/** Exact identity: date | amount | normalised merchant | type | currency. */
export function strictKey(
  date: string,
  amount: number,
  merchant: string,
  type: string,
  currency: string,
): string {
  return `${date.slice(0, 10)}|${amount.toFixed(2)}|${merchant.trim().replace(/\s+/g, " ").toLowerCase()}|${type}|${currency}`;
}

/**
 * Merchant-blind identity: one charge on one account, however the merchant text
 * happens to be rendered. The same charge comes back with different text across
 * parser generations and across overlapping statement exports ("Card transaction
 * of an amount issued by Spotify STOCKHOLM" → "Spotify STOCKHOLM"), and a
 * merchant-keyed check calls those two different transactions — which is what
 * re-imports the same rows on every run.
 */
export function looseKey(date: string, amount: number, type: string, currency: string): string {
  return `${date.slice(0, 10)}|${amount.toFixed(2)}|${type}|${currency}`;
}

const opposite = (t: string): TxnType => (t === "INCOME" ? "EXPENSE" : "INCOME");


export interface DedupRow {
  date: string; // YYYY-MM-DD (or an ISO timestamp — only the first 10 chars count)
  amount: number; // always positive
  merchant: string;
  type: string;
  currency: string;
}

export interface DedupResult {
  /** Indices into `cands` that are genuinely new and safe to insert. */
  insert: number[];
  /** Exact (date|amount|merchant|type|ccy) matches already in the DB. */
  duplicates: number;
  /** Same charge, different merchant rendering. */
  variantDuplicates: number;
  /**
   * Indices into `cands` whose only unclaimed DB counterpart has the OPPOSITE
   * type. NOT in `insert` — see `dedupAgainstExisting`.
   */
  suspectedMirrors: number[];
}

/**
 * Two-phase, occurrence-aware dedup of a candidate batch against the rows the
 * account already holds over the same date span.
 *
 *  Phase 1 — exact match: already in the DB, character for character. A statement
 *            can genuinely list the same charge twice in a day, so keys are
 *            COUNTED, never treated as a boolean, and candidates are never
 *            deduped against each other.
 *  Phase 2 — merchant-blind match against whatever DB rows phase 1 did not claim.
 *            Run as a whole-batch second pass, never inline, so an early junk
 *            rendering cannot eat the budget an exact match needs.
 *  Phase 3 — mirrored-twin guard. Both keys above contain `type`, so when a
 *            parser fix finally reads a credit as INCOME, the old row that read
 *            the same credit as EXPENSE matches nothing and the corrected row was
 *            inserted BESIDE it: a charge/refund pair rendered as two charges + one
 *            refund. A
 *            survivor whose (date|amount|ccy) matches a still-unclaimed DB row of
 *            the opposite type is therefore reported, not inserted. A genuine
 *            same-day pair (a pre-auth and its reversal, both legs of an
 *            own-account transfer) is unaffected: the statement lists both legs,
 *            and the leg already in the DB is claimed by its own twin in phase 1/2.
 *            `allowMirrors` inserts them anyway, for the case a human has looked.
 */
export function dedupAgainstExisting(
  cands: DedupRow[],
  existing: DedupRow[],
  opts: { allowMirrors?: boolean; skip?: ReadonlySet<number> } = {},
): DedupResult {
  const strictLeft = new Map<string, number>();
  const looseLeft = new Map<string, number>();
  for (const e of existing) {
    const sk = strictKey(e.date, e.amount, e.merchant, e.type, e.currency);
    const lk = looseKey(e.date, e.amount, e.type, e.currency);
    strictLeft.set(sk, (strictLeft.get(sk) ?? 0) + 1);
    looseLeft.set(lk, (looseLeft.get(lk) ?? 0) + 1);
  }

  const keys = cands.map((c) => ({
    sk: strictKey(c.date, c.amount, c.merchant, c.type, c.currency),
    lk: looseKey(c.date, c.amount, c.type, c.currency),
  }));
  const done = new Set<number>(opts.skip ?? []);
  let duplicates = 0;
  let variantDuplicates = 0;

  keys.forEach((k, i) => {
    if (done.has(i)) return;
    const n = strictLeft.get(k.sk) ?? 0;
    if (n > 0) {
      strictLeft.set(k.sk, n - 1);
      looseLeft.set(k.lk, (looseLeft.get(k.lk) ?? 1) - 1);
      done.add(i);
      duplicates++;
    }
  });
  keys.forEach((k, i) => {
    if (done.has(i)) return;
    const n = looseLeft.get(k.lk) ?? 0;
    if (n > 0) {
      looseLeft.set(k.lk, n - 1);
      done.add(i);
      variantDuplicates++;
    }
  });

  const suspectedMirrors: number[] = [];
  const insert: number[] = [];
  cands.forEach((c, i) => {
    if (done.has(i)) return;
    const mk = looseKey(c.date, c.amount, opposite(c.type), c.currency);
    const n = looseLeft.get(mk) ?? 0;
    if (n > 0) {
      looseLeft.set(mk, n - 1); // one wrong-signed DB row explains one candidate
      suspectedMirrors.push(i);
      if (opts.allowMirrors) insert.push(i);
      return;
    }
    insert.push(i);
  });

  return { insert, duplicates, variantDuplicates, suspectedMirrors };
}
