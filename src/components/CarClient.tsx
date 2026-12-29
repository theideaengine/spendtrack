"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Plus,
  Pencil,
  Trash2,
  Car,
  Link2,
  Unlink,
  Fuel,
  ShieldCheck,
  Wrench,
  Landmark,
  SquareParking,
  Receipt,
  CalendarDays,
  Building2,
  Gauge,
  Wallet,
  AlertTriangle,
  Search,
  type LucideIcon,
} from "lucide-react";
import { formatMoney, formatAmount, formatDate, cn } from "@/lib/utils";
import { pickerCurrencies, mainCurrency } from "@/lib/currency";
import {
  summariseVehicle,
  countUntil,
  signedEur,
  daysUntil,
  type VehicleCharge,
} from "@/lib/vehicle";
import { Modal } from "./Modal";
import { tr, trx, trn, trnx } from "@/lib/i18n";

type VehicleStatus = "OWNED" | "SOLD";

export interface VehicleFull {
  id: string;
  name: string;
  make: string | null;
  model: string | null;
  year: number | null;
  registration: string | null;
  owner: string | null;
  seller: string | null;
  purchaseDate: string | null;
  purchasePrice: number | null;
  currency: string;
  insurer: string | null;
  policyRef: string | null;
  insuranceUntil: string | null;
  roadTaxUntil: string | null;
  mot: string | null;
  status: VehicleStatus;
  soldDate: string | null;
  soldPrice: number | null;
  note: string | null;
  charges: VehicleCharge[];
}

interface CandidateCharge {
  id: string;
  merchant: string;
  date: string;
  amount: number;
  currency: string;
  type: "EXPENSE" | "INCOME";
  linked: boolean;
  account: string | null;
  category: string | null;
}

const VEHICLE_STATUSES: VehicleStatus[] = ["OWNED", "SOLD"];

const STATUS_CLASS: Record<VehicleStatus, string> = {
  OWNED: "text-mint border-mint/25 bg-mint/10",
  SOLD: "text-ink-muted border-line bg-ink/[0.03]",
};

/**
 * Icon per category name. Cosmetic only — an unmapped category still shows and
 * still counts, it just gets the generic receipt.
 */
const CATEGORY_ICON: Record<string, LucideIcon> = {
  "Fuel / Petrol": Fuel,
  Insurance: ShieldCheck,
  Car: Wrench,
  Transport: SquareParking,
  Tax: Landmark,
  "Fixed asset (capitalised)": Wallet,
};

