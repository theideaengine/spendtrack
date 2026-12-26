"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Pencil, Trash2, Landmark, CreditCard, Wallet } from "lucide-react";
import { formatMoney, formatDate, CATEGORY_COLORS, cn } from "@/lib/utils";
import { pickerCurrencies, mainCurrency } from "@/lib/currency";
import { Modal } from "./Modal";
import { tr, trx, trnx } from "@/lib/i18n";
import { codeLabel, codeLabelLower } from "@/lib/labels";

export interface AccountFull {
  id: string;
  name: string;
  institution: string | null;
  type: "BANK" | "CARD" | "CASH" | "SAVINGS" | "INVESTMENT" | "OTHER";
  company: string | null;
  currency: string;
  color: string;
  isArchived: boolean;
  balanceEur: number;
  /** Printed statement balance (≈EUR), null when none is stored or for broker accounts. */
  realEur?: number | null;
  realAsOf?: string | null;
  count: number;
  lastDate: string | null;
}

const TYPES = ["BANK", "CARD", "CASH", "SAVINGS", "INVESTMENT", "OTHER"] as const;

function typeIcon(t: string) {
  if (t === "CARD") return CreditCard;
  if (t === "CASH") return Wallet;
  return Landmark;
}

const emptyForm = () => ({
  name: "",
  institution: "",
  type: "BANK" as AccountFull["type"],
  company: "",
  currency: mainCurrency(),
  color: CATEGORY_COLORS[0],
  isArchived: false,
});

