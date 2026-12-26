"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { cn, formatDate, formatMoney } from "@/lib/utils";
import type { GoalRow } from "@/lib/goals-data";
import { Modal } from "./Modal";
import { mainCurrency } from "@/lib/currency";
import { tr, trx, lazy } from "@/lib/i18n";

interface AccountOpt {
  id: string;
  name: string;
}

const SOURCE_LABEL: Record<GoalRow["source"], string> = lazy({
  ACCOUNT: "Balance of an account",
  MANUAL: "Entered by hand",
});

const STATUS: Record<GoalRow["status"], { label: string; cls: string }> = lazy({
  reached: { label: "reached", cls: "bg-mint/15 text-accent-green" },
  "on-track": { label: "on track", cls: "bg-sea/10 text-sea-deep" },
  behind: { label: "behind", cls: "bg-coral/10 text-coral" },
  "no-date": { label: "no date", cls: "bg-ink/[0.05] text-ink-muted" },
  "no-data": { label: "no figure", cls: "bg-ink/[0.05] text-ink-muted" },
});

const emptyForm = {
  name: "",
  source: "MANUAL" as GoalRow["source"],
  target: "",
  targetDate: "",
  accountId: "",
  manualAmount: "",
  note: "",
  archived: false,
};

/** Goals: cards with progress, per-month-needed and on-track status; add/edit/delete. */
export function GoalsClient({ goals, accounts }: { goals: GoalRow[]; accounts: AccountOpt[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<GoalRow | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function openNew() {
    setEditing(null);
    setForm(emptyForm);
    setError("");
    setOpen(true);
  }
  function openEdit(g: GoalRow) {
    setEditing(g);
    setForm({
      name: g.name,
      source: g.source,
      target: g.ownTarget == null ? "" : String(g.ownTarget),
      targetDate: g.targetDate ?? "",
      accountId: g.accountId ?? "",
      manualAmount: g.manualAmount == null ? "" : String(g.manualAmount),
      note: g.note ?? "",
      archived: g.archived,
    });
    setError("");
    setOpen(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const num = (s: string) => (s.trim() === "" ? null : Number(s));
    const body = {
      name: form.name,
      source: form.source,
      target: num(form.target),
      targetDate: form.targetDate || null,
      accountId: form.source === "ACCOUNT" ? form.accountId || null : null,
      manualAmount: form.source === "MANUAL" ? num(form.manualAmount) : null,
      note: form.note || null,
      archived: form.archived,
    };
    try {
      const res = await fetch(editing ? `/api/goals/${editing.id}` : "/api/goals", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const first = data.details?.fieldErrors ? Object.values(data.details.fieldErrors).flat()[0] : null;
        setError((first as string) || data.error || tr("Save failed"));
        return;
      }
      setOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function remove(g: GoalRow) {
    if (!confirm(tr("Delete goal \"{name}\"?", { name: g.name }))) return;
    const res = await fetch(`/api/goals/${g.id}`, { method: "DELETE" });
    if (res.ok) router.refresh();
  }

  const live = goals.filter((g) => !g.archived);
  const archived = goals.filter((g) => g.archived);

  return (
    <div>
      <div className="flex justify-end mb-4">
        <button onClick={openNew} className="btn-primary flex items-center gap-2">
          <Plus size={16} />{tr(" Add goal")}
        </button>
      </div>

      {live.length === 0 && (
        <div className="card p-6 text-sm text-ink-soft">
          {tr("No goals yet. A goal can follow the balance of an account, or an amount you type.")}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {live.map((g) => (
          <GoalCard key={g.id} g={g} onEdit={() => openEdit(g)} onDelete={() => remove(g)} />
        ))}
      </div>

      {archived.length > 0 && (
        <>
          <h2 className="text-sm font-semibold text-ink-soft mt-8 mb-3">{tr("Archived")}</h2>
          <div className="grid gap-4 sm:grid-cols-2 opacity-60">
            {archived.map((g) => (
              <GoalCard key={g.id} g={g} onEdit={() => openEdit(g)} onDelete={() => remove(g)} />
            ))}
          </div>
        </>
      )}

      {open && (
        <Modal title={editing ? tr("Edit goal") : tr("Add goal")} onClose={() => setOpen(false)}>
          <form onSubmit={save} className="space-y-3">
            <div>
              <label className="label">{tr("Name")}</label>
              <input className="input-field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={80} />
            </div>
            <div>
              <label className="label">{tr("Progress comes from")}</label>
              <select className="input-field" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value as GoalRow["source"] })}>
                <option value="MANUAL">{SOURCE_LABEL.MANUAL}</option>
                <option value="ACCOUNT">{SOURCE_LABEL.ACCOUNT}</option>
              </select>
            </div>
            {form.source === "ACCOUNT" && (
              <div>
                <label className="label">{tr("Account")}</label>
                <select className="input-field" value={form.accountId} onChange={(e) => setForm({ ...form, accountId: e.target.value })}>
                  <option value="">{tr("Choose an account…")}</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {form.source === "MANUAL" && (
              <div>
                <label className="label">{trx("Saved so far ({mainCurrency})", { mainCurrency: mainCurrency() })}</label>
                <input type="number" step="0.01" min="0" className="input-field" value={form.manualAmount} onChange={(e) => setForm({ ...form, manualAmount: e.target.value })} />
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">{trx("Target ({mainCurrency})", { mainCurrency: mainCurrency() })}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className="input-field"
                  value={form.target}
                  placeholder=""
                  onChange={(e) => setForm({ ...form, target: e.target.value })}
                />
              </div>
              <div>
                <label className="label">{tr("By (optional)")}</label>
                <input type="date" className="input-field" value={form.targetDate} onChange={(e) => setForm({ ...form, targetDate: e.target.value })} />
              </div>
            </div>
            <div>
              <label className="label">{tr("Note")}</label>
              <input className="input-field" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={500} />
            </div>
            {editing && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={form.archived} onChange={(e) => setForm({ ...form, archived: e.target.checked })} />{tr(" Archived")}
              </label>
            )}
            {error && <p className="text-sm text-coral">{error}</p>}
            <div className="flex gap-2 pt-2">
              <button type="button" onClick={() => setOpen(false)} className="btn-secondary flex-1">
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

function GoalCard({ g, onEdit, onDelete }: { g: GoalRow; onEdit: () => void; onDelete: () => void }) {
  const pct = g.pct == null ? null : Math.max(0, g.pct);
  const st = STATUS[g.status];
  return (
    <div className="card p-5" data-testid="goal-card">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-semibold">{g.name}</div>
          <div className="text-xs text-ink-muted">
            {SOURCE_LABEL[g.source]}
            {g.source === "ACCOUNT" && g.accountName ? ` · ${g.accountName}` : ""}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <span className={cn("text-xs rounded-full px-2 py-0.5", st.cls)}>{st.label}</span>
          <button onClick={onEdit} title={tr("Edit")} className="p-1.5 rounded-md text-ink-muted hover:text-ink hover:bg-ink/[0.04]">
            <Pencil size={14} />
          </button>
          <button onClick={onDelete} title={tr("Delete")} className="p-1.5 rounded-md text-ink-muted hover:text-coral hover:bg-ink/[0.04]">
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      <div className="mt-4 flex items-baseline justify-between">
        <span className="text-2xl font-semibold tabular-nums">{g.current == null ? "—" : formatMoney(g.current, true)}</span>
        <span className="text-sm text-ink-soft tabular-nums">{trx("of {target}", { target: formatMoney(g.target, true) })}</span>
      </div>
      <div className="mt-2 h-2 rounded-full bg-ink/[0.06] overflow-hidden" role="progressbar" aria-valuenow={pct == null ? undefined : Math.round(pct * 100)} aria-valuemin={0} aria-valuemax={100}>
        <div
          className={cn("h-full rounded-full", g.status === "behind" ? "bg-accent-orange" : "bg-accent-green")}
          style={{ width: `${pct == null ? 0 : Math.min(100, pct * 100)}%` }}
        />
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft">
        {pct != null && <span>{Math.round(pct * 100)} %</span>}
        {g.remaining != null && g.remaining > 0 && <span>{trx("{remaining} to go", { remaining: formatMoney(g.remaining, true) })}</span>}
        {g.targetDate && <span>{trx("by {targetDate}", { targetDate: formatDate(g.targetDate) })}</span>}
        {g.perMonthNeeded != null && <span>{trx("{perMonthNeeded}/mo needed", { perMonthNeeded: formatMoney(g.perMonthNeeded, true) })}</span>}
        {g.expectedNow != null && g.status === "behind" && <span>{trx("line says {expectedNow} by now", { expectedNow: formatMoney(g.expectedNow, true) })}</span>}
      </div>
      {g.missing && <p className="mt-2 text-xs text-coral">{g.missing}</p>}
      {g.source === "ACCOUNT" && g.asOf && <p className="mt-2 text-xs text-ink-muted">{trx("Balance as of {asOf} + imports since", { asOf: formatDate(g.asOf) })}</p>}
      {g.note && <p className="mt-2 text-xs text-ink-soft">{g.note}</p>}
    </div>
  );
}
