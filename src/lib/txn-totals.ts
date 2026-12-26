/**
 * Month totals of the Transactions page — pure, no Prisma, no rate table.
 *
 * If the browser converted each row with the STATIC rate table while every
 * server aggregate (dashboard, budgets, year) uses the loaded ECB fixing, the same month
 * would show two figures. So the server converts each row (and each split part) once with the
 * same `toMain` the aggregates call and ships the converted value; this function only applies the
 * dashboard's income / spend rules to those values:
 *   - a category excluded from totals (transfers, investments) is skipped,
 *   - money in, sitting in a spend category = refund, nets off spend,
 *   - money out, sitting in an INCOME category = pay handed back, nets off income,
 *   - a split row counts part by part (each part has its own category).
 */

import { mainCurrency } from "./currency";

/** One part of a row (an unsplit row has exactly one). `eur` = the server's `toMain` of the part (main currency). */
export interface TxnPart {
  eur: number;
  categoryGroup: string | null;
  excluded: boolean;
}

export interface TotalsRow {
  inMonth: boolean;
  type: "EXPENSE" | "INCOME";
  currency: string;
  parts: TxnPart[];
}

export interface MonthTotals {
  income: number;
  expense: number;
  count: number;
  /** At least one counted row is not in the main currency (the figure is an approximation). */
  mixed: boolean;
  excludedCount: number;
  outsideMonth: number;
}

export function monthTotals(rows: TotalsRow[]): MonthTotals {
  let income = 0;
  let expense = 0;
  let mixed = false;
  let excludedCount = 0;
  let outsideMonth = 0;
  for (const r of rows) {
    if (!r.inMonth) {
      outsideMonth++;
      continue;
    }
    if (r.parts.length > 0 && r.parts.every((p) => p.excluded)) {
      excludedCount++;
      continue;
    }
    if (r.currency !== mainCurrency()) mixed = true;
    for (const p of r.parts) {
      if (p.excluded) continue;
      const spendCategory = p.categoryGroup != null && p.categoryGroup !== "INCOME";
      if (r.type === "INCOME") {
        if (spendCategory) expense -= p.eur;
        else income += p.eur;
      } else if (p.categoryGroup === "INCOME") income -= p.eur;
      else expense += p.eur;
    }
  }
  return { income, expense, count: rows.length, mixed, excludedCount, outsideMonth };
}
