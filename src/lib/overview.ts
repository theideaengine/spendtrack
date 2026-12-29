/**
 * The figures of the overview page that compare this month with a usual one. "Usual" is the median of the six months
 * before, taken up to the same day: on the 19th a month is compared with what had been spent by the 19th.
 */
import { prisma } from "./prisma";
import { toMain } from "./currency";
import { ensureFxRates } from "./fx";
import { makeIsIncomeReversal, makeIsRefund, periodDate, periodWhere, scopeAccountFilter, type Scope } from "./finance";
import { expandSplits } from "./splits";
import { addMonthsUTC, dec, monthStart, nextMonthStart } from "./utils";

export const USUAL_MONTHS = 6;
const MIN_MONTHS = 3; // fewer finished months than this say nothing about what is usual

export interface UsualInput {
  /** Net spending per row: month (YYYY-MM), day 1-31, amount in EUR (a refund is negative). */
  rows: { month: string; day: number; eur: number }[];
  month: string;
  day: number;
}

export function median(list: number[]): number | null {
  if (list.length === 0) return null;
  const s = [...list].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Spent by `day` in the month, and the median of the earlier months by that day (null = too little history). */
export function compareWithUsual({ rows, month, day }: UsualInput): { spent: number; usual: number | null } {
  const until = (m: string, d: number) => rows.filter((r) => r.month === m && r.day <= d).reduce((n, r) => n + r.eur, 0);
  const before = [...new Set(rows.map((r) => r.month))].filter((m) => m < month).sort().slice(-USUAL_MONTHS);
  return { spent: until(month, day), usual: before.length < MIN_MONTHS ? null : median(before.map((m) => until(m, day))) };
}

/** How far over (+) or under (-) a usual month, both sides counted up to the same day. */
export const overUsual = ({ spent, usual }: { spent: number; usual: number | null }): number | null => (usual == null ? null : spent - usual);

/** `day` = today's day in the running month, 31 for a finished month. */
export async function getUsual(userId: string, ref: Date, day: number, scope: Scope) {
  await ensureFxRates();
  const [where, cats] = await Promise.all([
    scopeAccountFilter(userId, scope),
    prisma.category.findMany({ where: { userId }, select: { id: true, group: true, excludeFromTotals: true } }),
  ]);
  const txns = expandSplits(
    await prisma.transaction.findMany({
      where: { userId, ...where, ...periodWhere(addMonthsUTC(monthStart(ref), -USUAL_MONTHS), nextMonthStart(ref)) },
      select: { amount: true, currency: true, type: true, date: true, accrualDate: true, categoryId: true, splits: { select: { amount: true, categoryId: true } } },
    }),
  );
  const groups = new Map(cats.map((c) => [c.id, c.group as string]));
  const excluded = new Set(cats.filter((c) => c.excludeFromTotals).map((c) => c.id));
  const isRefund = makeIsRefund(groups);
  const isReversal = makeIsIncomeReversal(groups);
  const rows: UsualInput["rows"] = [];
  for (const t of txns) {
    if (t.categoryId && excluded.has(t.categoryId)) continue;
    const refund = isRefund(t.type, t.categoryId);
    if (t.type === "INCOME" ? !refund : isReversal(t.type, t.categoryId)) continue;
    const d = periodDate(t);
    rows.push({ month: d.toISOString().slice(0, 7), day: d.getUTCDate(), eur: toMain(dec(t.amount), t.currency, t.date) * (refund ? -1 : 1) });
  }
  return compareWithUsual({ rows, month: ref.toISOString().slice(0, 7), day });
}
