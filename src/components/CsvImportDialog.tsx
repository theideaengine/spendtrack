"use client";

import { useRef, useState } from "react";
import { UploadCloud, FileText } from "lucide-react";
import { formatAmount, formatDate, cn } from "@/lib/utils";
import { hasRate, pickerCurrencies, mainCurrency } from "@/lib/currency";
import { importBlock, noTotalsNote, type Validation } from "@/lib/reconcile";
import { Modal } from "./Modal";
import type { CatLite, AccountLite } from "./TransactionsClient";
import { decodeCsv, type CsvOptions, type SkippedRow } from "@/lib/csv";
import { CsvColumns, loadCsvOptions, saveCsvOptions, type CsvDetected } from "./CsvColumns";
import { tr, trx } from "@/lib/i18n";

interface PreviewRow {
  date: string;
  merchant: string;
  amount: number;
  currency: string | null;
  type: "EXPENSE" | "INCOME";
  rawCategory: string | null;
  note: string | null;
  suggestedCategoryId: string | null;
}

interface ReviewRow extends PreviewRow {
  include: boolean;
  categoryId: string;
  resolvedCurrency: string;
  detectedCurrency: boolean;
  // The file named a currency that has no EUR rate. The row blocks the import
  // until a rated currency is picked by hand — silently relabelling it EUR
  // would turn 5,000 TRY into 5,000 EUR and lose the evidence.
  unratedCurrency: string | null;
  // The USER picked this category in review. Only those teach a merchant rule;
  // a keyword-map guess must never be frozen in as one.
  userCategorised: boolean;
}

interface HeldMirror {
  index: number;
}

/** Any code with a rate in src/lib/currency.ts — a statement can carry a PLN pocket. */
function validCcy(x: string | null | undefined): string | null {
  if (!x) return null;
  const u = x.trim().toUpperCase();
  return hasRate(u) ? u : null;
}

/**
 * Where the rows came from, which decides how much the review step trusts them:
 * a statement reconciles against its own printed totals, a receipt is one
 * model-read draft with nothing to check it against.
 */
type Mode = "csv" | "statement" | "receipt";

const IMAGE_RE = /\.(jpe?g|png|webp|heic|heif|gif|bmp|tiff?)$/i;
const STATEMENT_RE = /\.(pdf|zip|csv|md)$/i;

function isImageFile(f: File): boolean {
  return f.type.startsWith("image/") || IMAGE_RE.test(f.name);
}

const CHOOSE_ACCOUNT = "__choose";

function isStatementFile(f: File): boolean {
  return f.type === "application/pdf" || STATEMENT_RE.test(f.name);
}

