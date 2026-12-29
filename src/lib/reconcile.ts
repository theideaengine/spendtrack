/**
 * Does a parsed statement add up to what the statement prints? Pure, so the import route and the
 * import dialog use one copy and the tests can pin the rules.
 *
 * Rules:
 *  - Money is compared in whole cents. There is no tolerance: a difference of one cent is a difference.
 *  - A statement that prints totals, or a running balance, and does not match them cannot be imported.
 *    There is no "import anyway".
 *  - A file that prints nothing to check against (a plain CSV read by column mapping) can be imported,
 *    and says so.
 */

import { tr, mark } from "./i18n";

export interface Validation {
  checked: boolean;
  ok: boolean | null;
  /** What the parsed rows add up to (money out, money in). */
  out?: number;
  in?: number;
  /** What the statement prints. */
  statementOut?: number;
  statementIn?: number;
  /** First place where a running balance does not follow from the rows. `expected` is null for a line that could not be read. */
  chainBreak?: { date: string | null; printed: number; expected: number | null; amount?: number } | null;
  detail?: string;
}

export const toCents = (n: number): number => Math.round(n * 100);
export const sameCents = (a: number, b: number): boolean => toCents(a) === toCents(b);

const eur = (n: number) => n.toFixed(2);
const gap = (a: number, b: number) => (Math.abs(toCents(a) - toCents(b)) / 100).toFixed(2);

/** Re-checks the printed totals against the rows themselves instead of trusting the parser's verdict. */
export function checkTotals(rows: { Amount: number }[], v: Validation | null | undefined): Validation | null | undefined {
  if (!v || v.statementOut == null || v.statementIn == null) return v;
  let out = 0;
  let inn = 0;
  for (const r of rows) {
    const c = toCents(Math.abs(Number(r.Amount)));
    if (Number(r.Amount) < 0) out += c;
    else inn += c;
  }
  const ok = out === toCents(v.statementOut) && inn === toCents(v.statementIn);
  return { ...v, checked: true, ok: v.ok === false ? false : ok, out: out / 100, in: inn / 100 };
}

/** The sentence that explains why a statement cannot be imported, or null when nothing blocks it. */
export function importBlock(v: Validation | null | undefined): string | null {
  if (!v || !v.checked || v.ok !== false) return null;
  const parts: string[] = [];
  const brk = v.chainBreak;
  if (brk) {
    parts.push(
      brk.date != null && brk.expected != null
        ? tr("On {date} the file prints a balance of {printed}, but the rows before it add up to {expected}, a gap of {gap}.", {
            date: brk.date, printed: eur(brk.printed), expected: eur(brk.expected), gap: gap(brk.printed, brk.expected),
          })
        : tr("A line that moves {amount} and prints a balance of {printed} could not be read as a transaction.", {
            amount: brk.amount == null ? "?" : eur(brk.amount), printed: eur(brk.printed),
          }),
    );
  }
  if (v.statementOut != null && v.statementIn != null && v.out != null && v.in != null) {
    if (!sameCents(v.out, v.statementOut)) {
      parts.push(tr("Money out: the statement prints {printed}, the rows add up to {sum}, a gap of {gap}.", { printed: eur(v.statementOut), sum: eur(v.out), gap: gap(v.out, v.statementOut) }));
    }
    if (!sameCents(v.in, v.statementIn)) {
      parts.push(tr("Money in: the statement prints {printed}, the rows add up to {sum}, a gap of {gap}.", { printed: eur(v.statementIn), sum: eur(v.in), gap: gap(v.in, v.statementIn) }));
    }
  }
  if (parts.length === 0) parts.push(tr("The rows do not add up to what the file prints."));
  return `${tr("This statement cannot be imported.")} ${parts.join(" ")} ${tr("Export it again from the bank.")}`;
}

/** Shown when there is nothing to check the rows against. */
export const NO_TOTALS_NOTE = mark("This file has no totals to check against. Check the rows yourself before you import.");

export function noTotalsNote(v: Validation | null | undefined): string | null {
  return !v || !v.checked ? tr(NO_TOTALS_NOTE) : null;
}
