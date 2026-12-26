"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Pencil, Trash2, CalendarPlus, Repeat } from "lucide-react";
import { formatAmount, formatDate, formatDateShort, cn } from "@/lib/utils";
import { pickerCurrencies, mainCurrency } from "@/lib/currency";
import { Modal } from "./Modal";
import type { CatLite } from "./TransactionsClient";
import type { RuleStatus, RuleStatusKind, StatusSummary } from "@/lib/recurring-status";
import { tr, trx, lazy } from "@/lib/i18n";

export interface RecurringRow {
  id: string;
  merchant: string;
  amount: number;
  currency: string;
  type: "EXPENSE" | "INCOME";
  cadence: "WEEKLY" | "MONTHLY" | "QUARTERLY" | "YEARLY";
  nextDate: string;
  endDate: string | null;
  ended: boolean; // resolved on the server — comparing to `now` during render is impure
  active: boolean;
  categoryId: string | null;
  categoryName: string | null;
  categoryColor: string | null;
  accountId: string | null;
  accountName: string | null;
  accountColor: string | null;
  /** The latest linked charge moved > 5 % and > an amount off the rule amount. */
  priceChange: { from: number; to: number; pct: number } | null;
  /** Due / paid / missed for the latest expected occurrence (server-resolved); null = nothing to judge. */
  status: RuleStatus | null;
}

/** Minimal account shape the recurring form needs. */
export interface AcctLite {
  id: string;
  name: string;
  color: string;
}

const CADENCE_LABEL: Record<string, string> = lazy({
  WEEKLY: "Weekly",
  MONTHLY: "Monthly",
  QUARTERLY: "Quarterly",
  YEARLY: "Yearly",
});

// paid = mint, due = sea, missed = coral, unknown / upcoming = neutral.
const STATUS_CHIP: Record<RuleStatusKind, { label: string; cls: string }> = lazy({
  paid: { label: "paid", cls: "text-mint border-mint/25 bg-mint/10" },
  due: { label: "due", cls: "text-sea border-sea/25 bg-sea/10" },
  missed: { label: "missed", cls: "text-coral border-coral/25 bg-coral/10" },
  unknown: { label: "not yet importable", cls: "text-ink-muted border-line bg-ink/[0.04]" },
  upcoming: { label: "upcoming", cls: "text-ink-soft border-line bg-ink/[0.04]" },
});

// the browser's own calendar day (a UTC date is yesterday for the first hours after midnight in the home country)
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const emptyForm = () => ({
  merchant: "",
  amount: "",
  currency: mainCurrency(),
  type: "EXPENSE" as "EXPENSE" | "INCOME",
  cadence: "MONTHLY" as RecurringRow["cadence"],
  nextDate: today(),
  endDate: "",
  categoryId: "",
  accountId: "",
  active: true,
});