export function CsvImportDialog({
  categories,
  accounts,
  onClose,
  onImported,
}: {
  categories: CatLite[];
  accounts: AccountLite[];
  onClose: () => void;
  onImported: () => void;
}) {
  const [step, setStep] = useState<"upload" | "review">("upload");
  const [mode, setMode] = useState<Mode>("csv");
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [fileName, setFileName] = useState("");
  const [fileCurrency, setFileCurrency] = useState(mainCurrency());
  // With accounts to choose from, the user picks one on purpose: a silent default
  // could book card rows into the everyday account, and "No account" leaves every
  // balance untouched. "No account" stays available as a deliberate choice.
  const [accountId, setAccountId] = useState(accounts.length > 0 ? CHOOSE_ACCOUNT : "");
  const accountMissing = accountId === CHOOSE_ACCOUNT;
  const [detectedLabel, setDetectedLabel] = useState("");
  const [validation, setValidation] = useState<Validation | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("");
  const [held, setHeld] = useState<{ rows: ReviewRow[]; imported: number } | null>(null);
  // A receipt's own file can be stored on the row it creates.
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [attachReceipt, setAttachReceipt] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);
  // Generic CSV: the text, what was detected and what the user changed in the column chooser.
  const [csvText, setCsvText] = useState("");
  const [csvOptions, setCsvOptions] = useState<CsvOptions>({});
  const [detected, setDetected] = useState<CsvDetected | null>(null);
  const [skippedRows, setSkippedRows] = useState<SkippedRow[]>([]);
  // A statement that prints totals or a balance and does not match them cannot be imported.
  const block = mode === "statement" ? importBlock(validation) : null;
  const noTotals = mode === "receipt" ? null : mode === "statement" ? noTotalsNote(validation) : noTotalsNote(null);

  function toReview(preview: PreviewRow[]) {
    setRows(
      preview.map((r) => {
        const detected = validCcy(r.currency);
        const named = r.currency?.trim().toUpperCase() || null;
        return {
          ...r,
          include: true,
          categoryId: r.suggestedCategoryId ?? "",
          resolvedCurrency: detected ?? fileCurrency,
          detectedCurrency: detected != null,
          unratedCurrency: named && !detected ? named : null,
          userCategorised: false,
        };
      }),
    );
    setStep("review");
  }

  /**
   * A bank statement (PDF or the bank's own CSV export). Goes through the same
   * parsers as the CLI pipeline, including the reconciliation against the
   * statement's own printed totals.
   *
   * Returns "fallback" only when the parser says the file is not a bank export
   * it knows — an actual parse FAILURE is reported as an error and never
   * silently retried as a generic CSV, because a statement that reads as empty
   * is a parser failure, not an empty month.
   */
  async function handleStatement(
    file: File,
  ): Promise<"handled" | "fallback" | "receipt"> {
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/transactions/import/statement", {
      method: "POST",
      body: fd,
    });
    const data = await res.json();
    // The parser service is not running: a CSV can still be read here, only without the check against printed totals.
    if (res.status === 503 && /\.csv$/i.test(file.name)) return "fallback";
    if (res.status === 422 && data.blocked) {
      // The statement does not add up to what it prints: show why, with nothing to import.
      setMode("statement");
      setDetectedLabel(data.label ?? tr("Statement"));
      setValidation(data.validation ?? null);
      setWarnings(data.warnings ?? []);
      setSkipped(0);
      setRows([]);
      setStep("review");
      return "handled";
    }
    if (!res.ok) {
      setError([data.error, data.hint].filter(Boolean).join(" "));
      return "handled";
    }
    // A one-page invoice rather than a bank export — read it as a receipt.
    if (data.fallback === "receipt") return "receipt";
    if (data.fallback === "generic-csv") return "fallback";

    setMode("statement");
    setDetectedLabel(data.label ?? "");
    setValidation(data.validation ?? null);
    setWarnings(data.warnings ?? []);
    setSkipped(0);
    toReview(data.rows as PreviewRow[]);
    return "handled";
  }

  /** A photographed or scanned receipt, read by the local vision model. */
  async function handleReceipt(file: File) {
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/transactions/import/receipt", {
      method: "POST",
      body: fd,
    });
    const data = await res.json();
    if (!res.ok) {
      setError([data.error, data.hint].filter(Boolean).join(" "));
      return;
    }
    const d = data.draft;
    // Deliberately NOT gated on data.confidence. Benchmarked on synthetic
    // receipts: the model reported the same confidence on every answer, wrong ones
    // included, and never once separated a correct read from an incorrect
    // one, so a confidence threshold is noise dressed as a safety check. The
    // amount is always shown editable next to a standing instruction to check it.
    const notes: string[] = [];
    const cc = data.crossCheck ?? {};
    if (cc.agrees === true) {
      notes.push(
        tr("Two independent reads agree on {amount}{x}.", { amount: d.amount, x: cc.label ? tr(" (matched \"{label}\")", { label: cc.label }) : "" }),
      );
    } else if (cc.agrees === false) {
      notes.push(
        tr("⚠ The two reads disagreed. Corrected from {correctedFrom} to {amount}", { correctedFrom: cc.correctedFrom, amount: d.amount }) +
          tr("{x}. Check this one against the receipt.", { x: cc.label ? tr(" using the line labelled \"{label}\"", { label: cc.label }) : "" }),
      );
    } else {
      notes.push(
        tr("No labelled total could be cross-checked on this receipt, so the amount rests on a single read. Check it against the paper."),
      );
    }
    if (!d.date) {
      notes.push(tr("No date found on the receipt. Defaulted to today, check it."));
    }
    setMode("receipt");
    setReceiptFile(file);
    setDetectedLabel(tr("Receipt read by {model}", { model: data.model ?? tr("the local vision model") }));
    setValidation(null);
    setWarnings(notes);
    setSkipped(0);
    toReview([
      {
        date: d.date ?? new Date().toISOString().slice(0, 10),
        merchant: d.merchant,
        amount: d.amount,
        currency: d.currency,
        type: d.type,
        rawCategory: null,
        note: d.note,
        suggestedCategoryId: d.suggestedCategoryId,
      },
    ]);
  }

  /** Any other CSV — the app's own column-mapping parser. */
  async function handleGenericCsv(file: File) {
    const csv = decodeCsv(new Uint8Array(await file.arrayBuffer()));
    setCsvText(csv);
    await previewCsv(csv, {}, true);
  }

  /** Read the CSV with the given choices. `first` = a fresh file: choices saved for the same columns are applied. */
  async function previewCsv(csv: string, options: CsvOptions, first = false) {
    // Only the United States write the month first; the hint counts only when the dates leave it open.
    const hint = navigator.language === "en-US" ? "mdy" : "dmy";
    const res = await fetch("/api/transactions/import/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ csv, options: { dateOrderHint: hint, ...options } }),
    });
    const data = await res.json();
    const found = (data.detected ?? null) as CsvDetected | null;
    const saved = first && found ? loadCsvOptions(found.headers) : null;
    if (saved) {
      await previewCsv(csv, saved);
      return;
    }
    setMode("csv");
    setCsvOptions(options);
    setDetected(found);
    setSkippedRows(data.skippedRows ?? []);
    if (!res.ok) {
      setError(data.error || tr("Could not parse the file"));
      setRows([]);
      setSkipped(0);
      setWarnings([]);
      if (found && found.headers.length > 1) setStep("review"); // the column chooser is there
      return;
    }
    setError("");
    setDetectedLabel("");
    setValidation(null);
    setWarnings(
      data.signAssumed
        ? [
            tr("This file has no negative amounts, so every row was read as an EXPENSE (card exports print charges as positive). If it is a file of income, set “Money spent is written as” to “negative numbers” below."),
          ]
        : [],
    );
    setSkipped(data.skipped ?? 0);
    toReview(data.rows as PreviewRow[]);
  }

  async function changeCsv(options: CsvOptions) {
    setBusy(true);
    try {
      await previewCsv(csvText, options);
      if (detected) saveCsvOptions(detected.headers, options);
    } catch {
      setError(tr("Could not read the file"));
    } finally {
      setBusy(false);
    }
  }

  async function handleFile(file: File) {
    setError("");
    setBusy(true);
    setFileName(file.name);
    setDetectedLabel("");
    setValidation(null);
    setWarnings([]);
    setDetected(null);
    setSkippedRows([]);
    try {
      if (isImageFile(file)) {
        setBusyLabel(tr("Reading the receipt…"));
        await handleReceipt(file);
        return;
      }
      if (isStatementFile(file)) {
        setBusyLabel(tr("Parsing the statement…"));
        const outcome = await handleStatement(file);
        if (outcome === "handled") return;
        if (outcome === "receipt") {
          setBusyLabel(tr("Not a bank statement. Reading it as a receipt…"));
          await handleReceipt(file);
          return;
        }
      }
      setBusyLabel(tr("Reading…"));
      await handleGenericCsv(file);
    } catch {
      setError(tr("Could not read the file"));
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  }

  function setRow(i: number, patch: Partial<ReviewRow>) {
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }

  function setAllInclude(v: boolean) {
    setRows((prev) => prev.map((r) => ({ ...r, include: v })));
  }

  // Apply a file-level currency to every row that didn't carry its own.
  function applyFileCurrency(ccy: string) {
    setFileCurrency(ccy);
    setRows((prev) =>
      prev.map((r) =>
        r.detectedCurrency || r.unratedCurrency ? r : { ...r, resolvedCurrency: ccy },
      ),
    );
  }

  async function commit() {
    if (block) {
      setError(block);
      return;
    }
    if (accountMissing) {
      setError(tr("Choose the account these rows belong to."));
      return;
    }
    const chosen = rows.filter((r) => r.include);
    if (chosen.length === 0) {
      setError(tr("Select at least one row to import"));
      return;
    }
    const unrated = chosen.filter((r) => r.unratedCurrency);
    if (unrated.length > 0) {
      const codes = [...new Set(unrated.map((r) => r.unratedCurrency))].join(", ");
      setError(
        tr("{unrated} row(s) are in {codes}, which has no EUR rate. They cannot be converted. Pick the real currency on each row, untick them, or add the rate to src/lib/currency.ts.", { unrated: unrated.length, codes }),
      );
      return;
    }
    await post(chosen, false);
  }

  async function post(chosen: ReviewRow[], allowMirrors: boolean) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/transactions/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: accountId && !accountMissing ? accountId : null,
          allowMirrors,
          rows: chosen.map((r) => ({
            date: r.date,
            merchant: r.merchant,
            amount: r.amount,
            currency: r.resolvedCurrency,
            type: r.type,
            categoryId: r.categoryId || null,
            userCategorised: r.userCategorised,
            note: r.note,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || tr("Import failed"));
        return;
      }
      const mirrors: HeldMirror[] = data.mirrorsInserted ? [] : (data.suspectedMirrors ?? []);
      if (mirrors.length > 0) {
        // Keep the dialog open: these rows were NOT written and need a decision.
        setHeld({ rows: mirrors.map((m) => chosen[m.index]), imported: data.imported ?? 0 });
        return;
      }
      const ids: string[] = data.ids ?? [];
      if (mode === "receipt" && attachReceipt && receiptFile && ids.length === 1) {
        const fd = new FormData();
        fd.append("file", receiptFile, receiptFile.name);
        const up = await fetch(`/api/transactions/${ids[0]}/attachments`, { method: "POST", body: fd });
        if (!up.ok) {
          const e = await up.json().catch(() => ({}));
          // The row IS saved; only the file failed. Say so instead of closing silently.
          setError(tr("Saved the transaction, but the file was not attached: {error}", { error: e.error || up.status }));
          setStep("upload");
          setRows([]);
          return;
        }
      }
      onImported();
    } catch {
      setError(tr("Network error"));
    } finally {
      setBusy(false);
    }
  }

  const includedCount = rows.filter((r) => r.include).length;
  const anyUndetected = rows.some((r) => !r.detectedCurrency);

  const accountPicker = (
    <>
      <label htmlFor="import-account" className="block text-sm text-ink-soft mb-1">
        {tr("Import into account")}
      </label>
      <select
        id="import-account"
        value={accountId}
        onChange={(e) => {
          setAccountId(e.target.value);
          setError("");
        }}
        className={cn("input-field", accountMissing && "border-coral")}
      >
        {accounts.length > 0 && (
          <option value={CHOOSE_ACCOUNT} disabled>
            {tr("Choose an account…")}
          </option>
        )}
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
        <option value="">{tr("No account (balances stay as they are)")}</option>
      </select>
    </>
  );

  return (
    <Modal
      title={
        mode === "receipt" ? tr("Receipt — check and save") : tr("Import transactions")
      }
      onClose={onClose}
      wide={step === "review"}
    >
      {error && (
        <p className="text-sm text-coral bg-coral/10 rounded-lg p-3 mb-4">
          {error}
        </p>
      )}

      {held && (
        <div className="text-sm bg-coral/10 rounded-lg p-3 mb-4">
          <p className="text-coral font-medium">
            {trx("{imported} imported. {rows} row(s) held back. The account already holds the same date and amount with the OPPOSITE sign.", { imported: held.imported, rows: held.rows.length })}
          </p>
          <p className="text-ink-soft mt-1">
            {tr("Usually a sign fix: if the statement prints only this row, the existing one is the phantom — correct its type instead of adding a second row. Import them only for a genuine same-day pair.")}
          </p>
          <ul className="mt-2 text-xs text-ink-soft space-y-0.5">
            {held.rows.map((r, i) => (
              <li key={i}>
                {formatDate(r.date)} · {r.type === "INCOME" ? "+" : "−"}
                {formatAmount(r.amount, r.resolvedCurrency)} · {r.merchant}
              </li>
            ))}
          </ul>
          <div className="flex gap-2 pt-3">
            <button onClick={onImported} className="btn-secondary flex-1" disabled={busy}>
              {tr("Leave them out")}
            </button>
            <button
              onClick={() => {
                const again = held.rows;
                setHeld(null);
                void post(again, true);
              }}
              className="btn-primary flex-1"
              disabled={busy}
            >
              {tr("Import them anyway")}
            </button>
          </div>
        </div>
      )}

      {step === "upload" && (
        <div>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.pdf,.zip,.md,.jpg,.jpeg,.png,.webp,.heic,text/csv,text/plain,application/pdf,image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
            }}
          />
          <div className="mb-4">{accountPicker}</div>
          <button
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className="w-full border-2 border-dashed border-line rounded-xl py-12 flex flex-col items-center gap-3 text-ink-soft hover:border-accent-green/40 hover:text-ink transition-colors"
          >
            <UploadCloud size={36} className="text-accent-green" />
            <span className="font-medium">
              {busy ? busyLabel || tr("Reading…") : tr("Choose a file")}
            </span>
            <span className="text-xs text-ink-muted">
              {tr("Statement PDF · bank CSV export · receipt photo")}
            </span>
          </button>
          <div className="text-xs text-ink-muted mt-4 space-y-1.5">
            <p>
              {trx("{part}: statements of Revolut, Wise, American Express (DE, UK) and Trading 212 are read from the file itself. Any other bank: export a CSV. Each file is checked against the totals the statement prints; you see the verdict before anything is written.", { part: <span className="text-ink-soft">{tr("Statements")}</span> })}
            </p>
            <p>
              {trx("{part}: a photo or scan is read by the local vision model on this machine. It comes back as a draft for you to confirm.", { part: <span className="text-ink-soft">{tr("Receipts")}</span> })}
            </p>
            <p>
              {trx("{part}: export your transactions as CSV. Columns, currency, number and date format are detected, and you can correct each of them before anything is saved. Your choices are kept for the next file from the same bank.", { part: <span className="text-ink-soft">{tr("Any other bank")}</span> })}
            </p>
          </div>
        </div>
      )}

      {step === "review" && (
        <div>
          {detectedLabel && (
            <div className="mb-3 rounded-lg border border-line bg-raise/60 px-3 py-2">
              <p className="text-sm text-ink-soft">
                {trx("Detected: {part}", { part: <span className="text-ink">{detectedLabel}</span> })}
              </p>
              {/* The reconciliation verdict. A statement whose rows don't add up
                  to its own printed totals cannot be imported; the sentence below says why. */}
              {validation?.detail && !block && (
                <p className={cn("text-xs mt-1 tabular-nums", validation.checked && validation.ok ? "text-accent-green" : "text-ink-muted")}>
                  {validation.checked && validation.ok ? tr("✓ Matches the statement: ") : ""}
                  {validation.detail}
                </p>
              )}
              {warnings.map((w, i) => (
                <p key={i} className="text-xs text-ink-muted mt-1">
                  {w}
                </p>
              ))}
            </div>
          )}
          {block && (
            <p role="alert" className="mb-3 rounded-lg bg-coral/10 p-3 text-sm text-coral" data-testid="import-blocked">
              {block}
            </p>
          )}
          {!block && noTotals && (
            <p className="mb-3 text-sm text-ink-soft" data-testid="no-totals">
              {noTotals}
            </p>
          )}
          {mode === "csv" && warnings.length > 0 && (
            <div className="mb-3 rounded-lg border border-line bg-raise/60 px-3 py-2">
              {warnings.map((w, i) => (
                <p key={i} className="text-xs text-ink-soft">
                  {w}
                </p>
              ))}
            </div>
          )}
          {mode === "csv" && detected && (
            <CsvColumns
              key={fileName}
              detected={detected}
              options={csvOptions}
              skipped={skippedRows}
              failed={rows.length === 0}
              disabled={busy}
              onChange={changeCsv}
            />
          )}
          {!block && (
          <>
          {accountMissing && <div className="mb-3" data-testid="review-account">{accountPicker}</div>}
          <div className="flex items-center justify-between mb-3 text-sm flex-wrap gap-2">
            <span className="flex items-center gap-2 text-ink-soft">
              <FileText size={16} />{trx("  {fileName} · {part} of {rows} selected{skipped}", { fileName, part: <span className="text-ink">{includedCount}</span>, rows: rows.length, skipped: skipped > 0 && (
                <span className="text-ink-muted">{trx("· {skipped} skipped", { skipped })}</span>
              ) })}
            </span>
            <div className="flex items-center gap-3">
              {anyUndetected && (
                <label className="flex items-center gap-1.5 text-xs text-ink-soft">
                  {trx("Default currency{part}", { part: <select
                    value={fileCurrency}
                    onChange={(e) => applyFileCurrency(e.target.value)}
                    className="bg-transparent border border-line rounded-md px-1.5 py-0.5 text-xs focus:outline-none focus:border-accent-green"
                  >
                    {pickerCurrencies(fileCurrency).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select> })}
                </label>
              )}
              <button
                onClick={() => setAllInclude(true)}
                className="text-xs text-accent-green"
              >
                {tr("All")}
              </button>
              <button
                onClick={() => setAllInclude(false)}
                className="text-xs text-ink-muted"
              >
                {tr("None")}
              </button>
            </div>
          </div>

          <div className="max-h-[50vh] overflow-auto rounded-lg border border-line">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-raise">
                <tr className="text-left text-ink-muted border-b border-line">
                  <th className="px-3 py-2 w-8"></th>
                  <th className="px-3 py-2 font-medium">{tr("Date")}</th>
                  <th className="px-3 py-2 font-medium">{tr("Merchant")}</th>
                  <th className="px-3 py-2 font-medium">{tr("Category")}</th>
                  <th className="px-3 py-2 font-medium">{tr("Ccy")}</th>
                  <th className="px-3 py-2 font-medium text-right">{tr("Amount")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr
                    key={i}
                    className={cn(
                      "border-b border-line",
                      !r.include && "opacity-40",
                    )}
                  >
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={r.include}
                        onChange={(e) =>
                          setRow(i, { include: e.target.checked })
                        }
                        className="accent-coral"
                      />
                    </td>
                    {/* A statement's rows are reconciled — editing them would
                        break the arithmetic that was just verified. A receipt
                        has no such check, so its one row stays editable. */}
                    <td className="px-3 py-2 whitespace-nowrap text-ink-soft">
                      {mode === "receipt" ? (
                        <input
                          type="date"
                          value={r.date}
                          onChange={(e) => setRow(i, { date: e.target.value })}
                          className="bg-transparent border border-line rounded-md px-1.5 py-1 text-xs focus:outline-none focus:border-accent-green"
                        />
                      ) : (
                        formatDate(r.date)
                      )}
                    </td>
                    <td className="px-3 py-2 truncate max-w-[200px]">
                      {mode === "receipt" ? (
                        <input
                          type="text"
                          value={r.merchant}
                          onChange={(e) =>
                            setRow(i, { merchant: e.target.value })
                          }
                          className="w-full bg-transparent border border-line rounded-md px-2 py-1 text-xs focus:outline-none focus:border-accent-green"
                        />
                      ) : (
                        r.merchant
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <select
                        value={r.categoryId}
                        onChange={(e) =>
                          setRow(i, { categoryId: e.target.value, userCategorised: true })
                        }
                        className="bg-transparent border border-line rounded-md px-2 py-1 text-xs text-ink-soft max-w-[150px] focus:outline-none focus:border-accent-green"
                      >
                        <option value="">{tr("Uncategorised")}</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      <select
                        value={r.resolvedCurrency}
                        onChange={(e) =>
                          setRow(i, {
                            resolvedCurrency: e.target.value,
                            detectedCurrency: true,
                            unratedCurrency: null,
                          })
                        }
                        title={
                          r.unratedCurrency
                            ? tr("File says {unratedCurrency}. No EUR rate. Pick the real currency.", { unratedCurrency: r.unratedCurrency })
                            : undefined
                        }
                        className={cn(
                          "bg-transparent border rounded-md px-1.5 py-1 text-xs focus:outline-none focus:border-accent-green",
                          r.unratedCurrency ? "border-coral text-coral" : "border-line text-ink-soft",
                        )}
                      >
                        {r.unratedCurrency && (
                          <option value={r.resolvedCurrency}>{trx("{unratedCurrency} — no rate", { unratedCurrency: r.unratedCurrency })}</option>
                        )}
                        {/* a rated code outside the manual seven (a PLN pocket) keeps its own option */}
                        {pickerCurrencies(r.resolvedCurrency).map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td
                      className={cn(
                        "px-3 py-2 text-right tabular-nums whitespace-nowrap",
                        r.type === "INCOME"
                          ? "text-accent-green"
                          : "text-ink",
                      )}
                    >
                      {mode === "receipt" ? (
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={r.amount}
                          onChange={(e) =>
                            setRow(i, {
                              amount: Math.abs(Number(e.target.value)) || 0,
                            })
                          }
                          className="w-28 bg-transparent border border-line rounded-md px-2 py-1 text-xs text-right tabular-nums focus:outline-none focus:border-accent-green"
                        />
                      ) : (
                        <>
                          {r.type === "INCOME" ? "+" : "−"}
                          {formatAmount(r.amount, r.resolvedCurrency)}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {mode === "receipt" && receiptFile && (
            <label className="flex items-center gap-2 text-sm text-ink-soft pt-4" data-testid="attach-receipt">
              <input type="checkbox" checked={attachReceipt} onChange={(e) => setAttachReceipt(e.target.checked)} />
              {trx("Attach the file ({name}) to the transaction — it then counts as its receipt", { name: receiptFile.name })}
            </label>
          )}
          </>
          )}
          <div className="flex gap-2 pt-4">
            <button
              onClick={() => {
                setStep("upload");
                setRows([]);
                setError("");
              }}
              className="btn-secondary flex-1"
            >
              {tr("Back")}
            </button>
            {!block && (
              <button
                onClick={commit}
                className="btn-primary flex-1"
                disabled={busy || includedCount === 0 || accountMissing}
              >
                {busy ? tr("Importing…") : tr("Import {includedCount}", { includedCount })}
              </button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
