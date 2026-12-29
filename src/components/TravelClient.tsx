"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Plus,
  Pencil,
  Trash2,
  Plane,
  TrainFront,
  Car,
  Bus,
  BedDouble,
  Utensils,
  Fuel,
  Receipt,
  Ticket,
  ArrowRight,
  CalendarDays,
  Briefcase,
  FileDown,
  Paperclip,
  Wallet,
  Banknote,
  CircleDollarSign,
  type LucideIcon,
} from "lucide-react";
import { formatMoney, formatAmount, formatDate, cn } from "@/lib/utils";
import { toMain, pickerCurrencies, mainCurrency } from "@/lib/currency";
import { Modal } from "./Modal";
import { tr, trx, trn, trnx, lazy } from "@/lib/i18n";
import { codeLabel, codeLabelLower } from "@/lib/labels";

type TripStatus = "PLANNED" | "BOOKED" | "ACTIVE" | "DONE";
type CostKind =
  | "FLIGHT"
  | "TRAIN"
  | "TAXI"
  | "TRANSFER"
  | "HOTEL"
  | "FOOD"
  | "FUEL"
  | "ACTIVITY"
  | "OTHER";
type CostStatus = "PLANNED" | "BOOKED" | "PAID" | "REIMBURSED";

export interface TripCostFull {
  id: string;
  tripId: string;
  kind: CostKind;
  label: string;
  date: string | null;
  amount: number;
  currency: string;
  reimbursable: boolean;
  status: CostStatus;
  note: string | null;
  receiptUrl: string | null;
}

export interface TripFull {
  id: string;
  name: string;
  origin: string | null;
  destination: string | null;
  purpose: string | null;
  startDate: string | null;
  endDate: string | null;
  status: TripStatus;
  note: string | null;
  costs: TripCostFull[];
}

const TRIP_STATUSES: TripStatus[] = ["PLANNED", "BOOKED", "ACTIVE", "DONE"];
const COST_STATUSES: CostStatus[] = ["PLANNED", "BOOKED", "PAID", "REIMBURSED"];
const COST_KINDS: CostKind[] = [
  "FLIGHT",
  "TRAIN",
  "TAXI",
  "TRANSFER",
  "HOTEL",
  "FOOD",
  "FUEL",
  "ACTIVITY",
  "OTHER",
];

const KIND_META: Record<CostKind, { label: string; Icon: LucideIcon }> = lazy({
  FLIGHT: { label: "Flight", Icon: Plane },
  TRAIN: { label: "Train", Icon: TrainFront },
  TAXI: { label: "Taxi", Icon: Car },
  TRANSFER: { label: "Transfer", Icon: Bus },
  HOTEL: { label: "Hotel / room", Icon: BedDouble },
  FOOD: { label: "Food", Icon: Utensils },
  FUEL: { label: "Fuel", Icon: Fuel },
  ACTIVITY: { label: "Activity / tickets", Icon: Ticket },
  OTHER: { label: "Other", Icon: Receipt },
});

// Warm tints per cost kind — colour for the icon chip + the
// stacked cost-by-type bar. Distinct hues so adjacent bar segments read apart.
const KIND_COLOR: Record<CostKind, { chip: string; bar: string }> = {
  FLIGHT: { chip: "bg-sea/10 text-sea", bar: "#8fc3e6" },
  TRAIN: { chip: "bg-sea/10 text-sea-deep", bar: "#6FA3BC" },
  TAXI: { chip: "bg-mint/10 text-mint", bar: "#6ee0c4" },
  TRANSFER: { chip: "bg-mint/10 text-mint", bar: "#4fb8a0" },
  HOTEL: { chip: "bg-coral/10 text-coral", bar: "#ffa88c" },
  FOOD: { chip: "bg-warn/15 text-warn", bar: "#f2c46b" },
  FUEL: { chip: "bg-coral/10 text-coral", bar: "#ffa88c" },
  ACTIVITY: { chip: "bg-mint/10 text-mint", bar: "#9be8d6" },
  OTHER: { chip: "bg-ink/[0.05] text-ink-muted", bar: "#7f97ab" },
};

// Status accent strip across the top of each trip card.

