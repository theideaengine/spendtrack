"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Plus,
  Pencil,
  Trash2,
  Truck,
  Home,
  KeyRound,
  Zap,
  Sofa,
  Sparkles,
  Receipt,
  CalendarDays,
  ArrowRight,
  Wallet,
  CheckCircle2,
  Hourglass,
  type LucideIcon,
} from "lucide-react";
import { formatMoney, formatAmount, formatDate, cn } from "@/lib/utils";
import { toMain, pickerCurrencies, mainCurrency } from "@/lib/currency";
import { Modal } from "./Modal";
import { tr, trx, trn, lazy } from "@/lib/i18n";
import { codeLabel, codeLabelLower } from "@/lib/labels";

type MoveStatus = "PLANNING" | "BOOKED" | "DONE";
type CostKind =
  | "MOVER"
  | "RENT"
  | "DEPOSIT"
  | "UTILITIES"
  | "FURNITURE"
  | "CLEANING"
  | "OTHER";
type CostStatus = "ESTIMATE" | "BOOKED" | "PAID";

export interface MoveCostFull {
  id: string;
  moveId: string;
  kind: CostKind;
  label: string;
  date: string | null;
  amount: number;
  currency: string;
  status: CostStatus;
  note: string | null;
}

export interface MoveFull {
  id: string;
  name: string;
  fromAddress: string | null;
  toAddress: string | null;
  moveDate: string | null;
  oldLeaseEnd: string | null;
  status: MoveStatus;
  note: string | null;
  costs: MoveCostFull[];
}

const MOVE_STATUSES: MoveStatus[] = ["PLANNING", "BOOKED", "DONE"];
const COST_STATUSES: CostStatus[] = ["ESTIMATE", "BOOKED", "PAID"];
const COST_KINDS: CostKind[] = [
  "MOVER",
  "RENT",
  "DEPOSIT",
  "UTILITIES",
  "FURNITURE",
  "CLEANING",
  "OTHER",
];

const KIND_META: Record<CostKind, { label: string; Icon: LucideIcon }> = lazy({
  MOVER: { label: "Mover / transport", Icon: Truck },
  RENT: { label: "Rent", Icon: Home },
  DEPOSIT: { label: "Deposit", Icon: KeyRound },
  UTILITIES: { label: "Utilities / connections", Icon: Zap },
  FURNITURE: { label: "Furniture / kit", Icon: Sofa },
  CLEANING: { label: "Cleaning", Icon: Sparkles },
  OTHER: { label: "Other", Icon: Receipt },
});

const MOVE_STATUS_CLASS: Record<MoveStatus, string> = {
  PLANNING: "text-warn border-warn/30 bg-warn/15",
  BOOKED: "text-sea border-sea/25 bg-sea/10",
  DONE: "text-mint border-mint/25 bg-mint/10",
};
const MOVE_STATUS_LABEL: Record<MoveStatus, string> = lazy({
  PLANNING: "Planning",
  BOOKED: "Booked",
  DONE: "Done",
});
const COST_STATUS_CLASS: Record<CostStatus, string> = {
  ESTIMATE: "text-warn border-warn/30 bg-warn/15",
  BOOKED: "text-sea border-sea/25 bg-sea/10",
  PAID: "text-mint border-mint/25 bg-mint/10",
};

function eurOf(c: MoveCostFull): number {
  return toMain(c.amount, c.currency);
}
function sumEur(costs: MoveCostFull[], pred: (c: MoveCostFull) => boolean): number {
  return costs.reduce((s, c) => (pred(c) ? s + eurOf(c) : s), 0);
}
/** Whole days from `from` to `to` (both YYYY-MM-DD, UTC). */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

