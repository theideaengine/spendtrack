"use client";

import { useState } from "react";
import type { ColumnKey, CsvOptions, DateOrder, SkippedRow } from "@/lib/csv";
import { tr, trx, lazy } from "@/lib/i18n";

export interface CsvDetected {
  headers: string[];
  mapping: Partial<Record<ColumnKey, number>>;
  sample: string[][];
  dateOrder: DateOrder;
  dateUnsure: boolean;
  decimal: "," | "." | null;
}

const KEY = "spendtrack.csv.";
/** The choices belong to a set of columns, so the next file from the same bank opens with them. */
const keyOf = (headers: string[]) => KEY + headers.join("|").slice(0, 400);

export function loadCsvOptions(headers: string[]): CsvOptions | null {
  try {
    return JSON.parse(localStorage.getItem(keyOf(headers)) ?? "null") as CsvOptions | null;
  } catch {
    return null;
  }
}
export function saveCsvOptions(headers: string[], options: CsvOptions): void {
  try {
    localStorage.setItem(keyOf(headers), JSON.stringify(options));
  } catch {
    /* private window: the choices count for this file only */
  }
}

const FIELDS: [ColumnKey, string][] = lazy([
  ["date", "Date"],
  ["merchant", "Merchant / text"],
  ["amount", "Amount"],
  ["debit", "Money out"],
  ["credit", "Money in"],
  ["currency", "Currency"],
]);

/** Shows which column of the file is used for what, and lets the user correct it. Opens by itself when a choice is needed. */
export function CsvColumns({
  detected,
  options,
  skipped,
  failed,
  disabled,
  onChange,
}: {
  detected: CsvDetected;
  options: CsvOptions;
  skipped: SkippedRow[];
  failed: boolean;
  disabled: boolean;
  onChange: (options: CsvOptions) => void;
}) {
  const [open, setOpen] = useState(failed || detected.dateUnsure);
  const { headers, mapping, sample } = detected;
  const example = (i: number) => sample.map((r) => r[i]).find(Boolean)?.slice(0, 24);

  function setColumn(key: ColumnKey, value: number) {
    const next: Partial<Record<ColumnKey, number>> = { ...options.mapping, [key]: value };
    // One amount column, or a pair of out and in: choosing one way clears the other.
    if (value >= 0 && key === "amount") {
      delete next.debit;
      delete next.credit;
    }
    if (value >= 0 && (key === "debit" || key === "credit")) {
      delete next.amount;
      const other = key === "debit" ? "credit" : "debit";
      if (next[other] == null && mapping[other] != null) next[other] = mapping[other];
    }
    onChange({ ...options, mapping: next });
  }

  const select = "input-field !py-1.5 text-sm";
  return (
    <details
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className="mb-3 rounded-lg border border-line px-3 py-2 text-sm"
      data-testid="csv-columns"
    >
      <summary className="cursor-pointer text-ink-soft">{trx("Columns and formats{skipped}", { skipped: skipped.length > 0 && tr(" · rows left out") })}</summary>
      {detected.dateUnsure && (
        <p className="mt-2 text-coral" role="alert">
          {tr("The dates in this file can be read two ways. Check the date format before you import.")}
        </p>
      )}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-3">
        {FIELDS.map(([key, label]) => (
          <label key={key} className="block min-w-0">
            <span className="block text-xs text-ink-muted mb-1">{label}</span>
            <select
              className={select}
              value={mapping[key] ?? -1}
              disabled={disabled}
              onChange={(e) => setColumn(key, Number(e.target.value))}
            >
              <option value={-1}>—</option>
              {headers.map((h, i) => (
                <option key={i} value={i}>
                  {h || tr("Column {i}", { i: i + 1 })}
                  {example(i) ? ` (${example(i)})` : ""}
                </option>
              ))}
            </select>
          </label>
        ))}
        <label className="block min-w-0">
          <span className="block text-xs text-ink-muted mb-1">{tr("Date format")}</span>
          <select
            className={select}
            value={detected.dateOrder}
            disabled={disabled}
            onChange={(e) => onChange({ ...options, dateOrder: e.target.value as DateOrder })}
          >
            <option value="dmy">{tr("day / month / year")}</option>
            <option value="mdy">{tr("month / day / year")}</option>
          </select>
        </label>
        <label className="block min-w-0">
          <span className="block text-xs text-ink-muted mb-1">{tr("Numbers")}</span>
          <select
            className={select}
            value={options.decimal ?? detected.decimal ?? ""}
            disabled={disabled}
            onChange={(e) => onChange({ ...options, decimal: (e.target.value || undefined) as CsvOptions["decimal"] })}
          >
            <option value="">{tr("automatic")}</option>
            <option value=".">1,234.56</option>
            <option value=",">1.234,56</option>
          </select>
        </label>
        <label className="block min-w-0">
          <span className="block text-xs text-ink-muted mb-1">{tr("Money spent is written as")}</span>
          <select
            className={select}
            value={options.spending ?? ""}
            disabled={disabled || mapping.amount == null}
            onChange={(e) => onChange({ ...options, spending: (e.target.value || undefined) as CsvOptions["spending"] })}
          >
            <option value="">{tr("automatic")}</option>
            <option value="negative">{tr("negative numbers")}</option>
            <option value="positive">{tr("positive numbers")}</option>
          </select>
        </label>
      </div>
      {skipped.length > 0 && (
        <div className="pt-3 text-xs text-ink-muted">
          <p>{tr("Rows left out of the import:")}</p>
          <ul className="mt-1 space-y-0.5">
            {skipped.slice(0, 5).map((s) => (
              <li key={s.line} className="truncate">
                {s.reason === "date" ? tr("no date") : s.reason === "amount" ? tr("no amount") : tr("amount is zero")}: {s.text}
              </li>
            ))}
          </ul>
        </div>
      )}
    </details>
  );
}
