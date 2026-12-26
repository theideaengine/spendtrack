"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Trash2, FileText, Hand, Lock } from "lucide-react";
import { formatMoney, formatAmount, formatDate, cn } from "@/lib/utils";
import { pickerCurrencies, mainCurrency } from "@/lib/currency";
import { ageDays, balanceState, STALE_DAYS, type BalanceState } from "@/lib/balances";
import type { BalanceRow } from "@/lib/money-data";
import { Modal } from "./Modal";
import { tr, trx, trn } from "@/lib/i18n";
import { codeLabelLower } from "@/lib/labels";

const STATE_STYLE: Record<BalanceState, string> = {
  fresh: "bg-mint/15 text-mint",
  stale: "bg-warn/20 text-coral",
  missing: "bg-coral/15 text-coral",
};

export function BalancesClient({ rows, today }: { rows: BalanceRow[]; today: string }) {
  const router = useRouter();
  const [editing, setEditing] = useState<BalanceRow | null>(null);
  const [form, setForm] = useState({ balance: "", currency: mainCurrency(), asOf: today, held: false, earmark: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const states = rows.map((r) => balanceState(r.asOf, today));
  const missing = rows.filter((_, i) => states[i] === "missing");
  const stale = rows.filter((_, i) => states[i] === "stale");
  const knownEur = rows.reduce((s, r) => s + (r.eur ?? 0), 0);

  function openEdit(r: BalanceRow) {
    setEditing(r);
    setForm({
      balance: r.balance != null ? r.balance.toFixed(2) : "",
      currency: r.currency ?? r.accountCurrency,
      asOf: r.asOf ?? today,
      held: r.earmark != null,
      earmark: r.earmark ?? "",
    });
    setError("");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const balance = Number(form.balance.replace(",", "."));
    const balanceTyped = form.balance.trim() !== "";
    if (balanceTyped && !Number.isFinite(balance)) return setError(tr("Enter the balance as a number"));
    if (!balanceTyped && editing.balance != null) return setError(tr("Enter the balance as a number"));
    const earmark = form.held ? form.earmark.trim() || tr("Set aside") : null;
    const earmarkChanged = earmark !== editing.earmark;
    const balanceChanged =
      balanceTyped &&
      (editing.balance == null ||
        Math.abs(balance - editing.balance) >= 0.005 ||
        form.currency !== editing.currency ||
        form.asOf !== editing.asOf);
    if (!earmarkChanged && !balanceChanged) {
      setEditing(null);
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (earmarkChanged) {
        const res = await fetch(`/api/accounts/${editing.accountId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ earmark }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setError(data.error || tr("Save failed"));
          return;
        }
      }
      if (balanceChanged) {
        const res = await fetch("/api/account-balances", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accountId: editing.accountId, asOf: form.asOf, balance, currency: form.currency }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setError(data.error || tr("Save failed"));
          return;
        }
      }
      setEditing(null);
      router.refresh();
    } catch {
      setError(tr("Network error"));
    } finally {
      setBusy(false);
    }
  }

  async function remove(r: BalanceRow) {
    if (!r.balanceId) return;
    const question = tr("Delete the {account} balance of {date}?", { account: r.name, date: formatDate(r.asOf) });
    const after = r.stored > 1 ? tr("The account goes back to its previous balance.") : tr("The account then has no balance.");
    if (!confirm(`${question} ${after}`)) return;
    await fetch(`/api/account-balances/${r.balanceId}`, { method: "DELETE" });
    router.refresh();
  }

  return (
    <div>
      <div className="card p-4 mb-4 flex flex-wrap items-center gap-x-8 gap-y-2 text-sm">
        <div>
          <span className="text-ink-soft">{tr("Cash accounts")}</span>{" "}
          <span className="font-semibold">{rows.length}</span>
        </div>
        <div>
          <span className="text-ink-soft">{tr("Stored balances ≈")}</span>{" "}
          <span className="font-semibold tabular-nums">{formatMoney(knownEur)}</span>
          <span className="text-ink-muted text-xs">{tr(" (at each as-of date)")}</span>
        </div>
        <div className={cn(missing.length ? "text-coral font-semibold" : "text-ink-soft")}>
          {trx("{missing} missing", { missing: missing.length })}
        </div>
        <div className={cn(stale.length ? "text-coral font-semibold" : "text-ink-soft")}>
          {trx("{stale} stale (>{STALEDAYS} days)", { stale: stale.length, STALEDAYS: STALE_DAYS })}
        </div>
        <Link href="/dashboard" className="ml-auto text-accent-green hover:underline">
          {tr("Overview →")}
        </Link>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-ink-muted text-xs border-b border-line">
              <th className="p-3 font-medium">{tr("Account")}</th>
              <th className="p-3 font-medium text-right">{tr("Balance")}</th>
              <th className="p-3 font-medium">{tr("As of")}</th>
              <th className="p-3 font-medium">{tr("Source")}</th>
              <th className="p-3" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const st = states[i];
              return (
                <tr key={r.accountId} className="border-b border-line last:border-0 group" data-testid="balance-row">
                  <td className="p-3">
                    <div className="font-semibold">{r.name}</div>
                    {r.earmark && (
                      <span
                        className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded text-xs font-medium bg-sea/10 text-sea-deep"
                        title={tr("Held back: not counted as drawable cash on the dashboard")}
                      >
                        <Lock size={11} />{trx(" set aside · {earmark}", { earmark: r.earmark })}
                      </span>
                    )}
                    <div className="text-xs text-ink-muted">
                      {[r.institution, codeLabelLower(r.type), r.company]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </td>
                  <td className="p-3 text-right tabular-nums">
                    {r.balance != null && r.currency ? (
                      <>
                        <div className={cn("font-semibold", r.balance < 0 ? "text-coral" : "text-ink")}>
                          {formatAmount(r.balance, r.currency)}
                        </div>
                        {r.currency !== mainCurrency() && r.eur != null && (
                          <div className="text-xs text-ink-muted">≈{formatMoney(r.eur)}</div>
                        )}
                      </>
                    ) : (
                      <span className="font-semibold text-coral">{tr("missing")}</span>
                    )}
                  </td>
                  <td className="p-3 whitespace-nowrap">
                    <div>{r.asOf ? formatDate(r.asOf) : "—"}</div>
                    <span className={cn("inline-block mt-0.5 px-1.5 py-0.5 rounded text-xs font-medium", STATE_STYLE[st])}>
                      {st === "missing" ? tr("missing") : st === "stale" ? trn("stale · {n} day", "stale · {n} days", ageDays(r.asOf!, today), { n: ageDays(r.asOf!, today) }) : trn("{n} day old", "{n} days old", ageDays(r.asOf!, today), { n: ageDays(r.asOf!, today) })}
                    </span>
                  </td>
                  <td className="p-3 text-xs text-ink-soft max-w-[18rem]">
                    {r.origin === "STATEMENT" ? (
                      <span className="flex items-start gap-1.5 break-all">
                        <FileText size={13} className="shrink-0 mt-0.5" /> {r.source}
                      </span>
                    ) : r.origin === "MANUAL" ? (
                      <span className="flex items-center gap-1.5">
                        <Hand size={13} />{tr(" manual")}
                      </span>
                    ) : (
                      <span className="text-ink-muted">{tr("no printed closing balance on file")}</span>
                    )}
                  </td>
                  <td className="p-3 whitespace-nowrap text-right">
                    <button
                      onClick={() => openEdit(r)}
                      className="p-1.5 rounded-md text-ink-muted hover:text-ink hover:bg-ink/[0.04]"
                      aria-label={tr("Edit {name} balance", { name: r.name })}
                    >
                      <Pencil size={15} />
                    </button>
                    {r.balanceId && (
                      <button
                        onClick={() => remove(r)}
                        className="p-1.5 rounded-md text-ink-muted hover:text-coral hover:bg-ink/[0.04]"
                        aria-label={tr("Delete {name} balance", { name: r.name })}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-ink-muted mt-4">
        {tr("A card's balance is what you owe, so it is negative. Type the closing balance of your latest statement. Investment accounts are listed under Net worth.")}
      </p>

      {editing && (
        <Modal title={tr("{name} — balance", { name: editing.name })} onClose={() => setEditing(null)}>
          <form onSubmit={submit} className="space-y-4">
            {error && <p className="text-sm text-coral bg-coral/10 rounded-lg p-3">{error}</p>}
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="block text-sm text-ink-soft mb-1">{tr("Balance")}</label>
                <input
                  value={form.balance}
                  onChange={(e) => setForm({ ...form, balance: e.target.value })}
                  className="input-field tabular-nums"
                  inputMode="decimal"
                  placeholder={tr("e.g. 1234.56 (card: -250.00)")}
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-sm text-ink-soft mb-1">{tr("Currency")}</label>
                <select
                  value={form.currency}
                  onChange={(e) => setForm({ ...form, currency: e.target.value })}
                  className="input-field"
                >
                  {pickerCurrencies(form.currency).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-sm text-ink-soft mb-1">{tr("As of")}</label>
              <input
                type="date"
                value={form.asOf}
                max={today}
                onChange={(e) => setForm({ ...form, asOf: e.target.value })}
                className="input-field"
                required
              />
              <p className="text-xs text-ink-muted mt-1">
                {tr("Same date as the stored one = replace it. A newer date = a newer balance; the old one stays as history.")}
              </p>
            </div>
            <div className="border-t border-line pt-3">
              <label className="flex items-center gap-2 text-sm text-ink-soft">
                <input
                  type="checkbox"
                  checked={form.held}
                  onChange={(e) => setForm({ ...form, held: e.target.checked })}
                />
                {tr("This money is set aside")}
              </label>
              {form.held && (
                <input
                  value={form.earmark}
                  onChange={(e) => setForm({ ...form, earmark: e.target.value })}
                  className="input-field mt-2"
                  placeholder={tr("What for, e.g. holiday")}
                  maxLength={60}
                />
              )}
              <p className="text-xs text-ink-muted mt-1">
                {tr("A reminder for you; it changes no total.")}
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className="btn-secondary text-sm">
                {tr("Cancel")}
              </button>
              <button type="submit" disabled={busy} className="btn-primary text-sm">
                {busy ? tr("Saving…") : tr("Save")}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
