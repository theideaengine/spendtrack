"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Paperclip, Pencil, X } from "lucide-react";
import { formatAmount, formatDate, formatMoney, cn } from "@/lib/utils";
import { receiptTotals, type ReceiptRow } from "@/lib/receipts";
import { mainCurrency } from "@/lib/currency";
import { tr, trx } from "@/lib/i18n";

export function ReceiptsClient({ rows, year, thisYear }: { rows: ReceiptRow[]; year: number; thisYear: number }) {
  const router = useRouter();
  const [onlyMissing, setOnlyMissing] = useState(true);
  const [editing, setEditing] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const totals = useMemo(() => receiptTotals(rows), [rows]);
  const shown = onlyMissing ? rows.filter((r) => !r.receipt) : rows;

  function start(r: ReceiptRow) {
    setEditing(`${r.source}:${r.id}`);
    setValue(r.source === "txn" ? (r.receiptRef ?? "") : (r.receipt ?? ""));
    setError("");
  }

  async function save(r: ReceiptRow) {
    setBusy(true);
    setError("");
    try {
      const url = r.source === "txn" ? `/api/transactions/${r.id}` : `/api/trip-costs/${r.id}`;
      const body = r.source === "txn" ? { receiptRef: value.trim() || null } : { receiptUrl: value.trim() || null };
      const res = await fetch(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || tr("Save failed"));
        return;
      }
      setEditing(null);
      router.refresh();
    } catch {
      setError(tr("Network error"));
    } finally {
      setBusy(false);
    }
  }

  const years = [thisYear - 1, thisYear];
  return (
    <div>
      <div className="card p-4 mb-4 flex flex-wrap items-center gap-x-8 gap-y-2 text-sm">
        <div>
          <span className="text-ink-soft">{tr("Missing")}</span>{" "}
          <span className={cn("font-semibold", totals.missing ? "text-coral" : "text-mint")} data-testid="receipts-missing">
            {totals.missing}
          </span>{" "}
          <span className="text-ink-muted tabular-nums">≈{formatMoney(totals.missingEur)}</span>
        </div>
        <div>
          <span className="text-ink-soft">{tr("Covered")}</span> <span className="font-semibold">{totals.covered}</span>
        </div>
        <label className="flex items-center gap-2 text-ink-soft">
          <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} />
          {tr("Missing only")}
        </label>
        <div className="ml-auto flex gap-2">
          {years.map((y) => (
            <Link
              key={y}
              href={`/receipts?year=${y}`}
              className={cn(
                "px-3 py-1 rounded-lg text-xs font-medium",
                y === year ? "bg-coral/10 text-coral" : "text-ink-soft hover:bg-ink/[0.04]",
              )}
            >
              {y}
            </Link>
          ))}
        </div>
      </div>
      {error && <p className="text-sm text-coral bg-coral/10 rounded-lg p-3 mb-3">{error}</p>}

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-ink-muted text-xs border-b border-line">
              <th className="p-3 font-medium">{tr("Date")}</th>
              <th className="p-3 font-medium">{tr("Cost")}</th>
              <th className="p-3 font-medium">{tr("Where")}</th>
              <th className="p-3 font-medium text-right">{tr("Amount")}</th>
              <th className="p-3 font-medium">{tr("Receipt")}</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr>
                <td colSpan={5} className="p-6 text-center text-ink-muted">
                  {onlyMissing ? tr("Every cost in this year has a receipt on file.") : tr("No business costs in this year.")}
                </td>
              </tr>
            )}
            {shown.map((r) => {
              const key = `${r.source}:${r.id}`;
              const isEditing = editing === key;
              return (
                <tr key={key} className="border-b border-line last:border-0" data-testid="receipt-row">
                  <td className="p-3 whitespace-nowrap">{r.date ? formatDate(r.date) : "—"}</td>
                  <td className="p-3">
                    <div className="font-medium">{r.label}</div>
                    <div className="text-xs text-ink-muted">
                      {r.reason}
                      {r.twin && <>{trx(" · trip line “{label}” folded in", { label: r.twin.label })}</>}
                    </div>
                  </td>
                  <td className="p-3 text-ink-soft">{r.where}</td>
                  <td className="p-3 text-right tabular-nums whitespace-nowrap">
                    {formatAmount(r.amount, r.currency)}
                    {r.currency !== mainCurrency() && <div className="text-xs text-ink-muted">≈{formatMoney(r.amountEur)}</div>}
                  </td>
                  <td className="p-3 min-w-[16rem]">
                    {isEditing ? (
                      <div className="flex items-center gap-1">
                        <input
                          autoFocus
                          value={value}
                          onChange={(e) => setValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") save(r);
                            if (e.key === "Escape") setEditing(null);
                          }}
                          placeholder={tr("file path, link or reference")}
                          className="input-field text-xs py-1"
                          aria-label={tr("Receipt for {label}", { label: r.label })}
                        />
                        <button
                          disabled={busy}
                          onClick={() => save(r)}
                          className="p-1.5 rounded-md text-mint hover:bg-ink/[0.04]"
                          aria-label={tr("Save")}
                        >
                          <Check size={15} />
                        </button>
                        <button
                          onClick={() => setEditing(null)}
                          className="p-1.5 rounded-md text-ink-muted hover:bg-ink/[0.04]"
                          aria-label={tr("Cancel")}
                        >
                          <X size={15} />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        {r.receipt ? (
                          <span className="text-xs text-mint break-all flex items-center gap-1">
                            {r.attachments > 0 && !r.receiptRef && <Paperclip size={12} />}
                            {r.receipt}
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-coral">{tr("missing")}</span>
                        )}
                        <button
                          onClick={() => start(r)}
                          className="p-1 rounded-md text-ink-muted hover:text-ink hover:bg-ink/[0.04]"
                          aria-label={tr("Edit receipt for {label}", { label: r.label })}
                        >
                          <Pencil size={13} />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-ink-muted mt-4">
        {trx("Attach the file itself from the transaction's edit dialog on {link}; a stored file counts as the receipt.", { link: <Link href="/transactions" className="text-accent-green hover:underline">
          {tr("Transactions")}
        </Link> })}
      </p>
    </div>
  );
}