export function RecurringClient({
  rules,
  categories,
  accounts,
  summary,
  statusFilter,
}: {
  rules: RecurringRow[];
  categories: CatLite[];
  accounts: AcctLite[];
  summary: StatusSummary;
  /** `/recurring?status=missed` shows only those rows; null = every rule. */
  statusFilter: RuleStatusKind | null;
}) {
  const router = useRouter();
  const filtered = statusFilter ? rules.filter((r) => r.status?.status === statusFilter) : rules;
  // Ended and paused rules are history: hidden behind one toggle .
  const [showOld, setShowOld] = useState(false);
  const oldCount = filtered.filter((r) => r.ended || !r.active).length;
  const shown = showOld ? filtered : filtered.filter((r) => !r.ended && r.active);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringRow | null>(null);
  const [form, setForm] = useState(emptyForm());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function openAdd() {
    setEditing(null);
    setForm(emptyForm());
    setError("");
    setOpen(true);
  }

  function openEdit(r: RecurringRow) {
    setEditing(r);
    setForm({
      merchant: r.merchant,
      amount: String(r.amount),
      currency: r.currency,
      type: r.type,
      cadence: r.cadence,
      nextDate: r.nextDate.slice(0, 10),
      endDate: r.endDate ? r.endDate.slice(0, 10) : "",
      categoryId: r.categoryId ?? "",
      accountId: r.accountId ?? "",
      active: r.active,
    });
    setError("");
    setOpen(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const amount = parseFloat(form.amount);
    if (!form.merchant.trim()) return setError(tr("Merchant is required"));
    if (!Number.isFinite(amount) || amount <= 0)
      return setError(tr("Enter an amount greater than 0"));
    setBusy(true);
    try {
      const body = {
        merchant: form.merchant.trim(),
        amount,
        currency: form.currency,
        type: form.type,
        cadence: form.cadence,
        nextDate: form.nextDate,
        endDate: form.endDate || null,
        categoryId: form.categoryId || null,
        accountId: form.accountId || null,
        active: form.active,
      };
      const res = await fetch(
        editing ? `/api/recurring/${editing.id}` : "/api/recurring",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || tr("Save failed"));
        return;
      }
      setOpen(false);
      router.refresh();
    } catch {
      setError(tr("Network error"));
    } finally {
      setBusy(false);
    }
  }

  async function remove(r: RecurringRow) {
    if (!confirm(tr("Delete recurring \"{merchant}\"?", { merchant: r.merchant }))) return;
    const res = await fetch(`/api/recurring/${r.id}`, { method: "DELETE" }).catch(() => null);
    if (!res || !res.ok) return alert(tr("Delete failed"));
    router.refresh();
  }

  async function logNow(r: RecurringRow) {
    const res = await fetch(`/api/recurring/${r.id}/post`, { method: "POST" }).catch(() => null);
    if (!res || !res.ok) {
      // 409 = inactive rule, ended rule, or already logged for that date — say so instead of doing nothing
      const data = res ? await res.json().catch(() => ({})) : {};
      return alert(data.error || tr("Log failed"));
    }
    router.refresh();
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <p className="text-sm text-ink-soft tabular-nums" data-testid="status-summary">
          <span className="text-mint font-medium">{trx("{paid} paid", { paid: summary.paid })}</span>
          {" · "}
          <span className="text-sea font-medium">{trx("{due} due", { due: summary.due })}</span>
          {" · "}
          <span className={cn("font-medium", summary.missed > 0 ? "text-coral" : "text-ink-soft")}>
            {trx("{missed} missed", { missed: summary.missed })}
          </span>
          {" · "}
          <span className="text-ink-muted">{trx("{unknown} not yet importable", { unknown: summary.unknown })}</span>
          {statusFilter && (
            <>
              {trx(" · showing {status} only · ", { status: <span className="font-medium">{STATUS_CHIP[statusFilter].label}</span> })}
              <Link href="/recurring" className="text-coral">
                {tr("show all")}
              </Link>
            </>
          )}
        </p>
        <button
          onClick={openAdd}
          className="btn-primary flex items-center gap-2 text-sm"
        >
          <Plus size={16} />{tr(" Add recurring")}
        </button>
      </div>

      {shown.length === 0 && statusFilter ? (
        <div className="card p-10 text-center text-ink-muted">
          {trx("No rule is {label} right now.", { label: STATUS_CHIP[statusFilter].label })}
        </div>
      ) : rules.length === 0 ? (
        <div className="card p-10 text-center text-ink-muted">
          <Repeat size={28} className="mx-auto mb-3 text-ink-muted" />
          {tr("No recurring bills yet. Add rent, subscriptions or salary to see them on the dashboard.")}
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-ink-muted border-b border-line">
                  <th className="px-4 py-3 font-medium">{tr("Merchant")}</th>
                  <th className="px-4 py-3 font-medium">{tr("Category")}</th>
                  <th className="px-4 py-3 font-medium">{tr("Cadence")}</th>
                  <th className="px-4 py-3 font-medium">{tr("Next")}</th>
                  <th className="px-4 py-3 font-medium">{tr("Status")}</th>
                  <th className="px-4 py-3 font-medium text-right">{tr("Amount")}</th>
                  <th className="px-4 py-3 font-medium w-32"></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr
                    key={r.id}
                    className={cn(
                      "border-b border-line hover:bg-ink/[0.03]",
                      !r.active && "opacity-50",
                    )}
                  >
                    <td className="px-4 py-2.5">
                      <span className="flex items-center gap-2 flex-wrap">
                        {r.merchant}
                        {!r.active && !r.ended && (
                          <span className="text-xs text-ink-muted border border-line px-1.5 py-0.5 rounded">
                            {tr("paused")}
                          </span>
                        )}
                        {r.accountName && (
                          <span className="inline-flex items-center gap-1 text-xs text-ink-muted bg-ink/[0.04] px-1.5 py-0.5 rounded">
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{ background: r.accountColor ?? "#64748b" }}
                            />
                            {r.accountName}
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="flex items-center gap-2 text-ink-soft">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ background: r.categoryColor ?? "#64748b" }}
                        />
                        {r.categoryName ?? tr("Uncategorised")}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-ink-soft">
                      {CADENCE_LABEL[r.cadence]}
                    </td>
                    <td className="px-4 py-2.5 text-ink-soft whitespace-nowrap">
                      {formatDate(r.nextDate)}
                      {r.endDate && (
                        <span
                          className={cn(
                            "block text-xs ",
                            r.ended ? "text-coral" : "text-ink-muted",
                          )}
                        >
                          {r.ended ? tr("ended {date}", { date: formatDate(r.endDate) }) : tr("ends {date}", { date: formatDate(r.endDate) })}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {r.status ? (
                        <>
                          <span
                            className={cn(
                              "inline-block text-xs border px-1.5 py-0.5 rounded",
                              STATUS_CHIP[r.status.status].cls,
                            )}
                            title={tr("Expected {expectedDate}", { expectedDate: formatDate(r.status.expectedDate) })}
                            data-testid="rule-status"
                          >
                            {STATUS_CHIP[r.status.status].label}
                          </span>
                          <span className="block text-xs text-ink-muted mt-0.5 tabular-nums">
                            {r.status.matched
                              ? `${formatDateShort(r.status.matched.date)} · ${formatAmount(r.status.matched.amount, r.status.matched.currency)}`
                              : tr("expected {date}", { date: formatDateShort(r.status.expectedDate) })}
                          </span>
                        </>
                      ) : (
                        <span className="text-ink-muted">—</span>
                      )}
                    </td>
                    <td
                      className={cn(
                        "px-4 py-2.5 text-right tabular-nums font-medium",
                        r.type === "INCOME"
                          ? "text-accent-green"
                          : "text-ink",
                      )}
                    >
                      {r.type === "INCOME" ? "+" : "−"}
                      {formatAmount(r.amount, r.currency)}
                      {r.priceChange && (
                        <span
                          className={cn(
                            "block text-xs font-normal",
                            r.priceChange.pct > 0 ? "text-coral" : "text-accent-green",
                          )}
                          title={tr("Last linked charge {to} vs the rule's {from} — edit the rule to follow it", { to: formatAmount(r.priceChange.to, r.currency), from: formatAmount(r.priceChange.from, r.currency) })}
                          data-testid="price-change"
                        >
                          {trx("last {to} ({x}{pct} %)", { to: formatAmount(r.priceChange.to, r.currency), x: r.priceChange.pct > 0 ? "+" : "", pct: Math.round(r.priceChange.pct * 1000) / 10 })}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => logNow(r)}
                          title={tr("Log this now (posts a transaction)")}
                          className="p-1.5 rounded-md text-ink-muted hover:text-accent-green hover:bg-ink/[0.04]"
                        >
                          <CalendarPlus size={15} />
                        </button>
                        <button
                          onClick={() => openEdit(r)}
                          className="p-1.5 rounded-md text-ink-muted hover:text-ink hover:bg-ink/[0.04]"
                          aria-label={tr("Edit")}
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          onClick={() => remove(r)}
                          className="p-1.5 rounded-md text-ink-muted hover:text-coral hover:bg-ink/[0.04]"
                          aria-label={tr("Delete")}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {oldCount > 0 && (
            <button
              type="button"
              onClick={() => setShowOld((v) => !v)}
              className="w-full px-4 py-3 text-left text-xs font-medium text-ink-muted hover:text-ink border-t border-line"
            >
              {showOld ? tr("Hide {n} ended or paused", { n: oldCount }) : tr("Show {n} ended or paused", { n: oldCount })}
            </button>
          )}
        </div>
      )}

      {open && (
        <Modal
          title={editing ? tr("Edit recurring bill") : tr("Add recurring bill")}
          onClose={() => setOpen(false)}
        >
          <form onSubmit={submit} className="space-y-4">
            {error && (
              <p className="text-sm text-coral bg-coral/10 rounded-lg p-3">
                {error}
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setForm({ ...form, type: "EXPENSE" })}
                className={cn(
                  "py-2 rounded-lg text-sm font-medium border transition-colors",
                  form.type === "EXPENSE"
                    ? "bg-accent-orange/15 border-accent-orange/40 text-accent-orange"
                    : "border-line text-ink-soft hover:bg-ink/[0.04]",
                )}
              >
                {tr("Expense")}
              </button>
              <button
                type="button"
                onClick={() => setForm({ ...form, type: "INCOME" })}
                className={cn(
                  "py-2 rounded-lg text-sm font-medium border transition-colors",
                  form.type === "INCOME"
                    ? "bg-accent-green/15 border-accent-green/40 text-accent-green"
                    : "border-line text-ink-soft hover:bg-ink/[0.04]",
                )}
              >
                {tr("Income")}
              </button>
            </div>
            <div>
              <label className="block text-sm text-ink-soft mb-1">
                {tr("Merchant")}
              </label>
              <input
                value={form.merchant}
                onChange={(e) => setForm({ ...form, merchant: e.target.value })}
                className="input-field"
                placeholder={tr("e.g. Netflix")}
                required
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("Amount")}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  className="input-field"
                  placeholder="0.00"
                  required
                />
              </div>
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("Currency")}
                </label>
                <select
                  value={form.currency}
                  onChange={(e) =>
                    setForm({ ...form, currency: e.target.value })
                  }
                  className="input-field"
                >
                  {pickerCurrencies(form.currency).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("Next date")}
                </label>
                <input
                  type="date"
                  value={form.nextDate}
                  onChange={(e) =>
                    setForm({ ...form, nextDate: e.target.value })
                  }
                  className="input-field"
                  required
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {trx("End date {part}", { part: <span className="text-ink-muted">{tr("(optional)")}</span> })}
                </label>
                <input
                  type="date"
                  value={form.endDate}
                  onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                  className="input-field"
                />
                <p className="text-xs text-ink-muted mt-1">
                  {tr("Last payment. Blank = runs indefinitely.")}
                </p>
              </div>
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {trx("Account {part}", { part: <span className="text-ink-muted">{tr("(optional)")}</span> })}
                </label>
                <select
                  value={form.accountId}
                  onChange={(e) =>
                    setForm({ ...form, accountId: e.target.value })
                  }
                  className="input-field"
                >
                  <option value="">{tr("— none (personal) —")}</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-ink-muted mt-1">
                  {tr("Sets which scope this rule counts under.")}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("Cadence")}
                </label>
                <select
                  value={form.cadence}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      cadence: e.target.value as RecurringRow["cadence"],
                    })
                  }
                  className="input-field"
                >
                  <option value="WEEKLY">{tr("Weekly")}</option>
                  <option value="MONTHLY">{tr("Monthly")}</option>
                  <option value="QUARTERLY">{tr("Quarterly")}</option>
                  <option value="YEARLY">{tr("Yearly")}</option>
                </select>
              </div>
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("Category")}
                </label>
                <select
                  value={form.categoryId}
                  onChange={(e) =>
                    setForm({ ...form, categoryId: e.target.value })
                  }
                  className="input-field"
                >
                  <option value="">{tr("Uncategorised")}</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {editing && (
              <label className="flex items-center gap-2 text-sm text-ink-soft">
                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={(e) =>
                    setForm({ ...form, active: e.target.checked })
                  }
                  className="accent-coral"
                />
                {tr("Active")}
              </label>
            )}
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="btn-secondary flex-1"
              >
                {tr("Cancel")}
              </button>
              <button type="submit" className="btn-primary flex-1" disabled={busy}>
                {busy ? tr("Saving…") : editing ? tr("Save") : tr("Add")}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