function Badge({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium border rounded-full px-2 py-0.5",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function MovingClient({ moves, today }: { moves: MoveFull[]; today: string }) {
  const router = useRouter();

  const [moveOpen, setMoveOpen] = useState(false);
  const [editingMove, setEditingMove] = useState<MoveFull | null>(null);
  const [moveForm, setMoveForm] = useState(emptyMove());

  const [costOpen, setCostOpen] = useState(false);
  const [editingCost, setEditingCost] = useState<MoveCostFull | null>(null);
  const [costForm, setCostForm] = useState(emptyCost(""));

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // ---- move handlers ----
  function openAddMove() {
    setEditingMove(null);
    setMoveForm(emptyMove());
    setError("");
    setMoveOpen(true);
  }
  function openEditMove(m: MoveFull) {
    setEditingMove(m);
    setMoveForm({
      name: m.name,
      fromAddress: m.fromAddress ?? "",
      toAddress: m.toAddress ?? "",
      moveDate: m.moveDate ?? "",
      oldLeaseEnd: m.oldLeaseEnd ?? "",
      status: m.status,
      note: m.note ?? "",
    });
    setError("");
    setMoveOpen(true);
  }
  async function submitMove(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!moveForm.name.trim()) return setError(tr("Name is required"));
    setBusy(true);
    try {
      const body = {
        name: moveForm.name.trim(),
        fromAddress: moveForm.fromAddress.trim() || null,
        toAddress: moveForm.toAddress.trim() || null,
        moveDate: moveForm.moveDate || null,
        oldLeaseEnd: moveForm.oldLeaseEnd || null,
        status: moveForm.status,
        note: moveForm.note.trim() || null,
      };
      const res = await fetch(
        editingMove ? `/api/moves/${editingMove.id}` : "/api/moves",
        {
          method: editingMove ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || tr("Save failed"));
        return;
      }
      setMoveOpen(false);
      router.refresh();
    } catch {
      setError(tr("Network error"));
    } finally {
      setBusy(false);
    }
  }
  async function removeMove(m: MoveFull) {
    if (
      !confirm(
        trn("Delete \"{name}\" and its {costs} line? This can't be undone.", "Delete \"{name}\" and its {costs} lines? This can't be undone.", m.costs.length, { name: m.name, costs: m.costs.length }),
      )
    )
      return;
    const res = await fetch(`/api/moves/${m.id}`, { method: "DELETE" });
    if (!res.ok) {
      setError(tr("Couldn't delete the move - try again"));
      return;
    }
    router.refresh();
  }

  // ---- cost handlers ----
  function openAddCost(moveId: string) {
    setEditingCost(null);
    setCostForm(emptyCost(moveId));
    setError("");
    setCostOpen(true);
  }
  function openEditCost(c: MoveCostFull) {
    setEditingCost(c);
    setCostForm({
      moveId: c.moveId,
      kind: c.kind,
      label: c.label,
      date: c.date ?? "",
      amount: String(c.amount),
      currency: c.currency,
      status: c.status,
      note: c.note ?? "",
    });
    setError("");
    setCostOpen(true);
  }
  async function submitCost(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!costForm.label.trim()) return setError(tr("Label is required"));
    const amount = parseFloat(costForm.amount);
    if (!Number.isFinite(amount) || amount <= 0)
      return setError(tr("Amount must be greater than 0"));
    setBusy(true);
    try {
      const base = {
        kind: costForm.kind,
        label: costForm.label.trim(),
        date: costForm.date || null,
        amount,
        currency: costForm.currency,
        status: costForm.status,
        note: costForm.note.trim() || null,
      };
      const res = await fetch(
        editingCost ? `/api/move-costs/${editingCost.id}` : "/api/move-costs",
        {
          method: editingCost ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            editingCost ? base : { ...base, moveId: costForm.moveId },
          ),
        },
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || tr("Save failed"));
        return;
      }
      setCostOpen(false);
      router.refresh();
    } catch {
      setError(tr("Network error"));
    } finally {
      setBusy(false);
    }
  }
  async function removeCost(c: MoveCostFull) {
    if (!confirm(tr("Delete \"{label}\"?", { label: c.label }))) return;
    const res = await fetch(`/api/move-costs/${c.id}`, { method: "DELETE" });
    if (!res.ok) {
      setError(tr("Couldn't delete the line - try again"));
      return;
    }
    router.refresh();
  }

  // ---- totals across all moves ----
  const allCosts = moves.flatMap((m) => m.costs);
  const total = sumEur(allCosts, () => true);
  const paid = sumEur(allCosts, (c) => c.status === "PAID");
  const toPay = total - paid;
  const estimateOnly = sumEur(allCosts, (c) => c.status === "ESTIMATE");
  // The next move that hasn't happened yet, soonest first.
  const next = moves
    .filter((m) => m.status !== "DONE" && m.moveDate && m.moveDate >= today)
    .sort((a, b) => (a.moveDate! < b.moveDate! ? -1 : 1))[0];
  const daysToMove = next ? daysBetween(today, next.moveDate!) : null;

  const cards = [
    {
      label: tr("Move cost"),
      value: formatMoney(total),
      sub: tr("all lines · ≈{mainCurrency}", { mainCurrency: mainCurrency() }),
      Icon: Wallet,
      tint: "bg-coral/10 text-coral",
      valueClass: "",
    },
    {
      label: tr("Paid"),
      value: formatMoney(paid),
      sub: tr("of {total}", { total: formatMoney(total) }),
      Icon: CheckCircle2,
      tint: "bg-mint/10 text-mint",
      valueClass: "text-mint",
    },
    {
      label: tr("Still to pay"),
      value: formatMoney(toPay),
      sub: tr("{estimateOnly} still an estimate", { estimateOnly: formatMoney(estimateOnly) }),
      Icon: Hourglass,
      tint: "bg-warn/15 text-warn",
      valueClass: "text-coral",
    },
    {
      label: tr("Days to move"),
      value: daysToMove != null ? String(daysToMove) : "—",
      sub: next ? formatDate(next.moveDate) : tr("no date set"),
      Icon: CalendarDays,
      tint: "bg-sea/10 text-sea",
      valueClass: "text-sea",
    },
  ];

  return (
    <div>
      {/* Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {cards.map(({ label, value, sub, Icon, tint, valueClass }) => (
          <div key={label} className="card p-5 relative overflow-hidden">
            <div className="flex items-center gap-2 mb-2">
              <span
                className={cn(
                  "w-8 h-8 rounded-lg flex items-center justify-center",
                  tint,
                )}
              >
                <Icon size={16} />
              </span>
              <p className="text-sm text-ink-soft">{label}</p>
            </div>
            <p className={cn("text-2xl font-semibold", valueClass)}>
              {value}
            </p>
            <p className="text-xs text-ink-muted mt-1">{sub}</p>
          </div>
        ))}
      </div>

      <div className="flex justify-between items-center mb-4">
        <h2 className="text-sm text-ink-soft">{tr("Moves")}</h2>
        <button
          onClick={openAddMove}
          className="btn-primary flex items-center gap-2 text-sm"
        >
          <Plus size={16} />{tr(" Add move")}
        </button>
      </div>

      {error && !moveOpen && !costOpen && (
        <p className="text-sm text-coral bg-coral/10 rounded-lg p-3 mb-4">
          {error}
        </p>
      )}

      {/* Move cards */}
      <div className="space-y-5">
        {moves.map((m) => {
          const mTotal = sumEur(m.costs, () => true);
          const mPaid = sumEur(m.costs, (c) => c.status === "PAID");
          // Days you pay two rents: move-in day up to the old lease's end.
          const overlap =
            m.moveDate && m.oldLeaseEnd && m.oldLeaseEnd > m.moveDate
              ? daysBetween(m.moveDate, m.oldLeaseEnd)
              : null;
          return (
            <div key={m.id} className="card p-6 relative overflow-hidden">
              {/* header */}
              <div className="flex items-start justify-between gap-4 mb-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-semibold text-lg truncate">
                      {m.name}
                    </h3>
                    <Badge className={MOVE_STATUS_CLASS[m.status]}>
                      {MOVE_STATUS_LABEL[m.status]}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-3 flex-wrap text-sm text-ink-soft mt-1">
                    {(m.fromAddress || m.toAddress) && (
                      <span className="inline-flex items-center gap-1.5">
                        <Home size={13} className="text-ink-muted" />
                        {m.fromAddress || "—"}
                        <ArrowRight size={12} className="text-ink-muted" />
                        {m.toAddress || tr("new place TBC")}
                      </span>
                    )}
                    {m.moveDate && (
                      <span className="inline-flex items-center gap-1.5 text-ink-muted">
                        <CalendarDays size={13} />
                        {trx("Move {moveDate}", { moveDate: formatDate(m.moveDate) })}
                      </span>
                    )}
                    {m.oldLeaseEnd && (
                      <span className="inline-flex items-center gap-1.5 text-ink-muted">
                        <KeyRound size={13} />
                        {trx("Old lease ends {oldLeaseEnd}{overlap}", { oldLeaseEnd: formatDate(m.oldLeaseEnd), overlap: overlap != null && tr(" · {overlap} days double rent", { overlap }) })}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-start gap-1 shrink-0">
                  <div className="text-right mr-2">
                    <p className="text-xl font-semibold leading-none">
                      {formatMoney(mTotal)}
                    </p>
                    <p className="text-xs text-ink-muted mt-1">{tr("all in")}</p>
                  </div>
                  <button
                    onClick={() => openEditMove(m)}
                    className="p-1.5 rounded-md text-ink-muted hover:text-ink hover:bg-ink/[0.04]"
                    aria-label={tr("Edit move")}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    onClick={() => removeMove(m)}
                    className="p-1.5 rounded-md text-ink-muted hover:text-coral hover:bg-ink/[0.04]"
                    aria-label={tr("Delete move")}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>

              {m.note && (
                <details className="group/note mb-3">
                <summary className="flex cursor-pointer list-none items-center gap-2 mb-2 text-xs font-medium text-ink-muted hover:text-ink [&::-webkit-details-marker]:hidden">
                  <span className="transition-transform group-open/note:rotate-90">›</span>
                  {tr("Notes")}
                </summary>
                <p className="text-sm text-ink-soft bg-warn/10 border border-warn/25 rounded-lg px-3 py-2 mb-4 whitespace-pre-line">
                  {m.note}
                </p>
                </details>
              )}

              {/* cost lines */}
              {m.costs.length > 0 ? (
                <div className="divide-y divide-line/70 border-y border-line/70">
                  {m.costs.map((c) => {
                    const { Icon, label } = KIND_META[c.kind];
                    return (
                      <div
                        key={c.id}
                        className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1.5 py-2.5 text-sm"
                      >
                        <span
                          className="shrink-0 w-8 h-8 rounded-lg flex items-center justify-center bg-coral/10 text-coral"
                          title={label}
                        >
                          <Icon size={16} />
                        </span>
                        <div className="min-w-0 flex-1 basis-[calc(100%-2.75rem)] sm:basis-0">
                          <p className="truncate font-medium text-ink">
                            {c.label}
                          </p>
                          <p className="text-xs text-ink-muted truncate">
                            {formatDate(c.date)}
                            {c.note ? ` · ${c.note}` : ""}
                          </p>
                        </div>
                        <Badge className={cn("ml-11 sm:ml-0", COST_STATUS_CLASS[c.status])}>
                          {codeLabelLower(c.status)}
                        </Badge>
                        <div className="text-right shrink-0 ml-auto sm:ml-0 sm:w-28">
                          <p className="font-medium tabular-nums text-coral">
                            {formatAmount(c.amount, c.currency)}
                          </p>
                          {c.currency !== mainCurrency() && (
                            <p className="text-xs text-ink-muted tabular-nums">
                              ≈ {formatMoney(eurOf(c))}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => openEditCost(c)}
                            className="p-1.5 rounded-md text-ink-muted hover:text-ink hover:bg-ink/[0.04]"
                            aria-label={tr("Edit line")}
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            onClick={() => removeCost(c)}
                            className="p-1.5 rounded-md text-ink-muted hover:text-coral hover:bg-ink/[0.04]"
                            aria-label={tr("Delete line")}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-sm text-ink-muted py-3 border-y border-line/70">
                  {tr("No lines yet. Add the mover, rent overlap and deposit.")}
                </p>
              )}

              {/* footer */}
              <div className="flex items-center justify-between gap-3 flex-wrap pt-3">
                <div className="flex items-center gap-4 text-xs text-ink-muted">
                  <span>
                    {trx("Paid {part}", { part: <span className="text-mint font-medium tabular-nums">
                      {formatMoney(mPaid)}
                    </span> })}
                  </span>
                  <span>
                    {trx("To pay {part}", { part: <span className="text-coral font-medium tabular-nums">
                      {formatMoney(mTotal - mPaid)}
                    </span> })}
                  </span>
                </div>
                <button
                  onClick={() => openAddCost(m.id)}
                  className="btn-secondary flex items-center gap-2 text-sm py-1.5 px-3"
                >
                  <Plus size={15} />{tr(" Add line")}
                </button>
              </div>
            </div>
          );
        })}

        {moves.length === 0 && (
          <div className="card p-10 text-center text-ink-muted">
            {tr("No moves yet. Add the first one.")}
          </div>
        )}
      </div>

      {/* Move modal */}
      {moveOpen && (
        <Modal
          title={editingMove ? tr("Edit move") : tr("Add move")}
          onClose={() => setMoveOpen(false)}
        >
          <form onSubmit={submitMove} className="space-y-4">
            {error && (
              <p className="text-sm text-coral bg-coral/10 rounded-lg p-3">
                {error}
              </p>
            )}
            <div>
              <label className="block text-sm text-ink-soft mb-1">{tr("Name")}</label>
              <input
                value={moveForm.name}
                onChange={(e) => setMoveForm({ ...moveForm, name: e.target.value })}
                className="input-field"
                placeholder={tr("e.g. Hometown — new flat")}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-ink-soft mb-1">{tr("From")}</label>
                <input
                  value={moveForm.fromAddress}
                  onChange={(e) =>
                    setMoveForm({ ...moveForm, fromAddress: e.target.value })
                  }
                  className="input-field"
                  placeholder={tr("Current flat")}
                />
              </div>
              <div>
                <label className="block text-sm text-ink-soft mb-1">{tr("To")}</label>
                <input
                  value={moveForm.toAddress}
                  onChange={(e) =>
                    setMoveForm({ ...moveForm, toAddress: e.target.value })
                  }
                  className="input-field"
                  placeholder={tr("New flat")}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("Move date")}
                </label>
                <input
                  type="date"
                  value={moveForm.moveDate}
                  onChange={(e) =>
                    setMoveForm({ ...moveForm, moveDate: e.target.value })
                  }
                  className="input-field"
                />
              </div>
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("Old lease ends")}
                </label>
                <input
                  type="date"
                  value={moveForm.oldLeaseEnd}
                  onChange={(e) =>
                    setMoveForm({ ...moveForm, oldLeaseEnd: e.target.value })
                  }
                  className="input-field"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm text-ink-soft mb-1">{tr("Status")}</label>
              <select
                value={moveForm.status}
                onChange={(e) =>
                  setMoveForm({ ...moveForm, status: e.target.value as MoveStatus })
                }
                className="input-field"
              >
                {MOVE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {MOVE_STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm text-ink-soft mb-1">{tr("Note")}</label>
              <textarea
                value={moveForm.note}
                onChange={(e) => setMoveForm({ ...moveForm, note: e.target.value })}
                className="input-field"
                rows={3}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setMoveOpen(false)}
                className="btn-secondary text-sm"
              >
                {tr("Cancel")}
              </button>
              <button type="submit" disabled={busy} className="btn-primary text-sm">
                {busy ? tr("Saving…") : tr("Save")}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Cost modal */}
      {costOpen && (
        <Modal
          title={editingCost ? tr("Edit line") : tr("Add line")}
          onClose={() => setCostOpen(false)}
        >
          <form onSubmit={submitCost} className="space-y-4">
            {error && (
              <p className="text-sm text-coral bg-coral/10 rounded-lg p-3">
                {error}
              </p>
            )}
            <div>
              <label className="block text-sm text-ink-soft mb-1">{tr("Label")}</label>
              <input
                value={costForm.label}
                onChange={(e) => setCostForm({ ...costForm, label: e.target.value })}
                className="input-field"
                placeholder={tr("e.g. Mover — house to house")}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-ink-soft mb-1">{tr("Kind")}</label>
                <select
                  value={costForm.kind}
                  onChange={(e) =>
                    setCostForm({ ...costForm, kind: e.target.value as CostKind })
                  }
                  className="input-field"
                >
                  {COST_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {KIND_META[k].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm text-ink-soft mb-1">{tr("Status")}</label>
                <select
                  value={costForm.status}
                  onChange={(e) =>
                    setCostForm({ ...costForm, status: e.target.value as CostStatus })
                  }
                  className="input-field"
                >
                  {COST_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {codeLabel(s)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="block text-sm text-ink-soft mb-1">{tr("Amount")}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={costForm.amount}
                  onChange={(e) => setCostForm({ ...costForm, amount: e.target.value })}
                  className="input-field"
                  required
                />
              </div>
              <div>
                <label className="block text-sm text-ink-soft mb-1">{tr("Currency")}</label>
                <select
                  value={costForm.currency}
                  onChange={(e) => setCostForm({ ...costForm, currency: e.target.value })}
                  className="input-field"
                >
                  {pickerCurrencies(costForm.currency).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-sm text-ink-soft mb-1">{tr("Date")}</label>
              <input
                type="date"
                value={costForm.date}
                onChange={(e) => setCostForm({ ...costForm, date: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="block text-sm text-ink-soft mb-1">{tr("Note")}</label>
              <input
                value={costForm.note}
                onChange={(e) => setCostForm({ ...costForm, note: e.target.value })}
                className="input-field"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCostOpen(false)}
                className="btn-secondary text-sm"
              >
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

function emptyMove() {
  return {
    name: "",
    fromAddress: "",
    toAddress: "",
    moveDate: "",
    oldLeaseEnd: "",
    status: "PLANNING" as MoveStatus,
    note: "",
  };
}

function emptyCost(moveId: string) {
  return {
    moveId,
    kind: "OTHER" as CostKind,
    label: "",
    date: "",
    amount: "",
    currency: mainCurrency(),
    status: "ESTIMATE" as CostStatus,
    note: "",
  };
}