const TRIP_STATUS_CLASS: Record<TripStatus, string> = {
  PLANNED: "text-ink-muted border-line bg-ink/[0.03]",
  BOOKED: "text-sea border-sea/25 bg-sea/10",
  ACTIVE: "text-coral border-coral/25 bg-coral/10",
  DONE: "text-mint border-mint/25 bg-mint/10",
};

const COST_STATUS_CLASS: Record<CostStatus, string> = {
  PLANNED: "text-ink-muted border-line bg-ink/[0.03]",
  BOOKED: "text-sea border-sea/25 bg-sea/10",
  PAID: "text-coral border-coral/25 bg-coral/10",
  REIMBURSED: "text-mint border-mint/25 bg-mint/10",
};

function eurOf(c: TripCostFull): number {
  return toMain(c.amount, c.currency);
}
function sumEur(costs: TripCostFull[], pred: (c: TripCostFull) => boolean): number {
  return costs.reduce((s, c) => (pred(c) ? s + eurOf(c) : s), 0);
}
function kindBreakdown(costs: TripCostFull[]) {
  const total = sumEur(costs, () => true);
  if (total <= 0) return [];
  const byKind = new Map<CostKind, number>();
  for (const c of costs) byKind.set(c.kind, (byKind.get(c.kind) ?? 0) + eurOf(c));
  return [...byKind.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([kind, amt]) => ({ kind, amt, pct: (amt / total) * 100 }));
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

export function TravelClient({ trips }: { trips: TripFull[] }) {
  const router = useRouter();

  // Trip modal
  const [tripOpen, setTripOpen] = useState(false);
  const [editingTrip, setEditingTrip] = useState<TripFull | null>(null);
  const [tripForm, setTripForm] = useState(emptyTrip());

  // Cost modal
  const [costOpen, setCostOpen] = useState(false);
  const [editingCost, setEditingCost] = useState<TripCostFull | null>(null);
  const [costForm, setCostForm] = useState(emptyCost(""));

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function emptyTripState() {
    return emptyTrip();
  }

  // ---- trip handlers ----
  function openAddTrip() {
    setEditingTrip(null);
    setTripForm(emptyTripState());
    setError("");
    setTripOpen(true);
  }
  function openEditTrip(t: TripFull) {
    setEditingTrip(t);
    setTripForm({
      name: t.name,
      origin: t.origin ?? "",
      destination: t.destination ?? "",
      purpose: t.purpose ?? "",
      startDate: t.startDate ?? "",
      endDate: t.endDate ?? "",
      status: t.status,
      note: t.note ?? "",
    });
    setError("");
    setTripOpen(true);
  }
  async function submitTrip(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!tripForm.name.trim()) return setError(tr("Name is required"));
    setBusy(true);
    try {
      const body = {
        name: tripForm.name.trim(),
        origin: tripForm.origin.trim() || null,
        destination: tripForm.destination.trim() || null,
        purpose: tripForm.purpose.trim() || null,
        startDate: tripForm.startDate || null,
        endDate: tripForm.endDate || null,
        status: tripForm.status,
        note: tripForm.note.trim() || null,
      };
      const res = await fetch(
        editingTrip ? `/api/trips/${editingTrip.id}` : "/api/trips",
        {
          method: editingTrip ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || tr("Save failed"));
        return;
      }
      setTripOpen(false);
      router.refresh();
    } catch {
      setError(tr("Network error"));
    } finally {
      setBusy(false);
    }
  }
  async function removeTrip(t: TripFull) {
    if (
      !confirm(
        trn("Delete \"{name}\" and its {costs} cost line? This can't be undone.", "Delete \"{name}\" and its {costs} cost lines? This can't be undone.", t.costs.length, { name: t.name, costs: t.costs.length }),
      )
    )
      return;
    const res = await fetch(`/api/trips/${t.id}`, { method: "DELETE" });
    if (!res.ok) {
      setError(tr("Couldn't delete the trip - try again"));
      return;
    }
    router.refresh();
  }

  // ---- cost handlers ----
  function openAddCost(tripId: string) {
    setEditingCost(null);
    setCostForm(emptyCost(tripId));
    setError("");
    setCostOpen(true);
  }
  function openEditCost(c: TripCostFull) {
    setEditingCost(c);
    setCostForm({
      tripId: c.tripId,
      kind: c.kind,
      label: c.label,
      date: c.date ?? "",
      amount: String(c.amount),
      currency: c.currency,
      reimbursable: c.reimbursable,
      status: c.status,
      note: c.note ?? "",
      receiptUrl: c.receiptUrl ?? "",
    });
    setError("");
    setCostOpen(true);
  }
  async function submitCost(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!costForm.label.trim()) return setError(tr("Label is required"));
    const amount = parseFloat(costForm.amount);
    // Negative = a refund or credit (e.g. a cancelled leg); 0 = a line kept for the record.
    if (!Number.isFinite(amount)) return setError(tr("Amount must be a number"));
    setBusy(true);
    try {
      const base = {
        kind: costForm.kind,
        label: costForm.label.trim(),
        date: costForm.date || null,
        amount,
        currency: costForm.currency,
        reimbursable: costForm.reimbursable,
        status: costForm.status,
        note: costForm.note.trim() || null,
        receiptUrl: costForm.receiptUrl.trim() || null,
      };
      const res = await fetch(
        editingCost ? `/api/trip-costs/${editingCost.id}` : "/api/trip-costs",
        {
          method: editingCost ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            editingCost ? base : { ...base, tripId: costForm.tripId },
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
  async function removeCost(c: TripCostFull) {
    if (!confirm(tr("Delete \"{label}\"?", { label: c.label }))) return;
    const res = await fetch(`/api/trip-costs/${c.id}`, { method: "DELETE" });
    if (!res.ok) {
      setError(tr("Couldn't delete the cost line - try again"));
      return;
    }
    router.refresh();
  }

  // ---- export a reimbursement claim (CSV) for the employer ----
  function exportClaim(t: TripFull) {
    const lines = t.costs.filter((c) => c.reimbursable);
    if (lines.length === 0) return;
    const esc = (v: string | number) => {
      let s = String(v ?? "");
      // Excel/Sheets formula-injection guard: neutralize a leading = + - @ (and
      // the tab / CR that some importers strip first). Plain numbers are left
      // alone — a guarded "-57.77" refund became text and fell out of HR's SUM.
      if (!/^-?\d+(\.\d+)?$/.test(s) && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const route = [t.origin, t.destination].filter(Boolean).join(" → ");
    const dates = [t.startDate, t.endDate].filter(Boolean).join(" → ");
    const header = [
      tr("Date"),
      tr("Type"),
      tr("Description"),
      tr("Amount"),
      tr("Currency"),
      mainCurrency(),
      tr("Status"),
      tr("Receipt"),
      tr("Note"),
    ];
    const body = lines.map((c) => [
      c.date ?? "",
      KIND_META[c.kind].label,
      c.label,
      c.amount.toFixed(2),
      c.currency,
      eurOf(c).toFixed(2),
      codeLabelLower(c.status),
      c.receiptUrl ?? "",
      c.note ?? "",
    ]);
    const totalEur = sumEur(lines, () => true);
    const meta = [
      [tr("Reimbursement claim: {name}", { name: t.name })],
      route ? [route] : [],
      dates ? [dates] : [],
      [],
    ].filter((r) => r.length > 0);
    const footer = [[], ["", "", tr("Total ({mainCurrency})", { mainCurrency: mainCurrency() }), "", "", totalEur.toFixed(2)]];
    const rows = [...meta, header, ...body, ...footer];
    const csv = rows.map((r) => r.map(esc).join(",")).join("\r\n");
    const blob = new Blob(["﻿" + csv], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = t.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    a.href = url;
    a.download = `claim-${slug || "trip"}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // ---- totals across all trips ----
  const allCosts = trips.flatMap((t) => t.costs);
  const totalEur = sumEur(allCosts, () => true);
  const reimbEur = sumEur(allCosts, (c) => c.reimbursable);
  const personalEur = sumEur(allCosts, (c) => !c.reimbursable);
  const outstandingEur = sumEur(
    allCosts,
    (c) => c.reimbursable && c.status !== "REIMBURSED",
  );
  // Cash you're actually down right now = your final share + reimbursable
  // money you've fronted but nobody has paid back yet.
  const outOfPocketEur = personalEur + outstandingEur;

  return (
    <div>
      {/* Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="card p-5 relative overflow-hidden">
          <div className="flex items-center gap-2 mb-2">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center bg-coral/10 text-coral">
              <Plane size={16} />
            </span>
            <p className="text-sm text-ink-soft">{tr("Total travel cost")}</p>
          </div>
          <p className="text-2xl font-semibold">
            {formatMoney(totalEur)}
          </p>
          <p className="text-xs text-ink-muted mt-1">
            {trnx("{trips} trip · ≈{mainCurrency}", "{trips} trips · ≈{mainCurrency}", trips.length, { trips: trips.length, mainCurrency: mainCurrency() })}
          </p>
        </div>
        <div className="card p-5 relative overflow-hidden">
          <div className="flex items-center gap-2 mb-2">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center bg-sea/10 text-sea">
              <Banknote size={16} />
            </span>
            <p className="text-sm text-ink-soft">{tr("Reimbursable by others")}</p>
          </div>
          <p className="text-2xl font-semibold text-sea">
            {formatMoney(reimbEur)}
          </p>
          {reimbEur > 0 ? (
            <>
              <div className="mt-2 h-1.5 rounded-full overflow-hidden bg-ink/[0.06] flex">
                <div
                  className="bg-mint"
                  style={{
                    width: `${((reimbEur - outstandingEur) / reimbEur) * 100}%`,
                  }}
                  title={tr("Claimed back")}
                />
                <div
                  className="bg-sea"
                  style={{ width: `${(outstandingEur / reimbEur) * 100}%` }}
                  title={tr("Still to claim")}
                />
              </div>
              <p className="text-xs text-ink-muted mt-1">
                {trx("{outstandingEur} still to claim", { outstandingEur: formatMoney(outstandingEur) })}
              </p>
            </>
          ) : (
            <p className="text-xs text-ink-muted mt-1">{tr("nothing to claim yet")}</p>
          )}
        </div>
        <div className="card p-5 relative overflow-hidden">
          <div className="flex items-center gap-2 mb-2">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center bg-coral/10 text-coral">
              <Wallet size={16} />
            </span>
            <p className="text-sm text-ink-soft">{tr("Your share")}</p>
          </div>
          <p className="text-2xl font-semibold text-coral">
            {formatMoney(personalEur)}
          </p>
          <p className="text-xs text-ink-muted mt-1">
            {tr("final cost to you")}
          </p>
        </div>
        <div className="card p-5 relative overflow-hidden">
          <div className="flex items-center gap-2 mb-2">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center bg-warn/15 text-warn">
              <CircleDollarSign size={16} />
            </span>
            <p className="text-sm text-ink-soft">{tr("Out of pocket now")}</p>
          </div>
          <p className="text-2xl font-semibold text-coral">
            {formatMoney(outOfPocketEur)}
          </p>
          <p className="text-xs text-ink-muted mt-1">
            {trx("incl. {outstandingEur} unclaimed", { outstandingEur: formatMoney(outstandingEur) })}
          </p>
        </div>
      </div>

      <div className="flex justify-between items-center mb-4">
        <h2 className="text-sm text-ink-soft">{tr("Trips")}</h2>
        <button
          onClick={openAddTrip}
          className="btn-primary flex items-center gap-2 text-sm"
        >
          <Plus size={16} />{tr(" Add trip")}
        </button>
      </div>

      {/* Trip cards */}
      <div className="space-y-5">
        {trips.map((t) => {
          const tTotal = sumEur(t.costs, () => true);
          const tReimb = sumEur(t.costs, (c) => c.reimbursable);
          const tPersonal = sumEur(t.costs, (c) => !c.reimbursable);
          return (
            <div key={t.id} className="card p-6 relative overflow-hidden">
              {/* header */}
              <div className="flex items-start justify-between gap-4 mb-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-semibold text-lg truncate">
                      {t.name}
                    </h3>
                    <Badge className={TRIP_STATUS_CLASS[t.status]}>
                      {codeLabelLower(t.status)}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-3 flex-wrap text-sm text-ink-soft mt-1">
                    {(t.origin || t.destination) && (
                      <span className="inline-flex items-center gap-1.5">
                        {t.origin || "—"}
                        <ArrowRight size={13} className="text-ink-muted" />
                        {t.destination || "—"}
                      </span>
                    )}
                    {(t.startDate || t.endDate) && (
                      <span className="inline-flex items-center gap-1.5 text-ink-muted">
                        <CalendarDays size={13} />
                        {formatDate(t.startDate)}
                        {t.endDate ? ` → ${formatDate(t.endDate)}` : ""}
                      </span>
                    )}
                    {t.purpose && (
                      <span className="inline-flex items-center gap-1.5 text-ink-muted">
                        <Briefcase size={13} />
                        {t.purpose}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-start gap-1 shrink-0">
                  <div className="text-right mr-2">
                    <p className="text-xl font-semibold leading-none">
                      {formatMoney(tTotal)}
                    </p>
                    <p className="text-xs text-ink-muted mt-1">{tr("total")}</p>
                  </div>
                  <button
                    onClick={() => openEditTrip(t)}
                    className="p-1.5 rounded-md text-ink-muted hover:text-ink hover:bg-ink/[0.04]"
                    aria-label={tr("Edit trip")}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    onClick={() => removeTrip(t)}
                    className="p-1.5 rounded-md text-ink-muted hover:text-coral hover:bg-ink/[0.04]"
                    aria-label={tr("Delete trip")}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>

              {/* cost-by-type breakdown */}
              {(() => {
                const segs = kindBreakdown(t.costs);
                return segs.length > 0 ? (
                  <div className="flex h-2 rounded-full overflow-hidden bg-ink/[0.04] mb-4">
                    {segs.map((s) => (
                      <div
                        key={s.kind}
                        style={{
                          width: `${s.pct}%`,
                          background: KIND_COLOR[s.kind].bar,
                        }}
                        title={`${KIND_META[s.kind].label}: ${formatMoney(
                          s.amt,
                        )} (${Math.round(s.pct)}%)`}
                      />
                    ))}
                  </div>
                ) : null;
              })()}

              {/* cost lines - folded for finished trips  */}
              {t.costs.length > 0 ? (
                <details className="group/lines" open={t.status !== "DONE"}>
                <summary className="flex cursor-pointer list-none items-center gap-2 py-2 text-xs font-medium text-ink-muted hover:text-ink [&::-webkit-details-marker]:hidden">
                  <span className="transition-transform group-open/lines:rotate-90">›</span>
                  {trnx("{costs} cost line", "{costs} cost lines", t.costs.length, { costs: t.costs.length })}
                </summary>
                <div className="divide-y divide-line/70 border-y border-line/70">
                  {t.costs.map((c) => {
                    const { Icon, label } = KIND_META[c.kind];
                    return (
                      <div
                        key={c.id}
                        className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1.5 py-2.5 text-sm group"
                      >
                        <span
                          className={cn(
                            "shrink-0 w-8 h-8 rounded-lg flex items-center justify-center",
                            KIND_COLOR[c.kind].chip,
                          )}
                          title={label}
                        >
                          <Icon size={16} />
                        </span>
                        <div className="min-w-0 flex-1 basis-[calc(100%-2.75rem)] sm:basis-0">
                          <p className="truncate font-medium text-ink">
                            {c.label}
                          </p>
                          <p className="text-xs text-ink-muted">
                            {formatDate(c.date)}
                          </p>
                        </div>
                        <Badge
                          className={cn(
                            "ml-11 sm:ml-0",
                            c.reimbursable
                              ? "text-sea border-sea/25 bg-sea/10"
                              : "text-coral border-coral/25 bg-coral/10",
                          )}
                        >
                          {c.reimbursable
                            ? tr("Reimbursable")
                            : tr("Yours")}
                        </Badge>
                        <Badge className={COST_STATUS_CLASS[c.status]}>
                          {codeLabelLower(c.status)}
                        </Badge>
                        <div className="text-right shrink-0 ml-auto sm:ml-0 sm:w-28">
                          <p className="font-medium tabular-nums">
                            {formatAmount(c.amount, c.currency)}
                          </p>
                          {c.currency !== mainCurrency() && (
                            <p className="text-xs text-ink-muted tabular-nums">
                              ≈ {formatMoney(eurOf(c))}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {c.receiptUrl &&
                            (/^https?:\/\//i.test(c.receiptUrl) ? (
                              <a
                                href={c.receiptUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="p-1.5 rounded-md text-sea hover:bg-sea/10"
                                aria-label={tr("Open receipt")}
                                title={c.receiptUrl}
                              >
                                <Paperclip size={14} />
                              </a>
                            ) : (
                              <span
                                className="p-1.5 rounded-md text-ink-muted"
                                aria-label={tr("Receipt reference")}
                                title={c.receiptUrl}
                              >
                                <Paperclip size={14} />
                              </span>
                            ))}
                          <button
                            onClick={() => openEditCost(c)}
                            className="p-1.5 rounded-md text-ink-muted hover:text-ink hover:bg-ink/[0.04]"
                            aria-label={tr("Edit cost")}
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            onClick={() => removeCost(c)}
                            className="p-1.5 rounded-md text-ink-muted hover:text-coral hover:bg-ink/[0.04]"
                            aria-label={tr("Delete cost")}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                </details>
              ) : (
                <p className="text-sm text-ink-muted py-3 border-y border-line/70">
                  {tr("No costs yet. Add the first leg.")}
                </p>
              )}

              {/* footer */}
              <div className="flex items-center justify-between gap-3 flex-wrap pt-3">
                <div className="flex items-center gap-4 text-xs text-ink-muted">
                    <>
                      <span>
                        {trx("Others {part}", { part: <span className="text-sea font-medium tabular-nums">
                          {formatMoney(tReimb)}
                        </span> })}
                      </span>
                      <span>
                        {trx("You {part}", { part: <span className="text-coral font-medium tabular-nums">
                          {formatMoney(tPersonal)}
                        </span> })}
                      </span>
                    </>
                </div>
                <div className="flex items-center gap-2">
                  {tReimb > 0 && (
                    <button
                      onClick={() => exportClaim(t)}
                      className="btn-secondary flex items-center gap-2 text-sm py-1.5 px-3"
                      title={tr("Download a CSV of the reimbursable lines to claim from your employer")}
                    >
                      <FileDown size={15} />{tr(" Export claim")}
                    </button>
                  )}
                  <button
                    onClick={() => openAddCost(t.id)}
                    className="btn-secondary flex items-center gap-2 text-sm py-1.5 px-3"
                  >
                    <Plus size={15} />{tr(" Add cost")}
                  </button>
                </div>
              </div>
            </div>
          );
        })}

        {trips.length === 0 && (
          <div className="card p-10 text-center text-ink-muted">
            {tr("No trips yet. Add your first one. For example a customer visit.")}
          </div>
        )}
      </div>

      {/* Trip modal */}
      {tripOpen && (
        <Modal
          title={editingTrip ? tr("Edit trip") : tr("Add trip")}
          onClose={() => setTripOpen(false)}
        >
          <form onSubmit={submitTrip} className="space-y-4">
            {error && (
              <p className="text-sm text-coral bg-coral/10 rounded-lg p-3">
                {error}
              </p>
            )}
            <div>
              <label className="block text-sm text-ink-soft mb-1">{tr("Name")}</label>
              <input
                value={tripForm.name}
                onChange={(e) =>
                  setTripForm({ ...tripForm, name: e.target.value })
                }
                className="input-field"
                placeholder={tr("e.g. Customer visit")}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-ink-soft mb-1">{tr("From")}</label>
                <input
                  value={tripForm.origin}
                  onChange={(e) =>
                    setTripForm({ ...tripForm, origin: e.target.value })
                  }
                  className="input-field"
                  placeholder={tr("Hometown")}
                />
              </div>
              <div>
                <label className="block text-sm text-ink-soft mb-1">{tr("To")}</label>
                <input
                  value={tripForm.destination}
                  onChange={(e) =>
                    setTripForm({ ...tripForm, destination: e.target.value })
                  }
                  className="input-field"
                  placeholder={tr("City")}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("Start date")}
                </label>
                <input
                  type="date"
                  value={tripForm.startDate}
                  onChange={(e) =>
                    setTripForm({ ...tripForm, startDate: e.target.value })
                  }
                  className="input-field"
                />
              </div>
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("End date")}
                </label>
                <input
                  type="date"
                  value={tripForm.endDate}
                  onChange={(e) =>
                    setTripForm({ ...tripForm, endDate: e.target.value })
                  }
                  className="input-field"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("Purpose")}
                </label>
                <input
                  value={tripForm.purpose}
                  onChange={(e) =>
                    setTripForm({ ...tripForm, purpose: e.target.value })
                  }
                  className="input-field"
                  placeholder={tr("Onboarding / Onsite / Personal")}
                />
              </div>
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("Status")}
                </label>
                <select
                  value={tripForm.status}
                  onChange={(e) =>
                    setTripForm({
                      ...tripForm,
                      status: e.target.value as TripStatus,
                    })
                  }
                  className="input-field"
                >
                  {TRIP_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {codeLabel(s)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-sm text-ink-soft mb-1">{tr("Note")}</label>
              <input
                value={tripForm.note}
                onChange={(e) =>
                  setTripForm({ ...tripForm, note: e.target.value })
                }
                className="input-field"
                placeholder={tr("optional")}
              />
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTripOpen(false)}
                className="btn-secondary flex-1"
              >
                {tr("Cancel")}
              </button>
              <button
                type="submit"
                className="btn-primary flex-1"
                disabled={busy}
              >
                {busy ? tr("Saving…") : editingTrip ? tr("Save") : tr("Add")}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Cost modal */}
      {costOpen && (
        <Modal
          title={editingCost ? tr("Edit cost") : tr("Add cost")}
          onClose={() => setCostOpen(false)}
        >
          <form onSubmit={submitCost} className="space-y-4">
            {error && (
              <p className="text-sm text-coral bg-coral/10 rounded-lg p-3">
                {error}
              </p>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-ink-soft mb-1">{tr("Type")}</label>
                <select
                  value={costForm.kind}
                  onChange={(e) =>
                    setCostForm({
                      ...costForm,
                      kind: e.target.value as CostKind,
                    })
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
                <label className="block text-sm text-ink-soft mb-1">{tr("Date")}</label>
                <input
                  type="date"
                  value={costForm.date}
                  onChange={(e) =>
                    setCostForm({ ...costForm, date: e.target.value })
                  }
                  className="input-field"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm text-ink-soft mb-1">{tr("Label")}</label>
              <input
                value={costForm.label}
                onChange={(e) =>
                  setCostForm({ ...costForm, label: e.target.value })
                }
                className="input-field"
                placeholder={tr("e.g. AAA → BBB flight")}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("Amount")}
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={costForm.amount}
                  onChange={(e) =>
                    setCostForm({ ...costForm, amount: e.target.value })
                  }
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
                  value={costForm.currency}
                  onChange={(e) =>
                    setCostForm({ ...costForm, currency: e.target.value })
                  }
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
              <label className="block text-sm text-ink-soft mb-1">{tr("Status")}</label>
              <select
                value={costForm.status}
                onChange={(e) =>
                  setCostForm({
                    ...costForm,
                    status: e.target.value as CostStatus,
                  })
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
            <label className="flex items-center gap-2 text-sm text-ink-soft">
              <input
                type="checkbox"
                checked={costForm.reimbursable}
                onChange={(e) =>
                  setCostForm({ ...costForm, reimbursable: e.target.checked })
                }
                className="accent-coral"
              />
              {tr("Somebody else pays this back")}
            </label>
            <div>
              <label className="block text-sm text-ink-soft mb-1">{tr("Note")}</label>
              <input
                value={costForm.note}
                onChange={(e) =>
                  setCostForm({ ...costForm, note: e.target.value })
                }
                className="input-field"
                placeholder={tr("optional")}
              />
            </div>
            <div>
              <label className="block text-sm text-ink-soft mb-1">
                {tr("Receipt link / reference")}
              </label>
              <input
                value={costForm.receiptUrl}
                onChange={(e) =>
                  setCostForm({ ...costForm, receiptUrl: e.target.value })
                }
                className="input-field"
                placeholder={tr("https://… or invoice file reference")}
              />
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCostOpen(false)}
                className="btn-secondary flex-1"
              >
                {tr("Cancel")}
              </button>
              <button
                type="submit"
                className="btn-primary flex-1"
                disabled={busy}
              >
                {busy ? tr("Saving…") : editingCost ? tr("Save") : tr("Add")}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

function emptyTrip() {
  return {
    name: "",
    origin: "",
    destination: "",
    purpose: "",
    startDate: "",
    endDate: "",
    status: "PLANNED" as TripStatus,
    note: "",
  };
}

function emptyCost(tripId: string) {
  return {
    tripId,
    kind: "OTHER" as CostKind,
    label: "",
    date: "",
    amount: "",
    currency: mainCurrency(),
    reimbursable: false,
    status: "PLANNED" as CostStatus,
    note: "",
    receiptUrl: "",
  };
}
