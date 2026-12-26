"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Download, Pencil, Plus, Trash2 } from "lucide-react";
import { cn, formatAmount, formatDate, formatMoney } from "@/lib/utils";
import { pickerCurrencies, mainCurrency } from "@/lib/currency";
import type { NetWorthResult, NetWorthItemKind } from "@/lib/net-worth";
import type { SnapshotRow } from "@/lib/net-worth-data";
import { NetWorthChart } from "./charts/NetWorthChart";
import { Modal } from "./Modal";
import { tr, trx, lazy, locale } from "@/lib/i18n";

interface ItemRow {
  id: string;
  kind: NetWorthItemKind;
  name: string;
  amount: number;
  currency: string;
  asOf: string;
  vehicleId: string | null;
  note: string | null;
}

const KIND_LABEL: Record<NetWorthItemKind, string> = lazy({ CAR: "Car", ASSET: "Other asset", LIABILITY: "Debt / liability" });

export function NetWorthClient({
  today,
  current,
  snapshots,
  items,
  vehicles,
}: {
  today: string;
  current: NetWorthResult;
  snapshots: SnapshotRow[];
  items: ItemRow[];
  vehicles: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [editing, setEditing] = useState<ItemRow | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({ kind: "ASSET" as NetWorthItemKind, name: "", amount: "", currency: mainCurrency(), asOf: today, vehicleId: "", note: "" });
  const [formError, setFormError] = useState("");

  const monthFormat = new Intl.DateTimeFormat(locale(), { month: "short", year: "2-digit", timeZone: "UTC" });
  const points = snapshots.map((s) => ({ label: monthFormat.format(new Date(`${s.month}T00:00:00Z`)), net: s.net, estimated: s.estimated }));

  async function snapshot(month?: string) {
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/net-worth/snapshot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(month ? { month } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setMsg(data.error || tr("Snapshot failed"));
      const stored = { month: data.month.slice(0, 7), amount: formatMoney(data.net, true) };
      setMsg(data.estimated ? tr("Stored {month}: {amount} (estimated).", stored) : tr("Stored {month}: {amount}.", stored));
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  function openNew() {
    setEditing(null);
    setForm({ kind: "ASSET", name: "", amount: "", currency: mainCurrency(), asOf: today, vehicleId: "", note: "" });
    setFormError("");
    setFormOpen(true);
  }
  function openEdit(i: ItemRow) {
    setEditing(i);
    setForm({ kind: i.kind, name: i.name, amount: String(i.amount), currency: i.currency, asOf: i.asOf, vehicleId: i.vehicleId ?? "", note: i.note ?? "" });
    setFormError("");
    setFormOpen(true);
  }
  async function saveItem(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFormError("");
    try {
      const body = {
        kind: form.kind,
        name: form.name,
        amount: Number(form.amount),
        currency: form.currency,
        asOf: form.asOf,
        vehicleId: form.kind === "CAR" ? form.vehicleId || null : null,
        note: form.note || null,
      };
      const res = await fetch(editing ? `/api/net-worth/items/${editing.id}` : "/api/net-worth/items", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const first = data.details?.fieldErrors ? Object.values(data.details.fieldErrors).flat()[0] : null;
        return setFormError((first as string) || data.error || tr("Save failed"));
      }
      setFormOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }
  async function removeItem(i: ItemRow) {
    if (!confirm(tr("Delete \"{name}\"?", { name: i.name }))) return;
    const res = await fetch(`/api/net-worth/items/${i.id}`, { method: "DELETE" });
    if (res.ok) router.refresh();
  }

  const c = current;
  const cards = [
    { label: tr("Net worth now"), value: c.net, tone: "text-ink", note: c.estimated ? tr("estimated — see the chips below") : tr("all figures current") },
    { label: tr("Cash"), value: c.cash, tone: "text-accent-green", note: tr("cards owed {cards}", { cards: formatMoney(c.cards, true) }) },
    { label: tr("Investments"), value: c.investments, tone: "text-ink", note: tr("accounts of the type investment") },
    { label: tr("Other assets"), value: c.assets, tone: "text-ink", note: tr("car and other things you entered") },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {cards.map((k) => (
          <div key={k.label} className="card p-4">
            <div className="text-xs text-ink-soft mb-1">{k.label}</div>
            <div className={cn("text-xl font-semibold tabular-nums", k.tone)}>{k.value == null ? "—" : formatMoney(k.value, true)}</div>
            <div className="text-xs text-ink-muted mt-1">{k.note}</div>
          </div>
        ))}
      </div>

      <div className="card p-5">
        <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
          <h2 className="font-semibold">{tr("Trend")}</h2>
          <div className="flex gap-2">
            <button onClick={() => snapshot()} disabled={busy} className="btn-secondary !py-1.5 text-sm flex items-center gap-1.5" title={tr("Store (or refresh) last month's figure")}>
              <Camera size={14} />{tr(" Snapshot last month")}
            </button>
            <button onClick={() => snapshot(today.slice(0, 7))} disabled={busy} className="btn-secondary !py-1.5 text-sm" title={tr("Store this month as of today; replaced again when it is complete")}>
              {tr("This month so far")}
            </button>
            <a href="/api/net-worth/export" className="btn-secondary !py-1.5 text-sm flex items-center gap-1.5">
              <Download size={14} /> CSV
            </a>
          </div>
        </div>
        {msg && <p className="text-xs text-ink-soft mb-2">{msg}</p>}
        {points.length >= 2 ? (
          <NetWorthChart data={points} />
        ) : (
          <p className="text-sm text-ink-soft">
            {points.length === 1 ? tr("One complete month so far — the trend line starts with the second.") : tr("No months stored yet.")}
          </p>
        )}
        {snapshots.length > 0 && (
          <div className="overflow-x-auto mt-4">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-ink-muted border-b border-line">
                  <th className="px-2 py-1.5 font-medium">{tr("Month")}</th>
                  <th className="px-2 py-1.5 font-medium text-right">{tr("Cash")}</th>
                  <th className="px-2 py-1.5 font-medium text-right">{tr("Investments")}</th>
                  <th className="px-2 py-1.5 font-medium text-right">{tr("Assets")}</th>
                  <th className="px-2 py-1.5 font-medium text-right">{tr("Liabilities")}</th>
                  <th className="px-2 py-1.5 font-medium text-right">{tr("Net")}</th>
                </tr>
              </thead>
              <tbody>
                {[...snapshots].reverse().map((s) => (
                  <tr key={s.month} className="border-b border-line last:border-0 tabular-nums">
                    <td className="px-2 py-1.5">
                      {s.month.slice(0, 7)}
                      {s.estimated && <span className="ml-2 text-xs text-coral">{tr("estimated")}</span>}
                    </td>
                    <td className="px-2 py-1.5 text-right">{formatMoney(s.cash, true)}</td>
                    <td className="px-2 py-1.5 text-right">{formatMoney(s.investments, true)}</td>
                    <td className="px-2 py-1.5 text-right">{formatMoney(s.assets, true)}</td>
                    <td className="px-2 py-1.5 text-right">{formatMoney(s.liabilities, true)}</td>
                    <td className="px-2 py-1.5 text-right font-medium">{formatMoney(s.net, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card p-5">
          <h2 className="font-semibold mb-3">{tr("Accounts (as of today)")}</h2>
          <ul className="space-y-1.5 text-sm">
            {c.detail.lines.map((l) => (
              <li key={l.accountId} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  {l.name}
                  {l.state !== "ok" && (
                    <span className={cn("text-xs rounded px-1.5 py-0.5", l.state === "missing" ? "bg-coral/10 text-coral" : "bg-accent-orange/10 text-coral")}>
                      {l.state === "missing" ? tr("no balance") : tr("stale · {asOf}", { asOf: formatDate(l.asOf) })}
                    </span>
                  )}
                </span>
                <span className={cn("tabular-nums", l.eur != null && l.eur < 0 && "text-coral")}>{l.eur == null ? "—" : formatMoney(l.eur)}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="card p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold">{tr("Other assets & debts")}</h2>
            <button onClick={openNew} className="text-sm text-ink-soft hover:text-ink flex items-center gap-1">
              <Plus size={14} />{tr(" Add")}
            </button>
          </div>
          {items.length === 0 ? (
            <p className="text-sm text-ink-soft">{tr("Nothing yet. Add the car's value, other assets, or a loan.")}</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {items.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-2">
                  <span>
                    {i.name}
                    <span className="block text-xs text-ink-muted">
                      {trx("{kindlabel} · as of {asOf}", { kindlabel: KIND_LABEL[i.kind], asOf: formatDate(i.asOf) })}
                    </span>
                  </span>
                  <span className="flex items-center gap-1">
                    <span className={cn("tabular-nums", i.kind === "LIABILITY" && "text-coral")}>
                      {i.kind === "LIABILITY" ? "−" : ""}
                      {formatAmount(i.amount, i.currency)}
                    </span>
                    <button onClick={() => openEdit(i)} title={tr("Edit")} className="p-1 text-ink-muted hover:text-ink">
                      <Pencil size={13} />
                    </button>
                    <button onClick={() => removeItem(i)} title={tr("Delete")} className="p-1 text-ink-muted hover:text-coral">
                      <Trash2 size={13} />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {formOpen && (
        <Modal title={editing ? tr("Edit item") : tr("Add asset or debt")} onClose={() => setFormOpen(false)}>
          <form onSubmit={saveItem} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">{tr("Kind")}</label>
                <select className="input-field" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as NetWorthItemKind })}>
                  {(Object.keys(KIND_LABEL) as NetWorthItemKind[]).map((k) => (
                    <option key={k} value={k}>
                      {KIND_LABEL[k]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">{tr("Valued as of")}</label>
                <input type="date" className="input-field" value={form.asOf} onChange={(e) => setForm({ ...form, asOf: e.target.value })} required />
              </div>
            </div>
            <div>
              <label className="label">{tr("Name")}</label>
              <input className="input-field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={120} />
            </div>
            <div className="grid grid-cols-[1fr_7rem] gap-3">
              <div>
                <label className="label">{form.kind === "LIABILITY" ? tr("Amount owed") : tr("Value")}</label>
                <input type="number" step="0.01" min="0" className="input-field" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} required />
              </div>
              <div>
                <label className="label">{tr("Currency")}</label>
                <select className="input-field" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                  {pickerCurrencies(form.currency).map((cc) => (
                    <option key={cc} value={cc}>
                      {cc}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {form.kind === "CAR" && vehicles.length > 0 && (
              <div>
                <label className="label">{tr("Vehicle (optional)")}</label>
                <select className="input-field" value={form.vehicleId} onChange={(e) => setForm({ ...form, vehicleId: e.target.value })}>
                  <option value="">—</option>
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="label">{tr("Note")}</label>
              <input className="input-field" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={500} />
            </div>
            {formError && <p className="text-sm text-coral">{formError}</p>}
            <div className="flex gap-2 pt-2">
              <button type="button" onClick={() => setFormOpen(false)} className="btn-secondary flex-1">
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
