"use client";

import { useCallback, useEffect, useState } from "react";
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
  Users,
  ExternalLink,
  Hourglass,
  Target,
  TreePalm,
  CreditCard,
  Search,
  Unlink,
  Link2,
  type LucideIcon,
} from "lucide-react";
import { formatMoney, formatAmount, formatDate, cn } from "@/lib/utils";
import { toMain, pickerCurrencies, mainCurrency } from "@/lib/currency";
import {
  budgetState,
  chargedEur,
  daysToNext,
  kindBreakdown,
  nightsBetween,
  perPerson,
  plannedEur,
  allCostsEur,
  plannedPaidEur,
  splitByTime,
  suggestsAccrual,
} from "@/lib/holidays";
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

export interface HolidayCostFull {
  id: string;
  tripId: string;
  kind: CostKind;
  label: string;
  date: string | null;
  amount: number;
  currency: string;
  status: CostStatus;
  note: string | null;
  receiptUrl: string | null;
}

/** A real bank charge tagged to this holiday. Already in the spending totals. */
export interface LinkedCharge {
  id: string;
  merchant: string;
  date: string;
  accrualDate: string | null;
  amount: number;
  currency: string;
  type: "EXPENSE" | "INCOME";
  account: string | null;
  category: string | null;
}

interface CandidateCharge extends Omit<LinkedCharge, "type"> {
  type: "EXPENSE" | "INCOME";
  linked: boolean;
}

export interface HolidayFull {
  id: string;
  name: string;
  origin: string | null;
  destination: string | null;
  startDate: string | null;
  endDate: string | null;
  datesTentative: boolean;
  travellers: number;
  budget: number | null;
  bookingUrl: string | null;
  status: TripStatus;
  note: string | null;
  costs: HolidayCostFull[];
  charges: LinkedCharge[];
}

const TRIP_STATUSES: TripStatus[] = ["PLANNED", "BOOKED", "ACTIVE", "DONE"];
// REIMBURSED is a work-travel state (the employer paid you back) and has no
// meaning on a holiday — a holiday line is either coming, booked, or paid.
const COST_STATUSES: CostStatus[] = ["PLANNED", "BOOKED", "PAID"];
const COST_KINDS: CostKind[] = [
  "FLIGHT",
  "HOTEL",
  "FOOD",
  "ACTIVITY",
  "TRANSFER",
  "TAXI",
  "TRAIN",
  "FUEL",
  "OTHER",
];

const KIND_META: Record<CostKind, { label: string; Icon: LucideIcon }> = lazy({
  FLIGHT: { label: "Flight", Icon: Plane },
  TRAIN: { label: "Train", Icon: TrainFront },
  TAXI: { label: "Taxi", Icon: Car },
  TRANSFER: { label: "Transfer", Icon: Bus },
  HOTEL: { label: "Hotel / room", Icon: BedDouble },
  FOOD: { label: "Food & drink", Icon: Utensils },
  FUEL: { label: "Fuel", Icon: Fuel },
  ACTIVITY: { label: "Activity / tickets", Icon: Ticket },
  OTHER: { label: "Other", Icon: Receipt },
});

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


const TRIP_STATUS_CLASS: Record<TripStatus, string> = {
  PLANNED: "text-ink-muted border-line bg-ink/[0.03]",
  BOOKED: "text-sea border-sea/25 bg-sea/10",
  ACTIVE: "text-coral border-coral/25 bg-coral/10",
  DONE: "text-mint border-mint/25 bg-mint/10",
};

const COST_STATUS_CLASS: Record<CostStatus, string> = {
  PLANNED: "text-ink-muted border-line bg-ink/[0.03]",
  BOOKED: "text-sea border-sea/25 bg-sea/10",
  PAID: "text-mint border-mint/25 bg-mint/10",
  REIMBURSED: "text-mint border-mint/25 bg-mint/10",
};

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