function iconFor(category: string | null): LucideIcon {
  return (category && CATEGORY_ICON[category]) || Receipt;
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

/** A renewal date with its countdown — the one car fact that costs money if missed. */
function Renewal({
  label,
  date,
  today,
}: {
  label: string;
  date: string | null;
  today: string;
}) {
  const days = daysUntil(date, today);
  if (date == null || days == null) return null;
  const lapsed = days < 0;
  const soon = days >= 0 && days <= 30;
  return (
    <Badge
      className={cn(
        lapsed
          ? "text-coral border-coral/30 bg-coral/10"
          : soon
            ? "text-warn border-warn/30 bg-warn/15"
            : "text-ink-muted border-line bg-ink/[0.03]",
      )}
    >
      {(lapsed || soon) && <AlertTriangle size={11} />}
      {label} {formatDate(date)}
      <span className="normal-case tracking-normal opacity-70">
        {lapsed ? tr("· {days}d ago", { days: Math.abs(days) }) : `· ${days}d`}
      </span>
    </Badge>
  );
}

function Fact({
  Icon,
  label,
  value,
}: {
  Icon: LucideIcon;
  label: string;
  value: React.ReactNode;
}) {
  if (value == null || value === "") return null;
  return (
    <div className="flex items-start gap-2">
      <Icon size={15} className="text-ink-muted mt-0.5 shrink-0" />
      <div className="min-w-0">
        <div className="text-xs text-ink-muted">{label}</div>
        <div className="text-sm text-ink-soft break-words">{value}</div>
      </div>
    </div>
  );
}

export function CarClient({
  vehicles,
  today,
}: {
  vehicles: VehicleFull[];
  today: string;
}) {
  const router = useRouter();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<VehicleFull | null>(null);
  const [form, setForm] = useState(emptyVehicle());

  // "Link a real charge" picker
  const [linkVehicle, setLinkVehicle] = useState<VehicleFull | null>(null);
  const [linkQuery, setLinkQuery] = useState("");
  const [linkResults, setLinkResults] = useState<CandidateCharge[]>([]);
  const [linkLoading, setLinkLoading] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // ---- vehicle CRUD ----
  function openAdd() {
    setEditing(null);
    setForm(emptyVehicle());
    setError("");
    setFormOpen(true);
  }
  function openEdit(v: VehicleFull) {
    setEditing(v);
    setForm({
      name: v.name,
      make: v.make ?? "",
      model: v.model ?? "",
      year: v.year != null ? String(v.year) : "",
      registration: v.registration ?? "",
      owner: v.owner ?? "",
      seller: v.seller ?? "",
      purchaseDate: v.purchaseDate ?? "",
      purchasePrice: v.purchasePrice != null ? String(v.purchasePrice) : "",
      currency: v.currency,
      insurer: v.insurer ?? "",
      policyRef: v.policyRef ?? "",
      insuranceUntil: v.insuranceUntil ?? "",
      roadTaxUntil: v.roadTaxUntil ?? "",
      mot: v.mot ?? "",
      status: v.status,
      soldDate: v.soldDate ?? "",
      soldPrice: v.soldPrice != null ? String(v.soldPrice) : "",
      note: v.note ?? "",
    });
    setError("");
    setFormOpen(true);
  }

  async function submitVehicle(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!form.name.trim()) return setError(tr("Name is required"));

    let price: number | null = null;
    if (form.purchasePrice.trim()) {
      price = parseFloat(form.purchasePrice);
      if (!Number.isFinite(price) || price <= 0)
        return setError(tr("Purchase price must be greater than 0"));
    }
    let sold: number | null = null;
    if (form.soldPrice.trim()) {
      sold = parseFloat(form.soldPrice);
      if (!Number.isFinite(sold) || sold <= 0)
        return setError(tr("Sale price must be greater than 0"));
    }
    let year: number | null = null;
    if (form.year.trim()) {
      year = parseInt(form.year, 10);
      if (!Number.isInteger(year) || year < 1900 || year > 2100)
        return setError(tr("Year must be between 1900 and 2100"));
    }
    if (form.purchaseDate && form.soldDate && form.soldDate < form.purchaseDate)
      return setError(tr("Sold date must not be before the purchase date"));

    setBusy(true);
    try {
      const body = {
        name: form.name.trim(),
        make: form.make.trim() || null,
        model: form.model.trim() || null,
        year,
        registration: form.registration.trim() || null,
        owner: form.owner.trim() || null,
        seller: form.seller.trim() || null,
        purchaseDate: form.purchaseDate || null,
        purchasePrice: price,
        currency: form.currency,
        insurer: form.insurer.trim() || null,
        policyRef: form.policyRef.trim() || null,
        insuranceUntil: form.insuranceUntil || null,
        roadTaxUntil: form.roadTaxUntil || null,
        mot: form.mot || null,
        status: form.status,
        soldDate: form.soldDate || null,
        soldPrice: sold,
        note: form.note.trim() || null,
      };
      const res = await fetch(
        editing ? `/api/vehicles/${editing.id}` : "/api/vehicles",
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
      setFormOpen(false);
      router.refresh();
    } catch {
      setError(tr("Network error"));
    } finally {
      setBusy(false);
    }
  }

  async function removeVehicle(v: VehicleFull) {
    if (
      !confirm(
        trn("Delete \"{name}\"? Its {charges} tagged charge stay in your transactions. They just lose the tag.", "Delete \"{name}\"? Its {charges} tagged charges stay in your transactions. They just lose the tag.", v.charges.length, { name: v.name, charges: v.charges.length }),
      )
    )
      return;
    const res = await fetch(`/api/vehicles/${v.id}`, { method: "DELETE" });
    if (!res.ok) {
      setError(tr("Couldn't delete the car - try again"));
      return;
    }
    router.refresh();
  }

  // ---- linking real charges ----
  const runSearch = useCallback(async (vehicleId: string, q: string) => {
    setLinkLoading(true);
    try {
      const params = new URLSearchParams({ vehicleId, q });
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
  }, []);

  // Load the most recent charges as soon as the picker opens, and re-search as
  // the query changes (debounced — one request per pause, not per keystroke).
  useEffect(() => {
    if (!linkVehicle) return;
    const id = setTimeout(() => void runSearch(linkVehicle.id, linkQuery), 250);
    return () => clearTimeout(id);
  }, [linkVehicle, linkQuery, runSearch]);

  function openLink(v: VehicleFull) {
    setLinkVehicle(v);
    setLinkQuery("");
    setLinkResults([]);
    setError("");
  }

  async function linkCharge(c: CandidateCharge) {
    if (!linkVehicle) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/transactions/${c.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vehicleId: linkVehicle.id }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || tr("Couldn't link that charge"));
        return;
      }
      setLinkVehicle(null);
      router.refresh();
    } catch {
      setError(tr("Network error"));
    } finally {
      setBusy(false);
    }
  }

  async function unlinkCharge(c: VehicleCharge) {
    if (!confirm(tr("Untag \"{merchant}\"? The transaction itself stays.", { merchant: c.merchant }))) return;
    const res = await fetch(`/api/transactions/${c.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ vehicleId: null }),
    });
    if (!res.ok) {
      setError(tr("Couldn't untag that charge - try again"));
      return;
    }
    router.refresh();
  }

  // ---- totals across every car ----
  const allCharges = vehicles.flatMap((v) => v.charges);
  const earliestPurchase = vehicles
    .map((v) => v.purchaseDate)
    .filter((d): d is string => d != null)
    .sort()[0] ?? null;
  const overall = summariseVehicle(allCharges, earliestPurchase, countUntil(vehicles, today));

  return (
    <div>
      {/* Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="card p-5 relative overflow-hidden">
          <div className="flex items-center gap-2 mb-2">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center bg-coral/10 text-coral">
              <Car size={16} />
            </span>
            <p className="text-sm text-ink-soft">{tr("All in")}</p>
          </div>
          <p className="text-2xl font-semibold">
            {formatMoney(overall.allIn)}
          </p>
          <p className="text-xs text-ink-muted mt-1">
            {trx("purchase + running · ≈{mainCurrency}", { mainCurrency: mainCurrency() })}
          </p>
        </div>

        <div className="card p-5 relative overflow-hidden">
          <div className="flex items-center gap-2 mb-2">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center bg-sea/10 text-sea">
              <Wallet size={16} />
            </span>
            <p className="text-sm text-ink-soft">{tr("Purchase")}</p>
          </div>
          <p className="text-2xl font-semibold text-sea">
            {formatMoney(overall.capital)}
          </p>
          <p className="text-xs text-ink-muted mt-1">
            {tr("capitalised · outside spending totals")}
          </p>
        </div>

        <div className="card p-5 relative overflow-hidden">
          <div className="flex items-center gap-2 mb-2">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center bg-coral/10 text-coral">
              <Fuel size={16} />
            </span>
            <p className="text-sm text-ink-soft">{tr("Running costs")}</p>
          </div>
          <p className="text-2xl font-semibold text-coral">
            {formatMoney(overall.running)}
          </p>
          <p className="text-xs text-ink-muted mt-1">
            {trnx("{runningCharges} charge · in your spending", "{runningCharges} charges · in your spending", overall.runningCharges.length, { runningCharges: overall.runningCharges.length })}
          </p>
        </div>

        <div className="card p-5 relative overflow-hidden">
          <div className="flex items-center gap-2 mb-2">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center bg-mint/10 text-mint">
              <Gauge size={16} />
            </span>
            <p className="text-sm text-ink-soft">{tr("Running · per month")}</p>
          </div>
          <p className="text-2xl font-semibold text-mint">
            {formatMoney(overall.runningPerMonth)}
          </p>
          <p className="text-xs text-ink-muted mt-1">
            {trnx("over {months} month of charges", "over {months} months of charges", overall.monthsCharged, { months: overall.monthsCharged })}
          </p>
        </div>
      </div>

      <div className="flex justify-between items-center mb-4">
        <h2 className="font-semibold">
          {trnx("{vehicles} car", "{vehicles} cars", vehicles.length, { vehicles: vehicles.length })}
        </h2>
        <button
          onClick={openAdd}
          className="btn-primary inline-flex items-center gap-2 text-sm"
        >
          <Plus size={16} />
          {tr("Add car")}
        </button>
      </div>

      {error && (
        <div className="mb-4 text-sm text-coral bg-coral/10 border border-coral/20 rounded-lg px-4 py-2">
          {error}
        </div>
      )}

      <div className="space-y-6">
        {vehicles.map((v) => {
          const s = summariseVehicle(v.charges, v.purchaseDate, countUntil([v], today));
          const biggest = s.categories[0]?.total ?? 0;
          return (
            <div key={v.id} className="card p-6 relative overflow-hidden">

              {/* Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <h3 className="text-lg font-semibold">{v.name}</h3>
                    <Badge className={STATUS_CLASS[v.status]}>
                      {v.status === "OWNED" ? tr("Owned") : tr("Sold")}
                    </Badge>
                    {v.registration && (
                      <Badge className="text-ink-soft border-line bg-ink/[0.03] tabular-nums">
                        {v.registration}
                      </Badge>
                    )}
                  </div>
                  <p className="text-sm text-ink-muted">
                    {[v.make, v.model, v.year].filter(Boolean).join(" · ") ||
                      "—"}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => openLink(v)}
                    className="inline-flex items-center gap-1.5 text-sm text-ink-soft hover:text-ink border border-line rounded-lg px-3 py-1.5 transition-colors"
                  >
                    <Link2 size={15} />
                    {tr("Tag a charge")}
                  </button>
                  <button
                    onClick={() => openEdit(v)}
                    className="p-2 text-ink-soft hover:text-ink transition-colors"
                    aria-label={tr("Edit car")}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    onClick={() => removeVehicle(v)}
                    className="p-2 text-ink-soft hover:text-coral transition-colors"
                    aria-label={tr("Delete car")}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>

              {/* Renewals */}
              {(v.insuranceUntil || v.roadTaxUntil || v.mot) && (
                <div className="flex flex-wrap gap-2 mb-4">
                  <Renewal label={tr("Insured to")} date={v.insuranceUntil} today={today} />
                  <Renewal label={tr("Road tax to")} date={v.roadTaxUntil} today={today} />
                  <Renewal label={tr("MOT to")} date={v.mot} today={today} />
                </div>
              )}

              {/* Facts */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5 pb-5 border-b border-line">
                <Fact
                  Icon={CalendarDays}
                  label={tr("Bought")}
                  value={
                    v.purchaseDate ? (
                      <>
                        {formatDate(v.purchaseDate)}
                        {v.purchasePrice != null && (
                          <span className="text-ink-muted">
                            {" "}
                            · {formatAmount(v.purchasePrice, v.currency, true)}
                          </span>
                        )}
                      </>
                    ) : v.purchasePrice != null ? (
                      formatAmount(v.purchasePrice, v.currency, true)
                    ) : null
                  }
                />
                <Fact Icon={Building2} label={tr("Owner")} value={v.owner} />
                <Fact Icon={Car} label={tr("Bought from")} value={v.seller} />
                <Fact
                  Icon={ShieldCheck}
                  label={tr("Insurance")}
                  value={
                    v.insurer ? (
                      <>
                        {v.insurer}
                        {v.policyRef && (
                          <span className="text-ink-muted tabular-nums text-xs">
                            {" "}
                            {v.policyRef}
                          </span>
                        )}
                      </>
                    ) : null
                  }
                />
                {v.status === "SOLD" && (
                  <Fact
                    Icon={Wallet}
                    label={tr("Sold")}
                    value={
                      v.soldDate || v.soldPrice != null ? (
                        <>
                          {v.soldDate ? formatDate(v.soldDate) : "—"}
                          {v.soldPrice != null && (
                            <span className="text-ink-muted">
                              {" "}
                              · {formatAmount(v.soldPrice, v.currency, true)}
                            </span>
                          )}
                        </>
                      ) : null
                    }
                  />
                )}
              </div>

              {v.note && (
                <p className="text-sm text-ink-soft bg-ink/[0.03] rounded-lg px-4 py-3 mb-5">
                  {v.note}
                </p>
              )}

              {/* Running costs by category */}
              {s.categories.length > 0 && (
                <div className="mb-5">
                  <h4 className="text-sm font-semibold mb-3">
                    {tr("Running costs by category")}
                  </h4>
                  <div className="space-y-2.5">
                    {s.categories.map((c) => {
                      const Icon = iconFor(c.category);
                      const width =
                        biggest > 0 ? Math.max(0, (c.total / biggest) * 100) : 0;
                      return (
                        <div key={c.category}>
                          <div className="flex items-baseline justify-between mb-1 text-sm">
                            <span className="text-ink-soft truncate inline-flex items-center gap-1.5">
                              <Icon size={14} className="text-ink-muted" />
                              {c.category}
                              <span className="text-ink-muted text-xs">
                                · {c.count}
                              </span>
                            </span>
                            <span className="tabular-nums text-ink-soft">
                              {formatMoney(c.total)}
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-ink/[0.04] overflow-hidden">
                            <div
                              className="h-full rounded-full transition-[width]"
                              style={{ width: `${width}%`, background: "#ffa88c" }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Every outgoing - folded  */}
              <details className="group/out">
              <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold mb-3 hover:text-coral [&::-webkit-details-marker]:hidden">
                <span className="transition-transform group-open/out:rotate-90">›</span>
                {trx("Every charge{part}", { part: <span className="text-ink-muted font-normal">
                  {trnx(" · {charges} charge", " · {charges} charges", v.charges.length, { charges: v.charges.length })}
                </span> })}
              </summary>

              {v.charges.length === 0 ? (
                <p className="text-sm text-ink-muted bg-ink/[0.03] rounded-lg px-4 py-6 text-center">
                  {tr("Nothing tagged yet. “Tag a charge” finds the real statement rows. The purchase, the insurance, every tank of fuel.")}
                </p>
              ) : (
                <div className="overflow-x-auto -mx-2">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs text-ink-muted">
                        <th className="font-medium px-2 py-2">{tr("Date")}</th>
                        <th className="font-medium px-2 py-2">{tr("Merchant")}</th>
                        <th className="font-medium px-2 py-2">{tr("Category")}</th>
                        <th className="font-medium px-2 py-2">{tr("Account")}</th>
                        <th className="font-medium px-2 py-2 text-right">
                          {tr("Amount")}
                        </th>
                        <th className="px-2 py-2" />
                      </tr>
                    </thead>
                    <tbody>
                      {v.charges.map((c) => {
                        const Icon = iconFor(c.category);
                        const eur = signedEur(c);
                        const refund = c.type === "INCOME";
                        return (
                          <tr
                            key={c.id}
                            className="border-t border-line hover:bg-ink/[0.02]"
                          >
                            <td className="px-2 py-2 text-ink-muted whitespace-nowrap tabular-nums">
                              {formatDate(c.date)}
                            </td>
                            <td className="px-2 py-2 text-ink-soft">
                              <span className="inline-flex items-center gap-1.5">
                                <Icon size={14} className="text-ink-muted shrink-0" />
                                <span className="truncate max-w-[22ch] sm:max-w-none">
                                  {c.merchant}
                                </span>
                                {c.capitalised && (
                                  <Badge className="text-sea border-sea/25 bg-sea/10">
                                    {tr("capitalised")}
                                  </Badge>
                                )}
                                {refund && (
                                  <Badge className="text-mint border-mint/25 bg-mint/10">
                                    {tr("refund")}
                                  </Badge>
                                )}
                              </span>
                            </td>
                            <td className="px-2 py-2 text-ink-muted">
                              {c.category ?? "—"}
                            </td>
                            <td className="px-2 py-2 text-ink-muted">
                              {c.account ?? "—"}
                            </td>
                            <td
                              className={cn(
                                "px-2 py-2 text-right tabular-nums whitespace-nowrap",
                                refund ? "text-mint" : "text-ink",
                              )}
                            >
                              {refund ? "+" : "−"}
                              {formatAmount(c.amount, c.currency)}
                              {c.currency !== mainCurrency() && (
                                <span className="text-ink-muted text-xs">
                                  {" "}
                                  ≈{formatMoney(Math.abs(eur))}
                                </span>
                              )}
                            </td>
                            <td className="px-2 py-2 text-right">
                              <button
                                onClick={() => unlinkCharge(c)}
                                className="p-1 text-ink-muted hover:text-coral transition-colors"
                                aria-label={tr("Untag charge")}
                                title={tr("Untag — the transaction stays")}
                              >
                                <Unlink size={14} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-line font-semibold">
                        <td colSpan={4} className="px-2 py-2 text-ink-soft">
                          {trx("Running costs{part}", { part: <span className="text-ink-muted font-normal text-xs">
                            {trnx(" · {months} month · {runningPerMonth}/mo", " · {months} months · {runningPerMonth}/mo", s.monthsCharged, { months: s.monthsCharged, runningPerMonth: formatMoney(s.runningPerMonth) })}
                          </span> })}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums text-coral">
                          {formatMoney(s.running)}
                        </td>
                        <td />
                      </tr>
                      {s.capital !== 0 && (
                        <>
                          <tr className="text-ink-soft">
                            <td colSpan={4} className="px-2 py-1 text-sm">
                              {trx("Capitalised{part}", { part: <span className="text-ink-muted text-xs">
                                {tr(" · kept out of spending totals")}
                              </span> })}
                            </td>
                            <td className="px-2 py-1 text-right tabular-nums text-sea">
                              {formatMoney(s.capital)}
                            </td>
                            <td />
                          </tr>
                          <tr className="border-t border-line font-semibold">
                            <td colSpan={4} className="px-2 py-2 text-ink-soft">
                              {tr("All in")}
                            </td>
                            <td className="px-2 py-2 text-right tabular-nums">
                              {formatMoney(s.allIn)}
                            </td>
                            <td />
                          </tr>
                        </>
                      )}
                    </tfoot>
                  </table>
                </div>
              )}
              </details>
            </div>
          );
        })}

        {vehicles.length === 0 && (
          <div className="card p-10 text-center text-ink-muted">
            <Car size={28} className="mx-auto mb-3 opacity-40" />
            <p className="text-sm">
              {tr("No car yet. Add one, then tag the charges that paid for it.")}
            </p>
          </div>
        )}
      </div>

      {/* Add / edit car */}
      {formOpen && (
        <Modal
          title={editing ? tr("Edit car") : tr("Add car")}
          onClose={() => setFormOpen(false)}
          wide
        >
          <form onSubmit={submitVehicle} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label={tr("Name")}>
                <input
                  className="input-field"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder={tr("Example Car")}
                  autoFocus
                />
              </Field>
              <Field label={tr("Registration")}>
                <input
                  className="input-field"
                  value={form.registration}
                  onChange={(e) =>
                    setForm({ ...form, registration: e.target.value })
                  }
                  placeholder="ABC123"
                />
              </Field>
              <Field label={tr("Make")}>
                <input
                  className="input-field"
                  value={form.make}
                  onChange={(e) => setForm({ ...form, make: e.target.value })}
                  placeholder={tr("Example")}
                />
              </Field>
              <Field label={tr("Model")}>
                <input
                  className="input-field"
                  value={form.model}
                  onChange={(e) => setForm({ ...form, model: e.target.value })}
                  placeholder={tr("Model")}
                />
              </Field>
              <Field label={tr("Year")}>
                <input
                  className="input-field"
                  inputMode="numeric"
                  value={form.year}
                  onChange={(e) => setForm({ ...form, year: e.target.value })}
                  placeholder="2022"
                />
              </Field>
              <Field label={tr("Owner")}>
                <input
                  className="input-field"
                  value={form.owner}
                  onChange={(e) => setForm({ ...form, owner: e.target.value })}
                  placeholder={tr("Name")}
                />
              </Field>
              <Field label={tr("Bought from")}>
                <input
                  className="input-field"
                  value={form.seller}
                  onChange={(e) => setForm({ ...form, seller: e.target.value })}
                />
              </Field>
              <Field label={tr("Purchase date")}>
                <input
                  type="date"
                  className="input-field"
                  value={form.purchaseDate}
                  onChange={(e) =>
                    setForm({ ...form, purchaseDate: e.target.value })
                  }
                />
              </Field>
              <Field label={tr("Purchase price")}>
                <input
                  className="input-field"
                  inputMode="decimal"
                  value={form.purchasePrice}
                  onChange={(e) =>
                    setForm({ ...form, purchasePrice: e.target.value })
                  }
                  placeholder="20000"
                />
              </Field>
              <Field label={tr("Currency")}>
                <select
                  className="input-field"
                  value={form.currency}
                  onChange={(e) =>
                    setForm({ ...form, currency: e.target.value })
                  }
                >
                  {pickerCurrencies(form.currency).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={tr("Insurer")}>
                <input
                  className="input-field"
                  value={form.insurer}
                  onChange={(e) => setForm({ ...form, insurer: e.target.value })}
                  placeholder={tr("Example Insurer S.A.")}
                />
              </Field>
              <Field label={tr("Policy ref")}>
                <input
                  className="input-field"
                  value={form.policyRef}
                  onChange={(e) =>
                    setForm({ ...form, policyRef: e.target.value })
                  }
                />
              </Field>
              <Field label={tr("Insured until")}>
                <input
                  type="date"
                  className="input-field"
                  value={form.insuranceUntil}
                  onChange={(e) =>
                    setForm({ ...form, insuranceUntil: e.target.value })
                  }
                />
              </Field>
              <Field label={tr("Road tax until")}>
                <input
                  type="date"
                  className="input-field"
                  value={form.roadTaxUntil}
                  onChange={(e) =>
                    setForm({ ...form, roadTaxUntil: e.target.value })
                  }
                />
              </Field>
              <Field label={tr("MOT until")}>
                <input
                  type="date"
                  className="input-field"
                  value={form.mot}
                  onChange={(e) => setForm({ ...form, mot: e.target.value })}
                />
              </Field>
              <Field label={tr("Status")}>
                <select
                  className="input-field"
                  value={form.status}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      status: e.target.value as VehicleStatus,
                    })
                  }
                >
                  {VEHICLE_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s === "OWNED" ? tr("Owned") : tr("Sold")}
                    </option>
                  ))}
                </select>
              </Field>
              {form.status === "SOLD" && (
                <>
                  <Field label={tr("Sold date")}>
                    <input
                      type="date"
                      className="input-field"
                      value={form.soldDate}
                      onChange={(e) =>
                        setForm({ ...form, soldDate: e.target.value })
                      }
                    />
                  </Field>
                  <Field label={tr("Sold price")}>
                    <input
                      className="input-field"
                      inputMode="decimal"
                      value={form.soldPrice}
                      onChange={(e) =>
                        setForm({ ...form, soldPrice: e.target.value })
                      }
                    />
                  </Field>
                </>
              )}
            </div>
            <Field label={tr("Note")}>
              <textarea
                className="input-field min-h-[72px]"
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
              />
            </Field>

            {error && <p className="text-sm text-coral">{error}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="text-sm text-ink-soft hover:text-ink px-4 py-2"
              >
                {tr("Cancel")}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="btn-primary text-sm disabled:opacity-50"
              >
                {busy ? tr("Saving…") : editing ? tr("Save") : tr("Add car")}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Tag-a-charge picker */}
      {linkVehicle && (
        <Modal
          title={tr("Tag a charge to {name}", { name: linkVehicle.name })}
          onClose={() => setLinkVehicle(null)}
          wide
        >
          <p className="text-sm text-ink-soft mb-4">
            {trx("Find the real statement row. Tagging only labels it. It stays in your spending exactly once, counted exactly as it is now. Search by merchant, or type a bare amount like {part}.", { part: <code>420.50</code> })}
          </p>
          <div className="relative mb-4">
            <Search
              size={16}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted"
            />
            <input
              className="input-field pl-9"
              value={linkQuery}
              onChange={(e) => setLinkQuery(e.target.value)}
              placeholder={tr("shell, insurer, 800…")}
              autoFocus
            />
          </div>

          {error && <p className="text-sm text-coral mb-3">{error}</p>}

          <div className="max-h-[50vh] overflow-y-auto -mx-2">
            {linkLoading && (
              <p className="text-sm text-ink-muted px-2 py-4">{tr("Searching…")}</p>
            )}
            {!linkLoading && linkResults.length === 0 && (
              <p className="text-sm text-ink-muted px-2 py-4">
                {tr("Nothing matches. Only charges that are untagged, or already on this car, are offered.")}
              </p>
            )}
            {!linkLoading &&
              linkResults.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  disabled={busy || c.linked}
                  onClick={() => linkCharge(c)}
                  className={cn(
                    "w-full text-left px-2 py-2 border-t border-line flex items-baseline justify-between gap-3 transition-colors",
                    c.linked
                      ? "opacity-50 cursor-default"
                      : "hover:bg-ink/[0.03]",
                  )}
                >
                  <span className="min-w-0">
                    <span className="text-sm text-ink-soft block truncate">
                      {c.merchant}
                    </span>
                    <span className="text-xs text-ink-muted">
                      {formatDate(c.date)}
                      {c.account && ` · ${c.account}`}
                      {c.category && ` · ${c.category}`}
                      {c.linked && tr(" · already on this car")}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "text-sm tabular-nums whitespace-nowrap",
                      c.type === "INCOME" ? "text-mint" : "text-ink",
                    )}
                  >
                    {c.type === "INCOME" ? "+" : "−"}
                    {formatAmount(c.amount, c.currency)}
                  </span>
                </button>
              ))}
          </div>
        </Modal>
      )}
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-sm text-ink-soft block mb-1">{label}</span>
      {children}
    </label>
  );
}

function emptyVehicle() {
  return {
    name: "",
    make: "",
    model: "",
    year: "",
    registration: "",
    owner: "",
    seller: "",
    purchaseDate: "",
    purchasePrice: "",
    currency: mainCurrency(),
    insurer: "",
    policyRef: "",
    insuranceUntil: "",
    roadTaxUntil: "",
    mot: "",
    status: "OWNED" as VehicleStatus,
    soldDate: "",
    soldPrice: "",
    note: "",
  };
}
