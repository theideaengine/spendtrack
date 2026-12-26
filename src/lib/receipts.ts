/**
 * Missing-receipt list — pure, so it is testable.
 *
 * Costs that need a receipt: every expense on a business account (own transfers left out) and committed cost lines on
 * work trips. The same flight is often both a bank row and a trip line. Counting both would list one receipt twice, so
 * a trip line that matches a listed bank row (same amount to the cent, dates within 3 days) is folded into that row:
 * the row counts as covered when either side carries a receipt.
 */

import { tr, trn } from "./i18n";

export interface ReceiptTxn {
  id: string;
  date: string; // YYYY-MM-DD
  merchant: string;
  amountEur: number;
  amount: number;
  currency: string;
  account: string | null;
  accountId: string | null;
  category: string | null;
  reason: string; // the business the account belongs to
  receiptRef: string | null;
  /** Files stored on the row (`transaction_attachments`). One counts as a receipt. */
  attachments?: number;
}

export interface ReceiptTripLine {
  id: string;
  date: string | null;
  label: string;
  amountEur: number;
  amount: number;
  currency: string;
  tripName: string;
  status: string;
  receiptUrl: string | null;
}

export interface ReceiptRow {
  source: "txn" | "trip";
  id: string;
  date: string | null;
  label: string;
  amountEur: number;
  amount: number;
  currency: string;
  where: string; // account name or trip name
  reason: string;
  receipt: string | null; // the reference that covers it, from either side
  /** The bank row's own receiptRef (editable inline on /receipts). Null on a trip line. */
  receiptRef: string | null;
  /** Stored attachment files on the bank row (0 for a trip line). */
  attachments: number;
  twin: { id: string; label: string; receiptUrl: string | null } | null; // folded trip line
}

const DAY = 86_400_000;
const near = (a: string | null, b: string | null) =>
  !!a && !!b && Math.abs(Date.parse(a) - Date.parse(b)) <= 3 * DAY;
const blank = (s: string | null | undefined) => !s || !s.trim();

export function buildReceiptRows(txns: ReceiptTxn[], lines: ReceiptTripLine[]): ReceiptRow[] {
  const used = new Set<string>();
  const rows: ReceiptRow[] = txns.map((t) => {
    const twin = lines.find(
      (l) => !used.has(l.id) && Math.abs(l.amountEur - t.amountEur) < 0.005 && near(l.date, t.date),
    );
    if (twin) used.add(twin.id);
    const files = t.attachments ?? 0;
    const receipt = !blank(t.receiptRef)
      ? t.receiptRef
      : twin && !blank(twin.receiptUrl)
        ? twin.receiptUrl
        : files > 0
          ? trn("{n} attachment", "{n} attachments", files, { n: files })
          : null;
    return {
      source: "txn" as const,
      id: t.id,
      date: t.date,
      label: t.merchant,
      amountEur: t.amountEur,
      amount: t.amount,
      currency: t.currency,
      where: t.account ?? "—",
      reason: t.reason,
      receipt,
      receiptRef: blank(t.receiptRef) ? null : t.receiptRef,
      attachments: files,
      twin: twin ? { id: twin.id, label: twin.label, receiptUrl: twin.receiptUrl } : null,
    };
  });
  for (const l of lines) {
    if (used.has(l.id)) continue;
    rows.push({
      source: "trip",
      id: l.id,
      date: l.date,
      label: l.label,
      amountEur: l.amountEur,
      amount: l.amount,
      currency: l.currency,
      where: l.tripName,
      reason: tr("Work trip cost line"),
      receipt: blank(l.receiptUrl) ? null : l.receiptUrl,
      receiptRef: null,
      attachments: 0,
      twin: null,
    });
  }
  return rows.sort((a, b) => ((a.date ?? "") < (b.date ?? "") ? 1 : (a.date ?? "") > (b.date ?? "") ? -1 : 0));
}

export function receiptTotals(rows: ReceiptRow[]): { missing: number; missingEur: number; covered: number } {
  const missing = rows.filter((r) => !r.receipt);
  return {
    missing: missing.length,
    missingEur: missing.reduce((s, r) => s + r.amountEur, 0),
    covered: rows.length - missing.length,
  };
}