export function HolidaysClient({
  holidays,
  today,
}: {
  holidays: HolidayFull[];
  /** Server-supplied YYYY-MM-DD, so the countdown can't hydrate differently. */
  today: string;
}) {
  const router = useRouter();

  const [tripOpen, setTripOpen] = useState(false);
  const [editingTrip, setEditingTrip] = useState<HolidayFull | null>(null);
  const [tripForm, setTripForm] = useState(emptyHoliday());

  const [costOpen, setCostOpen] = useState(false);
  const [editingCost, setEditingCost] = useState<HolidayCostFull | null>(null);
  const [costForm, setCostForm] = useState(emptyCost(""));

  // "Link a real charge" picker
  const [linkTrip, setLinkTrip] = useState<HolidayFull | null>(null);
  const [linkQuery, setLinkQuery] = useState("");
  const [linkResults, setLinkResults] = useState<CandidateCharge[]>([]);
  const [linkLoading, setLinkLoading] = useState(false);
  const [accrueToTrip, setAccrueToTrip] = useState(true);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // ---- holiday handlers ----
  function openAddTrip() {
    setEditingTrip(null);
    setTripForm(emptyHoliday());
    setError("");
    setTripOpen(true);
  }
  function openEditTrip(h: HolidayFull) {
    setEditingTrip(h);
    setTripForm({
      name: h.name,
      origin: h.origin ?? "",
      destination: h.destination ?? "",
      startDate: h.startDate ?? "",
      endDate: h.endDate ?? "",
      datesTentative: h.datesTentative,
      travellers: String(h.travellers),
      budget: h.budget != null ? String(h.budget) : "",
      bookingUrl: h.bookingUrl ?? "",
      status: h.status,
      note: h.note ?? "",
    });
    setError("");
    setTripOpen(true);
  }
  async function submitTrip(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!tripForm.name.trim()) return setError(tr("Name is required"));
    const travellers = parseInt(tripForm.travellers, 10);
    if (!Number.isFinite(travellers) || travellers < 1)
      return setError(tr("At least one traveller"));
    const budget = tripForm.budget.trim() ? parseFloat(tripForm.budget) : null;
    if (budget !== null && (!Number.isFinite(budget) || budget < 0))
      return setError(tr("Budget must be a positive number"));
    setBusy(true);
    try {
      const body = {
        kind: "HOLIDAY" as const,
        name: tripForm.name.trim(),
        origin: tripForm.origin.trim() || null,
        destination: tripForm.destination.trim() || null,
        startDate: tripForm.startDate || null,
        endDate: tripForm.endDate || null,
        datesTentative: tripForm.datesTentative,
        travellers,
        budget,
        bookingUrl: tripForm.bookingUrl.trim() || null,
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
  async function removeTrip(h: HolidayFull) {
    if (
      !confirm(
        [
          trn("Delete \"{name}\" and its {n} cost line?", "Delete \"{name}\" and its {n} cost lines?", h.costs.length, { name: h.name, n: h.costs.length }),
          trn("{n} linked charge stays in your transactions. Only the link goes.", "{n} linked charges stay in your transactions. Only the link goes.", h.charges.length, { n: h.charges.length }),
        ].join(" "),
      )
    )
      return;
    const res = await fetch(`/api/trips/${h.id}`, { method: "DELETE" });
    if (!res.ok) {
      setError(tr("Couldn't delete the holiday - try again"));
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
  function openEditCost(c: HolidayCostFull) {
    setEditingCost(c);
    setCostForm({
      tripId: c.tripId,
      kind: c.kind,
      label: c.label,
      date: c.date ?? "",
      amount: String(c.amount),
      currency: c.currency,
      status: c.status === "REIMBURSED" ? "PAID" : c.status,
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
        reimbursable: false,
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
  async function removeCost(c: HolidayCostFull) {
    if (!confirm(tr("Delete \"{label}\"?", { label: c.label }))) return;
    const res = await fetch(`/api/trip-costs/${c.id}`, { method: "DELETE" });
    if (!res.ok) {
      setError(tr("Couldn't delete the cost line - try again"));
      return;
    }
    router.refresh();
  }

  // ---- linking real charges ----
  const runSearch = useCallback(
    async (tripId: string, q: string) => {
      setLinkLoading(true);
      try {
        const params = new URLSearchParams({ tripId, q });
        const res = await fetch(`/api/transactions/search?${params}`);
        if (!res.ok) {
          setError(tr("Couldn't load charges"));
          setLinkResults([]);
          return;
        }
        const json = await res.json();
        setLinkResults(json.data ?? []);
      } catch {
        setError(tr("Network error"));
        setLinkResults([]);
      } finally {
        setLinkLoading(false);
      }
    },
    [],
  );

  // Load the most recent charges as soon as the picker opens, and re-search as
  // the query changes (debounced — one request per pause, not per keystroke).
  useEffect(() => {
    if (!linkTrip) return;
    const id = setTimeout(() => void runSearch(linkTrip.id, linkQuery), 250);
    return () => clearTimeout(id);
  }, [linkTrip, linkQuery, runSearch]);

  function openLink(h: HolidayFull) {
    setLinkTrip(h);
    setLinkQuery("");
    setLinkResults([]);
    setAccrueToTrip(true);
    setError("");
  }

  async function linkCharge(c: CandidateCharge) {
    if (!linkTrip) return;
    setBusy(true);
    try {
      // A cost belongs to the month of the trip, not the month of
      // the charge. Only offered when the two months actually differ.
      const accrue =
        accrueToTrip && suggestsAccrual(c.date, linkTrip.startDate)
          ? { accrualDate: linkTrip.startDate }
          : {};
      const res = await fetch(`/api/transactions/${c.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tripId: linkTrip.id, ...accrue }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || tr("Couldn't link that charge"));
        return;
      }
      setLinkTrip(null);
      router.refresh();
    } catch {
      setError(tr("Network error"));
    } finally {
      setBusy(false);
    }
  }

  async function unlinkCharge(c: LinkedCharge) {
    if (!confirm(tr("Unlink \"{merchant}\"? The transaction itself stays.", { merchant: c.merchant })))
      return;
    const res = await fetch(`/api/transactions/${c.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tripId: null }),
    });
    if (!res.ok) {
      setError(tr("Couldn't unlink that charge - try again"));
      return;
    }
    router.refresh();
  }

  // ---- totals across all holidays ----
  const allCosts = holidays.flatMap((h) => h.costs);
  const allCharges = holidays.flatMap((h) => h.charges);
  const plannedTotal = plannedEur(allCosts);
  const allInTotal = holidays.reduce((s, h) => s + allCostsEur(h.costs, h.charges), 0);
  const chargedTotal = chargedEur(allCharges);
  const budgetedTotal = holidays.reduce((s, h) => s + (h.budget ?? 0), 0);
  const budgetedSpent = holidays.reduce(
    (s, h) => (h.budget != null ? s + plannedEur(h.costs) : s),
    0,
  );
  const overallBudget = budgetState(budgetedSpent, budgetedTotal || null);

  const { upcoming, past } = splitByTime(holidays, today);
  const next = daysToNext(upcoming, today);

  const cardProps = {
    onEdit: openEditTrip,
    onDelete: removeTrip,
    onAddCost: openAddCost,
    onEditCost: openEditCost,
    onDeleteCost: removeCost,
    onLink: openLink,
    onUnlink: unlinkCharge,
  };

  return (
    <div>
      {/* Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="card p-5 relative overflow-hidden">
          <div className="flex items-center gap-2 mb-2">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center bg-warn/15 text-warn">
              <TreePalm size={16} />
            </span>
            <p className="text-sm text-ink-soft">{tr("All costs")}</p>
          </div>
          <p className="text-2xl font-semibold tabular-nums">
            {formatMoney(allInTotal)}
          </p>
          <p className="text-xs text-ink-muted mt-1">
            {trnx("{holidays} holiday · planned {plannedTotal}", "{holidays} holidays · planned {plannedTotal}", holidays.length, { holidays: holidays.length, plannedTotal: formatMoney(plannedTotal) })}
          </p>
        </div>

        <div className="card p-5 relative overflow-hidden">
          <div className="flex items-center gap-2 mb-2">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center bg-mint/10 text-mint">
              <CreditCard size={16} />
            </span>
            <p className="text-sm text-ink-soft">{tr("Actually charged")}</p>
          </div>
          <p className="text-2xl font-semibold tabular-nums text-mint">
            {formatMoney(chargedTotal)}
          </p>
          <p className="text-xs text-ink-muted mt-1">
            {allCharges.length > 0
              ? trn("{allCharges} charge · already in your spending", "{allCharges} charges · already in your spending", allCharges.length, { allCharges: allCharges.length })
              : tr("link a card charge to see it here")}
          </p>
        </div>

        <div className="card p-5 relative overflow-hidden">
          <div className="flex items-center gap-2 mb-2">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center bg-sea/10 text-sea">
              <Target size={16} />
            </span>
            <p className="text-sm text-ink-soft">{tr("Against budget")}</p>
          </div>
          {overallBudget ? (
            <>
              <p
                className={cn(
                  "text-2xl font-semibold tabular-nums",
                  overallBudget.over ? "text-coral" : "text-sea",
                )}
              >
                {formatMoney(overallBudget.delta)}
              </p>
              <p className="text-xs text-ink-muted mt-1">
                {overallBudget.over ? tr("over the budget of {budget}", { budget: formatMoney(budgetedTotal) }) : tr("left of {budget}", { budget: formatMoney(budgetedTotal) })}
              </p>
            </>
          ) : (
            <>
              <p className="text-2xl font-semibold tabular-nums text-ink-muted">
                —
              </p>
              <p className="text-xs text-ink-muted mt-1">{tr("no budget set yet")}</p>
            </>
          )}
        </div>

        <div className="card p-5 relative overflow-hidden">
          <div className="flex items-center gap-2 mb-2">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center bg-coral/10 text-coral">
              <Hourglass size={16} />
            </span>
            <p className="text-sm text-ink-soft">{tr("Next holiday")}</p>
          </div>
          {next ? (
            <>
              <p className="text-2xl font-semibold tabular-nums text-coral">
                {next.days === 0 ? tr("today") : tr("{n} d", { n: next.days })}
              </p>
              <p className="text-xs text-ink-muted mt-1 truncate">
                {next.trip.destination || next.trip.name}
                {next.trip.datesTentative ? tr(" · dates TBC") : ""}
              </p>
            </>
          ) : (
            <>
              <p className="text-2xl font-semibold tabular-nums text-ink-muted">
                —
              </p>
              <p className="text-xs text-ink-muted mt-1">{tr("nothing planned")}</p>
            </>
          )}
        </div>
      </div>

      <div className="flex justify-between items-center mb-4">
        <h2 className="text-sm text-ink-soft">
          {upcoming.length > 0 ? tr("Coming up") : tr("Holidays")}
        </h2>
        <button
          onClick={openAddTrip}
          className="btn-primary flex items-center gap-2 text-sm"
        >
          <Plus size={16} />{tr(" Add holiday")}
        </button>
      </div>

      <div className="space-y-5">
        {upcoming.map((h) => (
          <HolidayCard key={h.id} h={h} {...cardProps} />
        ))}

        {past.length > 0 && (
          <h2 className="text-sm text-ink-soft pt-2">{tr("Been there")}</h2>
        )}
        {past.map((h) => (
          <HolidayCard key={h.id} h={h} {...cardProps} />
        ))}

        {holidays.length === 0 && (
          <div className="card p-10 text-center text-ink-muted">
            {tr("No holidays yet. Add one. Dates can stay tentative until they're agreed.")}
          </div>
        )}
      </div>

      {error && !tripOpen && !costOpen && !linkTrip && (
        <p className="text-sm text-coral bg-coral/10 rounded-lg p-3 mt-4">
          {error}
        </p>
      )}

      {/* Holiday modal */}
      {tripOpen && (
        <Modal
          title={editingTrip ? tr("Edit holiday") : tr("Add holiday")}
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
                placeholder={tr("e.g. Lisbon — autumn break")}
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
                  placeholder={tr("Lisbon")}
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
            <label className="flex items-center gap-2 text-sm text-ink-soft">
              <input
                type="checkbox"
                checked={tripForm.datesTentative}
                onChange={(e) =>
                  setTripForm({ ...tripForm, datesTentative: e.target.checked })
                }
                className="accent-coral"
              />
              {tr("Dates not fixed yet (show as TBC)")}
            </label>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("Travellers")}
                </label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={tripForm.travellers}
                  onChange={(e) =>
                    setTripForm({ ...tripForm, travellers: e.target.value })
                  }
                  className="input-field"
                />
              </div>
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {trx("Budget ({mainCurrency}, optional)", { mainCurrency: mainCurrency() })}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={tripForm.budget}
                  onChange={(e) =>
                    setTripForm({ ...tripForm, budget: e.target.value })
                  }
                  className="input-field"
                  placeholder="e.g. 1200"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm text-ink-soft mb-1">
                {tr("Booking / hotel link")}
              </label>
              <input
                value={tripForm.bookingUrl}
                onChange={(e) =>
                  setTripForm({ ...tripForm, bookingUrl: e.target.value })
                }
                className="input-field"
                placeholder={tr("https://…")}
              />
            </div>
            <div>
              <label className="block text-sm text-ink-soft mb-1">{tr("Status")}</label>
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
                placeholder={tr("e.g. Example Hotel — 4 nights")}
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
                  min="0"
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
                {tr("Booking / receipt link")}
              </label>
              <input
                value={costForm.receiptUrl}
                onChange={(e) =>
                  setCostForm({ ...costForm, receiptUrl: e.target.value })
                }
                className="input-field"
                placeholder={tr("https://… or a booking reference")}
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

      {/* Link-a-charge picker */}
      {linkTrip && (
        <Modal
          title={tr("Link a charge to {name}", { name: linkTrip.name })}
          onClose={() => setLinkTrip(null)}
        >
          <div className="space-y-4">
            {error && (
              <p className="text-sm text-coral bg-coral/10 rounded-lg p-3">
                {error}
              </p>
            )}
            <p className="text-xs text-ink-muted">
              {trx("Tags a real transaction to this holiday. It stays counted {bold}, in your normal spending. This only labels it, so nothing is double-counted.", { bold: <strong>{tr("once")}</strong> })}
            </p>
            <div className="relative">
              <Search
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted"
              />
              <input
                value={linkQuery}
                onChange={(e) => setLinkQuery(e.target.value)}
                className="input-field pl-9"
                placeholder={tr("Search merchant, or type an amount like 123.45")}
                autoFocus
              />
            </div>
            {linkTrip.startDate && (
              <label className="flex items-start gap-2 text-sm text-ink-soft">
                <input
                  type="checkbox"
                  checked={accrueToTrip}
                  onChange={(e) => setAccrueToTrip(e.target.checked)}
                  className="accent-coral mt-0.5"
                />
                <span>
                  {trx("Count it in the holiday's month ({startDate}){part}", { startDate: formatDate(linkTrip.startDate), part: <span className="block text-xs text-ink-muted">
                    {tr("Applied only when the charge falls in a different month. The charge date itself is never altered.")}
                  </span> })}
                </span>
              </label>
            )}

            <div className="max-h-72 overflow-y-auto divide-y divide-line/70 border-y border-line/70">
              {linkLoading && (
                <p className="text-sm text-ink-muted py-3">{tr("Searching…")}</p>
              )}
              {!linkLoading && linkResults.length === 0 && (
                <p className="text-sm text-ink-muted py-3">
                  {tr("Nothing matched. Charges already tied to another trip aren't offered.")}
                </p>
              )}
              {!linkLoading &&
                linkResults.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => linkCharge(c)}
                    disabled={busy}
                    className="w-full flex items-center gap-3 py-2.5 text-left text-sm hover:bg-ink/[0.03] disabled:opacity-50"
                  >
                    <span className="shrink-0 w-8 h-8 rounded-lg flex items-center justify-center bg-mint/10 text-mint">
                      <CreditCard size={15} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-ink">
                        {c.merchant}
                      </span>
                      <span className="block text-xs text-ink-muted">
                        {formatDate(c.date)}
                        {c.account ? ` · ${c.account}` : ""}
                        {c.category ? ` · ${c.category}` : ""}
                      </span>
                    </span>
                    {c.linked && (
                      <Badge className="text-mint border-mint/25 bg-mint/10">
                        {tr("linked")}
                      </Badge>
                    )}
                    <span className="text-right shrink-0 tabular-nums font-medium">
                      {formatAmount(c.amount, c.currency)}
                    </span>
                  </button>
                ))}
            </div>

            <button
              type="button"
              onClick={() => setLinkTrip(null)}
              className="btn-secondary w-full"
            >
              {tr("Done")}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function HolidayCard({
  h,
  onEdit,
  onDelete,
  onAddCost,
  onEditCost,
  onDeleteCost,
  onLink,
  onUnlink,
}: {
  h: HolidayFull;
  onEdit: (h: HolidayFull) => void;
  onDelete: (h: HolidayFull) => void;
  onAddCost: (tripId: string) => void;
  onEditCost: (c: HolidayCostFull) => void;
  onDeleteCost: (c: HolidayCostFull) => void;
  onLink: (h: HolidayFull) => void;
  onUnlink: (c: LinkedCharge) => void;
}) {
  const planned = plannedEur(h.costs);
  const plannedPaid = plannedPaidEur(h.costs);
  const charged = chargedEur(h.charges);
  const allIn = allCostsEur(h.costs, h.charges);
  const nights = nightsBetween(h.startDate, h.endDate);
  const perNight = nights && nights > 0 ? allIn / nights : null;
  const each = perPerson(allIn, h.travellers);
  const segs = kindBreakdown(h.costs);
  const budget = budgetState(planned, h.budget);

  return (
    <div className="card p-6 relative overflow-hidden">
      {/* header */}
      <div className="flex items-start justify-between gap-4 mb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-semibold text-lg truncate">
              {h.name}
            </h3>
            <Badge className={TRIP_STATUS_CLASS[h.status]}>
              {codeLabelLower(h.status)}
            </Badge>
            {h.datesTentative && (
              <Badge className="text-coral border-coral/25 bg-coral/10">
                {tr("dates TBC")}
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-3 flex-wrap text-sm text-ink-soft mt-1">
            {(h.origin || h.destination) && (
              <span className="inline-flex items-center gap-1.5">
                {h.origin || "—"}
                <ArrowRight size={13} className="text-ink-muted" />
                {h.destination || "—"}
              </span>
            )}
            {(h.startDate || h.endDate) && (
              <span className="inline-flex items-center gap-1.5 text-ink-muted">
                <CalendarDays size={13} />
                {formatDate(h.startDate)}
                {h.endDate ? ` → ${formatDate(h.endDate)}` : ""}
                {nights ? trn(" · {nights} night", " · {nights} nights", nights, { nights }) : ""}
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 text-ink-muted">
              <Users size={13} />
              {trn("{n} traveller", "{n} travellers", h.travellers, { n: h.travellers })}
            </span>
            {h.bookingUrl && /^https?:\/\//i.test(h.bookingUrl) && (
              <a
                href={h.bookingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sea hover:underline"
                title={h.bookingUrl}
              >
                <Link2 size={13} />
                {tr("Booking")}
                <ExternalLink size={11} />
              </a>
            )}
          </div>
          {h.note && (
            <p className="text-xs text-ink-muted mt-2 max-w-2xl">{h.note}</p>
          )}
        </div>
        <div className="flex items-start gap-1 shrink-0">
          <div className="text-right mr-2">
            <p className="text-xl font-semibold tabular-nums leading-none" title={tr("All costs: every linked charge + planned lines not paid yet")}>
              {formatMoney(allIn)}
            </p>
            <p className="text-xs text-ink-muted mt-1">
              {h.travellers > 1
                ? tr("{amount} each", { amount: formatMoney(each) })
                : perNight
                  ? tr("{perNight}/night", { perNight: formatMoney(perNight) })
                  : tr("all costs")}
            </p>
          </div>
          <button
            onClick={() => onEdit(h)}
            className="p-1.5 rounded-md text-ink-muted hover:text-ink hover:bg-ink/[0.04]"
            aria-label={tr("Edit holiday")}
          >
            <Pencil size={15} />
          </button>
          <button
            onClick={() => onDelete(h)}
            className="p-1.5 rounded-md text-ink-muted hover:text-coral hover:bg-ink/[0.04]"
            aria-label={tr("Delete holiday")}
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>

      {/* budget bar */}
      {budget && h.budget != null && (
        <div className="mb-4">
          <div className="flex justify-between text-xs text-ink-muted mb-1">
            <span>{trx("Budget {budget}", { budget: formatMoney(h.budget) })}</span>
            <span className={budget.over ? "text-coral font-medium" : ""}>
              {budget.over ? tr("{amount} over", { amount: formatMoney(budget.delta) }) : tr("{amount} left", { amount: formatMoney(budget.delta) })}
            </span>
          </div>
          <div className="h-2 rounded-full overflow-hidden bg-ink/[0.06]">
            <div
              className={budget.over ? "bg-coral h-full" : "bg-mint h-full"}
              style={{ width: `${budget.pct}%` }}
            />
          </div>
        </div>
      )}

      {/* cost-by-type breakdown */}
      {segs.length > 0 && (
        <div className="flex h-2 rounded-full overflow-hidden bg-ink/[0.04] mb-4">
          {segs.map((s) => (
            <div
              key={s.kind}
              style={{
                width: `${s.pct}%`,
                background: KIND_COLOR[s.kind as CostKind].bar,
              }}
              title={`${KIND_META[s.kind as CostKind].label}: ${formatMoney(
                s.amt,
              )} (${Math.round(s.pct)}%)`}
            />
          ))}
        </div>
      )}

      {/* planned cost lines */}
      <p className="text-xs text-ink-muted mb-1">
        {tr("Planned")}
      </p>
      {h.costs.length > 0 ? (
        <div className="divide-y divide-line/70 border-y border-line/70">
          {h.costs.map((c) => {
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
                  <p className="truncate font-medium text-ink">{c.label}</p>
                  <p className="text-xs text-ink-muted">{formatDate(c.date)}</p>
                </div>
                <Badge className={cn("ml-11 sm:ml-0", COST_STATUS_CLASS[c.status])}>
                  {codeLabelLower(c.status === "REIMBURSED" ? "PAID" : c.status)}
                </Badge>
                <div className="text-right shrink-0 ml-auto sm:ml-0 sm:w-28">
                  <p className="font-medium tabular-nums">
                    {formatAmount(c.amount, c.currency)}
                  </p>
                  {c.currency !== mainCurrency() && (
                    <p className="text-xs text-ink-muted tabular-nums">
                      ≈ {formatMoney(toMain(c.amount, c.currency))}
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
                        aria-label={tr("Open booking")}
                        title={c.receiptUrl}
                      >
                        <Link2 size={14} />
                      </a>
                    ) : (
                      <span
                        className="p-1.5 rounded-md text-ink-muted"
                        aria-label={tr("Booking reference")}
                        title={c.receiptUrl}
                      >
                        <Link2 size={14} />
                      </span>
                    ))}
                  <button
                    onClick={() => onEditCost(c)}
                    className="p-1.5 rounded-md text-ink-muted hover:text-ink hover:bg-ink/[0.04]"
                    aria-label={tr("Edit cost")}
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    onClick={() => onDeleteCost(c)}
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
      ) : (
        <p className="text-sm text-ink-muted py-3 border-y border-line/70">
          {tr("No costs yet. Add the flights, the room, whatever's quoted.")}
        </p>
      )}

      {/* real charges - folded when long (long lists are folded) */}
      {h.charges.length > 0 ? (
        <details className="group/charges mt-4" open={h.charges.length <= 6}>
        <summary className="flex cursor-pointer list-none items-center gap-2 mb-1 text-xs text-ink-muted hover:text-ink [&::-webkit-details-marker]:hidden">
          <span className="transition-transform group-open/charges:rotate-90">›</span>
          {trnx("Actually charged · {charges} line · {charged}", "Actually charged · {charges} lines · {charged}", h.charges.length, { charges: h.charges.length, charged: formatMoney(charged) })}
        </summary>
        <div className="divide-y divide-line/70 border-y border-line/70">
          {h.charges.map((c) => (
            <div
              key={c.id}
              className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1.5 py-2.5 text-sm group"
            >
              <span className="shrink-0 w-8 h-8 rounded-lg flex items-center justify-center bg-mint/10 text-mint">
                <CreditCard size={16} />
              </span>
              <div className="min-w-0 flex-1 basis-[calc(100%-2.75rem)] sm:basis-0">
                <p className="truncate font-medium text-ink">{c.merchant}</p>
                <p className="text-xs text-ink-muted">
                  {formatDate(c.date)}
                  {c.accrualDate && c.accrualDate !== c.date
                    ? tr(" · counted in {accrualDate}", { accrualDate: formatDate(c.accrualDate) })
                    : ""}
                  {c.account ? ` · ${c.account}` : ""}
                </p>
              </div>
              {c.category && (
                <Badge className="ml-11 sm:ml-0 text-ink-muted border-line bg-ink/[0.03]">
                  {c.category}
                </Badge>
              )}
              <div className="text-right shrink-0 ml-auto sm:ml-0 sm:w-28">
                <p className="font-medium tabular-nums">
                  {formatAmount(c.amount, c.currency)}
                </p>
                {c.currency !== mainCurrency() && (
                  <p className="text-xs text-ink-muted tabular-nums">
                    ≈ {formatMoney(toMain(c.amount, c.currency))}
                  </p>
                )}
              </div>
              <button
                onClick={() => onUnlink(c)}
                className="p-1.5 rounded-md text-ink-muted hover:text-coral hover:bg-ink/[0.04] shrink-0"
                aria-label={tr("Unlink charge")}
                title={tr("Unlink — the transaction itself stays")}
              >
                <Unlink size={14} />
              </button>
            </div>
          ))}
        </div>
        </details>
      ) : (
        <p className="text-sm text-ink-muted py-3 border-y border-line/70">
          {tr("Nothing linked yet. Tag the card charges once they land.")}
        </p>
      )}

      {/* footer */}
      <div className="flex items-center justify-between gap-3 flex-wrap pt-3">
        <div className="flex items-center gap-4 text-xs text-ink-muted">
          <span>
            {trx("Planned {part}{plannedPaid}", { part: <span className="text-ink font-medium tabular-nums">
              {formatMoney(planned)}
            </span>, plannedPaid: plannedPaid > 0 && tr(" ({plannedPaid} marked paid)", { plannedPaid: formatMoney(plannedPaid) }) })}
          </span>
          <span>
            {trx("Charged {part}", { part: <span className="text-mint font-medium tabular-nums">
              {formatMoney(charged)}
            </span> })}
          </span>
          {h.travellers > 1 && (
            <span>
              {trx("Each {part}", { part: <span className="text-coral font-medium tabular-nums">
                {formatMoney(each)}
              </span> })}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => onLink(h)}
            className="btn-secondary flex items-center gap-2 text-sm py-1.5 px-3"
            title={tr("Tag a real transaction to this holiday")}
          >
            <Link2 size={15} />{tr(" Link a charge")}
          </button>
          <button
            onClick={() => onAddCost(h.id)}
            className="btn-secondary flex items-center gap-2 text-sm py-1.5 px-3"
          >
            <Plus size={15} />{tr(" Add cost")}
          </button>
        </div>
      </div>
    </div>
  );
}

function emptyHoliday() {
  return {
    name: "",
    origin: "",
    destination: "",
    startDate: "",
    endDate: "",
    datesTentative: false,
    // Holidays here are normally two people; the solo trips are work travel.
    travellers: "2",
    budget: "",
    bookingUrl: "",
    status: "PLANNED" as TripStatus,
    note: "",
  };
}

function emptyCost(tripId: string) {
  return {
    tripId,
    kind: "HOTEL" as CostKind,
    label: "",
    date: "",
    amount: "",
    currency: mainCurrency(),
    status: "PLANNED" as CostStatus,
    note: "",
    receiptUrl: "",
  };
}