export function AccountsClient({ accounts }: { accounts: AccountFull[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<AccountFull | null>(null);
  const [form, setForm] = useState(emptyForm());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function openAdd() {
    setEditing(null);
    setForm(emptyForm());
    setError("");
    setOpen(true);
  }

  function openEdit(a: AccountFull) {
    setEditing(a);
    setForm({
      name: a.name,
      institution: a.institution ?? "",
      type: a.type,
      company: a.company ?? "",
      currency: a.currency,
      color: a.color,
      isArchived: a.isArchived,
    });
    setError("");
    setOpen(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!form.name.trim()) return setError(tr("Name is required"));
    setBusy(true);
    try {
      const body: Record<string, unknown> = {
        name: form.name.trim(),
        institution: form.institution.trim() || null,
        type: form.type,
        company: form.company.trim() || null,
        currency: form.currency,
        color: form.color,
      };
      if (editing) body.isArchived = form.isArchived;
      const res = await fetch(
        editing ? `/api/accounts/${editing.id}` : "/api/accounts",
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

  async function remove(a: AccountFull) {
    if (
      !confirm(
        tr("Delete \"{name}\"? Its {count} transaction(s) are kept but unlinked from any account.", { name: a.name, count: a.count }),
      )
    )
      return;
    const res = await fetch(`/api/accounts/${a.id}`, { method: "DELETE" }).catch(() => null);
    if (!res || !res.ok) {
      const data = res ? await res.json().catch(() => ({})) : {};
      alert(data.error || tr("Delete failed"));
      return;
    }
    router.refresh();
  }

  const visible = accounts.filter((a) => !a.isArchived);
  const archivedCount = accounts.length - visible.length;
  // An archived account must stay reachable, or it can never be restored (the Archived tick is in the edit dialog).
  const shown = showArchived ? accounts : visible;
  const totalEur = visible.reduce((s, a) => s + (a.realEur ?? 0), 0);

  return (
    <div>
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div className="text-sm text-ink-soft">
          {trx("Total of the balances on your latest statements: {part}", { part: <span
            className={cn(
              "font-semibold",
              totalEur >= 0 ? "text-accent-green" : "text-coral",
            )}
          >
            ≈{formatMoney(totalEur)}
          </span> })}
        </div>
        <div className="flex items-center gap-2">
          {archivedCount > 0 && (
            <button
              onClick={() => setShowArchived(!showArchived)}
              className="btn-secondary text-sm"
            >
              {showArchived ? tr("Hide archived") : tr("Show archived ({archivedCount})", { archivedCount })}
            </button>
          )}
          <button
            onClick={openAdd}
            className="btn-primary flex items-center gap-2 text-sm"
          >
            <Plus size={16} />{tr(" Add account")}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {shown.map((a) => {
          const Icon = typeIcon(a.type);
          return (
            <div key={a.id} className={cn("card p-5 group", a.isArchived && "opacity-60")}>
              <div className="flex items-start justify-between mb-3">
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                  style={{ background: `${a.color}22`, color: a.color }}
                >
                  <Icon size={20} />
                </div>
                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button
                    onClick={() => openEdit(a)}
                    className="p-1.5 rounded-md text-ink-muted hover:text-ink hover:bg-ink/[0.04]"
                    aria-label={tr("Edit")}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    onClick={() => remove(a)}
                    className="p-1.5 rounded-md text-ink-muted hover:text-coral hover:bg-ink/[0.04]"
                    aria-label={tr("Delete")}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
              <Link href={`/transactions?account=${a.id}`} className="block">
                <div className="font-semibold mb-0.5 hover:text-accent-green transition-colors">
                  {a.name}
                  {a.isArchived && <span className="ml-2 text-xs text-ink-muted">{tr("archived")}</span>}
                </div>
                <div className="text-xs text-ink-muted mb-3">
                  {[
                    a.institution,
                    codeLabelLower(a.type),
                    a.currency,
                    a.company,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
                <div
                  className={cn(
                    "text-2xl font-semibold tabular-nums",
                    (a.realEur ?? 0) >= 0 ? "text-ink" : "text-coral",
                  )}
                >
                  {a.realEur == null ? "—" : `≈${formatMoney(a.realEur)}`}
                </div>
                <div className="text-xs text-ink-muted mt-1">
                  {trnx("{x} · {count} txn{x2}", "{x} · {count} txns{x2}", a.count, { x: a.realAsOf ? tr("balance on {realAsOf}", { realAsOf: formatDate(a.realAsOf) }) : tr("no statement balance yet"), count: a.count, x2: a.lastDate
                    ? tr(" · last {lastDate}", { lastDate: formatDate(a.lastDate) })
                    : tr(" · no data yet") })}
                </div>
              </Link>
            </div>
          );
        })}
        {visible.length === 0 && (
          <div className="card p-10 text-center text-ink-muted col-span-full">
            {tr("No accounts yet. Add your first one.")}
          </div>
        )}
      </div>

      <p className="text-xs text-ink-muted mt-4">
        {trx("Balances are ≈{mainCurrency} (each account may hold several currencies; figures are converted). Click an account to see its transactions.", { mainCurrency: mainCurrency() })}
      </p>

      {open && (
        <Modal
          title={editing ? tr("Edit account") : tr("Add account")}
          onClose={() => setOpen(false)}
        >
          <form onSubmit={submit} className="space-y-4">
            {error && (
              <p className="text-sm text-coral bg-coral/10 rounded-lg p-3">
                {error}
              </p>
            )}
            <div>
              <label className="block text-sm text-ink-soft mb-1">{tr("Name")}</label>
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="input-field"
                placeholder={tr("e.g. Everyday account")}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("Institution")}
                </label>
                <input
                  value={form.institution}
                  onChange={(e) =>
                    setForm({ ...form, institution: e.target.value })
                  }
                  className="input-field"
                  placeholder={tr("e.g. Example Bank")}
                />
              </div>
              <div>
                <label className="block text-sm text-ink-soft mb-1">{tr("Type")}</label>
                <select
                  value={form.type}
                  onChange={(e) =>
                    setForm({ ...form, type: e.target.value as AccountFull["type"] })
                  }
                  className="input-field"
                >
                  {TYPES.map((t) => (
                    <option key={t} value={t}>
                      {codeLabel(t)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("Primary currency")}
                </label>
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
              <div>
                <label htmlFor="account-company" className="block text-sm text-ink-soft mb-1">{tr("Business (empty = private)")}</label>
                <input
                  id="account-company"
                  list="account-companies"
                  maxLength={60}
                  value={form.company}
                  onChange={(e) => setForm({ ...form, company: e.target.value })}
                  placeholder={tr("Name of your business")}
                  className="input-field"
                />
                <datalist id="account-companies">
                  {[...new Set(accounts.map((a) => a.company).filter(Boolean))].map((c) => (
                    <option key={c} value={c!} />
                  ))}
                </datalist>
              </div>
            </div>
            <div>
              <label className="block text-sm text-ink-soft mb-2">{tr("Colour")}</label>
              <div className="flex items-center gap-2 flex-wrap">
                {CATEGORY_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setForm({ ...form, color: c })}
                    className={cn(
                      "w-7 h-7 rounded-md border-2 transition-transform",
                      form.color === c
                        ? "border-white scale-110"
                        : "border-transparent",
                    )}
                    style={{ background: c }}
                    aria-label={tr("Colour {c}", { c })}
                  />
                ))}
              </div>
            </div>
            {editing && (
              <label className="flex items-center gap-2 text-sm text-ink-soft">
                <input
                  type="checkbox"
                  checked={form.isArchived}
                  onChange={(e) =>
                    setForm({ ...form, isArchived: e.target.checked })
                  }
                  className="accent-coral"
                />
                {tr("Archived (hidden from pickers)")}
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
