"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Plus,
  Pencil,
  Trash2,
  Home,
  Handshake,
  Landmark,
  Percent,
  FileText,
  Paperclip,
  ArrowDownLeft,
  ArrowUpRight,
  CalendarDays,
  User,
  Building2,
  Wallet,
  Banknote,
  CircleDollarSign,
  Receipt,
  Scale,
  KeyRound,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { formatMoney, formatAmount, formatDate, cn } from "@/lib/utils";
import { toMain, pickerCurrencies, mainCurrency } from "@/lib/currency";
import { Modal } from "./Modal";
import { tr, trx, trn, trnx, lazy } from "@/lib/i18n";
import { codeLabel, codeLabelLower } from "@/lib/labels";

type SaleStatus = "LISTED" | "UNDER_OFFER" | "DEPOSIT_PAID" | "COMPLETED";
type CostKind =
  | "DEPOSIT"
  | "PROCEEDS"
  | "COMMISSION"
  | "TAX"
  | "VAT"
  | "DEED"
  | "ADMIN"
  | "UTILITY"
  | "LEGAL"
  | "MORTGAGE"
  | "OTHER";
type Direction = "IN" | "OUT";
type PaidBy = "SELF" | "MANAGER" | "BUYER" | "OTHER";
type CostStatus = "PENDING" | "PAID" | "RECEIVED" | "SETTLED";

export interface SaleCostFull {
  id: string;
  saleId: string;
  kind: CostKind;
  direction: Direction;
  paidBy: PaidBy;
  label: string;
  date: string | null;
  amount: number;
  currency: string;
  status: CostStatus;
  note: string | null;
  receiptUrl: string | null;
}

export interface SaleFull {
  id: string;
  name: string;
  property: string | null;
  buyer: string | null;
  entity: string | null;
  price: number | null;
  currency: string;
  startDate: string | null;
  completionDate: string | null;
  status: SaleStatus;
  note: string | null;
  costs: SaleCostFull[];
}

const SALE_STATUSES: SaleStatus[] = [
  "LISTED",
  "UNDER_OFFER",
  "DEPOSIT_PAID",
  "COMPLETED",
];
const COST_STATUSES: CostStatus[] = ["PENDING", "PAID", "RECEIVED", "SETTLED"];
const DIRECTIONS: Direction[] = ["OUT", "IN"];
const PAID_BYS: PaidBy[] = ["SELF", "MANAGER", "BUYER", "OTHER"];
const COST_KINDS: CostKind[] = [
  "DEPOSIT",
  "PROCEEDS",
  "COMMISSION",
  "TAX",
  "VAT",
  "DEED",
  "ADMIN",
  "UTILITY",
  "LEGAL",
  "MORTGAGE",
  "OTHER",
];

const KIND_META: Record<CostKind, { label: string; Icon: LucideIcon }> = lazy({
  DEPOSIT: { label: "Deposit", Icon: Banknote },
  PROCEEDS: { label: "Sale proceeds", Icon: CircleDollarSign },
  COMMISSION: { label: "Agent commission", Icon: Handshake },
  TAX: { label: "Property / income tax", Icon: Landmark },
  VAT: { label: "VAT", Icon: Percent },
  DEED: { label: "Deed / notary", Icon: FileText },
  ADMIN: { label: "Admin / certificate", Icon: Receipt },
  UTILITY: { label: "Utility / building bill", Icon: Zap },
  LEGAL: { label: "Legal", Icon: Scale },
  MORTGAGE: { label: "Mortgage", Icon: KeyRound },
  OTHER: { label: "Other", Icon: Receipt },
});

const PAIDBY_LABEL: Record<PaidBy, string> = lazy({
  SELF: "You / entity",
  MANAGER: "Manager (fronted)",
  BUYER: "Buyer",
  OTHER: "Other",
});


const SALE_STATUS_CLASS: Record<SaleStatus, string> = {
  LISTED: "text-ink-muted border-line bg-ink/[0.03]",
  UNDER_OFFER: "text-warn border-warn/30 bg-warn/15",
  DEPOSIT_PAID: "text-sea border-sea/25 bg-sea/10",
  COMPLETED: "text-mint border-mint/25 bg-mint/10",
};

const SALE_STATUS_LABEL: Record<SaleStatus, string> = lazy({
  LISTED: "Listed",
  UNDER_OFFER: "Under offer",
  DEPOSIT_PAID: "Deposit paid",
  COMPLETED: "Completed",
});

const COST_STATUS_CLASS: Record<CostStatus, string> = {
  PENDING: "text-warn border-warn/30 bg-warn/15",
  PAID: "text-coral border-coral/25 bg-coral/10",
  RECEIVED: "text-mint border-mint/25 bg-mint/10",
  SETTLED: "text-mint border-mint/25 bg-mint/10",
};

function eurOf(c: SaleCostFull): number {
  return toMain(c.amount, c.currency);
}
function sumEur(costs: SaleCostFull[], pred: (c: SaleCostFull) => boolean): number {
  return costs.reduce((s, c) => (pred(c) ? s + eurOf(c) : s), 0);
}
/** Positive = you owe the manager ; negative = the manager owes you (a credit). */
function managerBalance(costs: SaleCostFull[]): number {
  const open = (c: SaleCostFull) => c.paidBy === "MANAGER" && c.status !== "SETTLED";
  return (
    sumEur(costs, (c) => c.direction === "OUT" && open(c)) -
    sumEur(costs, (c) => c.direction === "IN" && open(c))
  );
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

export function SaleClient({ sales }: { sales: SaleFull[] }) {
  const router = useRouter();

  const [saleOpen, setSaleOpen] = useState(false);
  const [editingSale, setEditingSale] = useState<SaleFull | null>(null);
  const [saleForm, setSaleForm] = useState(emptySale());

  const [costOpen, setCostOpen] = useState(false);
  const [editingCost, setEditingCost] = useState<SaleCostFull | null>(null);
  const [costForm, setCostForm] = useState(emptyCost(""));

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // ---- sale handlers ----
  function openAddSale() {
    setEditingSale(null);
    setSaleForm(emptySale());
    setError("");
    setSaleOpen(true);
  }
  function openEditSale(s: SaleFull) {
    setEditingSale(s);
    setSaleForm({
      name: s.name,
      property: s.property ?? "",
      buyer: s.buyer ?? "",
      entity: s.entity ?? "",
      price: s.price != null ? String(s.price) : "",
      currency: s.currency,
      startDate: s.startDate ?? "",
      completionDate: s.completionDate ?? "",
      status: s.status,
      note: s.note ?? "",
    });
    setError("");
    setSaleOpen(true);
  }
  async function submitSale(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!saleForm.name.trim()) return setError(tr("Name is required"));
    let price: number | null = null;
    if (saleForm.price.trim()) {
      price = parseFloat(saleForm.price);
      if (!Number.isFinite(price) || price <= 0)
        return setError(tr("Sale price must be greater than 0"));
    }
    setBusy(true);
    try {
      const body = {
        name: saleForm.name.trim(),
        property: saleForm.property.trim() || null,
        buyer: saleForm.buyer.trim() || null,
        entity: saleForm.entity.trim() || null,
        price,
        currency: saleForm.currency,
        startDate: saleForm.startDate || null,
        completionDate: saleForm.completionDate || null,
        status: saleForm.status,
        note: saleForm.note.trim() || null,
      };
      const res = await fetch(
        editingSale ? `/api/sales/${editingSale.id}` : "/api/sales",
        {
          method: editingSale ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || tr("Save failed"));
        return;
      }
      setSaleOpen(false);
      router.refresh();
    } catch {
      setError(tr("Network error"));
    } finally {
      setBusy(false);
    }
  }
  async function removeSale(s: SaleFull) {
    if (
      !confirm(
        trn("Delete \"{name}\" and its {costs} line? This can't be undone.", "Delete \"{name}\" and its {costs} lines? This can't be undone.", s.costs.length, { name: s.name, costs: s.costs.length }),
      )
    )
      return;
    const res = await fetch(`/api/sales/${s.id}`, { method: "DELETE" });
    if (!res.ok) {
      setError(tr("Couldn't delete the sale - try again"));
      return;
    }
    router.refresh();
  }

  // ---- cost handlers ----
  function openAddCost(saleId: string) {
    setEditingCost(null);
    setCostForm(emptyCost(saleId));
    setError("");
    setCostOpen(true);
  }
  function openEditCost(c: SaleCostFull) {
    setEditingCost(c);
    setCostForm({
      saleId: c.saleId,
      kind: c.kind,
      direction: c.direction,
      paidBy: c.paidBy,
      label: c.label,
      date: c.date ?? "",
      amount: String(c.amount),
      currency: c.currency,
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
    if (!Number.isFinite(amount) || amount <= 0)
      return setError(tr("Amount must be greater than 0"));
    setBusy(true);
    try {
      const base = {
        kind: costForm.kind,
        direction: costForm.direction,
        paidBy: costForm.paidBy,
        label: costForm.label.trim(),
        date: costForm.date || null,
        amount,
        currency: costForm.currency,
        status: costForm.status,
        note: costForm.note.trim() || null,
        receiptUrl: costForm.receiptUrl.trim() || null,
      };
      const res = await fetch(
        editingCost ? `/api/sale-costs/${editingCost.id}` : "/api/sale-costs",
        {
          method: editingCost ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            editingCost ? base : { ...base, saleId: costForm.saleId },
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
  async function removeCost(c: SaleCostFull) {
    if (!confirm(tr("Delete \"{label}\"?", { label: c.label }))) return;
    const res = await fetch(`/api/sale-costs/${c.id}`, { method: "DELETE" });
    if (!res.ok) {
      setError(tr("Couldn't delete the line - try again"));
      return;
    }
    router.refresh();
  }

  // ---- totals across all sales ----
  const allCosts = sales.flatMap((s) => s.costs);
  // An IN line paid by the manager is a credit the manager holds (they were overpaid), not
  // sale proceeds — keep it out of the proceeds totals and net it off what's owed.
  const proceedsIn = sumEur(
    allCosts,
    (c) => c.direction === "IN" && c.paidBy !== "MANAGER",
  );
  const receivedIn = sumEur(
    allCosts,
    (c) => c.direction === "IN" && c.paidBy !== "MANAGER" && c.status === "RECEIVED",
  );
  const costsOut = sumEur(allCosts, (c) => c.direction === "OUT");
  // What you still owe whoever fronted costs (the manager) = OUT + paidBy MANAGER +
  // not yet settled, less any credit they hold (IN + MANAGER + not settled).
  const owedManager = managerBalance(allCosts);
  // Converted like the cost cards beside it — a BGN-priced deal added at face value.
  const headlinePrice = sales.reduce(
    (s, sale) => s + (sale.price != null ? toMain(sale.price, sale.currency) : 0),
    0,
  );

  return (
    <div>
      {/* Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="card p-5 relative overflow-hidden">
          <div className="flex items-center gap-2 mb-2">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center bg-mint/10 text-mint">
              <Home size={16} />
            </span>
            <p className="text-sm text-ink-soft">{tr("Sale price")}</p>
          </div>
          <p className="text-2xl font-semibold">
            {formatMoney(headlinePrice)}
          </p>
          <p className="text-xs text-ink-muted mt-1">
            {trnx("{sales} sale · headline", "{sales} sales · headline", sales.length, { sales: sales.length })}
          </p>
        </div>
        <div className="card p-5 relative overflow-hidden">
          <div className="flex items-center gap-2 mb-2">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center bg-sea/10 text-sea">
              <ArrowDownLeft size={16} />
            </span>
            <p className="text-sm text-ink-soft">{tr("Proceeds received")}</p>
          </div>
          <p className="text-2xl font-semibold text-sea">
            {formatMoney(receivedIn)}
          </p>
          <p className="text-xs text-ink-muted mt-1">
            {trx("of {proceedsIn} booked in", { proceedsIn: formatMoney(proceedsIn) })}
          </p>
        </div>
        <div className="card p-5 relative overflow-hidden">
          <div className="flex items-center gap-2 mb-2">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center bg-coral/10 text-coral">
              <ArrowUpRight size={16} />
            </span>
            <p className="text-sm text-ink-soft">{tr("Costs")}</p>
          </div>
          <p className="text-2xl font-semibold text-coral">
            {formatMoney(costsOut)}
          </p>
          <p className="text-xs text-ink-muted mt-1">{trx("total out · ≈{mainCurrency}", { mainCurrency: mainCurrency() })}</p>
        </div>
        <div className="card p-5 relative overflow-hidden">
          <div className="flex items-center gap-2 mb-2">
            <span className="w-8 h-8 rounded-lg flex items-center justify-center bg-coral/10 text-coral">
              <Wallet size={16} />
            </span>
            <p className="text-sm text-ink-soft">
              {owedManager < 0 ? tr("Manager owes you") : tr("Owed to manager")}
            </p>
          </div>
          <p
            className={cn(
              "text-2xl font-semibold",
              owedManager < 0 ? "text-mint" : "text-coral",
            )}
          >
            {formatMoney(Math.abs(owedManager))}
          </p>
          <p className="text-xs text-ink-muted mt-1">
            {tr("fronted costs less the credit they hold")}
          </p>
        </div>
      </div>

      <div className="flex justify-between items-center mb-4">
        <h2 className="text-sm text-ink-soft">{tr("Sales")}</h2>
        <button
          onClick={openAddSale}
          className="btn-primary flex items-center gap-2 text-sm"
        >
          <Plus size={16} />{tr(" Add sale")}
        </button>
      </div>

      {/* Sale cards */}
      <div className="space-y-5">
        {sales.map((s) => {
          const sIn = sumEur(
            s.costs,
            (c) => c.direction === "IN" && c.paidBy !== "MANAGER",
          );
          const sOut = sumEur(s.costs, (c) => c.direction === "OUT");
          const sOwed = managerBalance(s.costs);
          return (
            <div key={s.id} className="card p-6 relative overflow-hidden">
              {/* header */}
              <div className="flex items-start justify-between gap-4 mb-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-semibold text-lg truncate">
                      {s.name}
                    </h3>
                    <Badge className={SALE_STATUS_CLASS[s.status]}>
                      {SALE_STATUS_LABEL[s.status]}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-3 flex-wrap text-sm text-ink-soft mt-1">
                    {s.property && (
                      <span className="inline-flex items-center gap-1.5">
                        <Home size={13} className="text-ink-muted" />
                        {s.property}
                      </span>
                    )}
                    {s.buyer && (
                      <span className="inline-flex items-center gap-1.5 text-ink-muted">
                        <User size={13} />
                        {s.buyer}
                      </span>
                    )}
                    {s.entity && (
                      <span className="inline-flex items-center gap-1.5 text-ink-muted">
                        <Building2 size={13} />
                        {s.entity}
                      </span>
                    )}
                    {(s.startDate || s.completionDate) && (
                      <span className="inline-flex items-center gap-1.5 text-ink-muted">
                        <CalendarDays size={13} />
                        {formatDate(s.startDate)}
                        {s.completionDate
                          ? ` → ${formatDate(s.completionDate)}`
                          : ""}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-start gap-1 shrink-0">
                  <div className="text-right mr-2">
                    <p className="text-xl font-semibold leading-none">
                      {s.price != null
                        ? formatAmount(s.price, s.currency, true)
                        : "—"}
                    </p>
                    <p className="text-xs text-ink-muted mt-1">{tr("price")}</p>
                  </div>
                  <button
                    onClick={() => openEditSale(s)}
                    className="p-1.5 rounded-md text-ink-muted hover:text-ink hover:bg-ink/[0.04]"
                    aria-label={tr("Edit sale")}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    onClick={() => removeSale(s)}
                    className="p-1.5 rounded-md text-ink-muted hover:text-coral hover:bg-ink/[0.04]"
                    aria-label={tr("Delete sale")}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>

              {s.note && (
                <details className="group/note mb-3">
                <summary className="flex cursor-pointer list-none items-center gap-2 mb-2 text-xs font-medium text-ink-muted hover:text-ink [&::-webkit-details-marker]:hidden">
                  <span className="transition-transform group-open/note:rotate-90">›</span>
                  {tr("Notes")}
                </summary>
                <p className="text-sm text-ink-soft bg-warn/10 border border-warn/25 rounded-lg px-3 py-2 mb-4">
                  {s.note}
                </p>
                </details>
              )}

              {/* cost lines - folded once the sale is completed */}
              {s.costs.length > 0 ? (
                <details className="group/lines" open={s.status !== "COMPLETED"}>
                <summary className="flex cursor-pointer list-none items-center gap-2 py-2 text-xs font-medium text-ink-muted hover:text-ink [&::-webkit-details-marker]:hidden">
                  <span className="transition-transform group-open/lines:rotate-90">›</span>
                  {trx("{costs} lines", { costs: s.costs.length })}
                </summary>
                <div className="divide-y divide-line/70 border-y border-line/70">
                  {s.costs.map((c) => {
                    const { Icon, label } = KIND_META[c.kind];
                    const isIn = c.direction === "IN";
                    return (
                      <div
                        key={c.id}
                        className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1.5 py-2.5 text-sm group"
                      >
                        <span
                          className={cn(
                            "shrink-0 w-8 h-8 rounded-lg flex items-center justify-center",
                            isIn
                              ? "bg-sea/10 text-sea"
                              : "bg-coral/10 text-coral",
                          )}
                          title={label}
                        >
                          <Icon size={16} />
                        </span>
                        {/* On a phone the label takes the rest of line 1 and the badges / amount / actions
                            wrap to line 2 — in one nowrap row the fixed-width items left it 0 px wide. */}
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
                            c.paidBy === "MANAGER"
                              ? "text-coral border-coral/25 bg-coral/10"
                              : "text-ink-muted border-line bg-ink/[0.03]",
                          )}
                        >
                          {PAIDBY_LABEL[c.paidBy]}
                        </Badge>
                        <Badge className={COST_STATUS_CLASS[c.status]}>
                          {codeLabelLower(c.status)}
                        </Badge>
                        <div className="text-right shrink-0 ml-auto sm:ml-0 sm:w-28">
                          <p
                            className={cn(
                              "font-medium tabular-nums",
                              isIn ? "text-sea" : "text-coral",
                            )}
                          >
                            {isIn ? "+" : "−"}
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
                </details>
              ) : (
                <p className="text-sm text-ink-muted py-3 border-y border-line/70">
                  {tr("No lines yet. Add the deposit, costs and taxes.")}
                </p>
              )}

              {/* footer */}
              <div className="flex items-center justify-between gap-3 flex-wrap pt-3">
                <div className="flex items-center gap-4 text-xs text-ink-muted">
                  <span>
                    {trx("In {part}", { part: <span className="text-sea font-medium tabular-nums">
                      {formatMoney(sIn)}
                    </span> })}
                  </span>
                  <span>
                    {trx("Out {part}", { part: <span className="text-coral font-medium tabular-nums">
                      {formatMoney(sOut)}
                    </span> })}
                  </span>
                  {sOwed !== 0 && (
                    <span>
                      {sOwed < 0 ? tr("Manager owes you") : tr("Owed to manager")}{" "}
                      <span
                        className={cn(
                          "font-medium tabular-nums",
                          sOwed < 0 ? "text-mint" : "text-coral",
                        )}
                      >
                        {formatMoney(Math.abs(sOwed))}
                      </span>
                    </span>
                  )}
                </div>
                <button
                  onClick={() => openAddCost(s.id)}
                  className="btn-secondary flex items-center gap-2 text-sm py-1.5 px-3"
                >
                  <Plus size={15} />{tr(" Add line")}
                </button>
              </div>
            </div>
          );
        })}

        {sales.length === 0 && (
          <div className="card p-10 text-center text-ink-muted">
            {tr("No sales yet. Add the first one, for example your flat.")}
          </div>
        )}
      </div>

      {/* Sale modal */}
      {saleOpen && (
        <Modal
          title={editingSale ? tr("Edit sale") : tr("Add sale")}
          onClose={() => setSaleOpen(false)}
        >
          <form onSubmit={submitSale} className="space-y-4">
            {error && (
              <p className="text-sm text-coral bg-coral/10 rounded-lg p-3">
                {error}
              </p>
            )}
            <div>
              <label className="block text-sm text-ink-soft mb-1">{tr("Name")}</label>
              <input
                value={saleForm.name}
                onChange={(e) =>
                  setSaleForm({ ...saleForm, name: e.target.value })
                }
                className="input-field"
                placeholder={tr("e.g. Example Apartment — Apt 1")}
                required
              />
            </div>
            <div>
              <label className="block text-sm text-ink-soft mb-1">
                {tr("Property")}
              </label>
              <input
                value={saleForm.property}
                onChange={(e) =>
                  setSaleForm({ ...saleForm, property: e.target.value })
                }
                className="input-field"
                placeholder={tr("1 Example St., Apt 1, Sampletown")}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-ink-soft mb-1">{tr("Buyer")}</label>
                <input
                  value={saleForm.buyer}
                  onChange={(e) =>
                    setSaleForm({ ...saleForm, buyer: e.target.value })
                  }
                  className="input-field"
                  placeholder={tr("Buyer name")}
                />
              </div>
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("Selling entity")}
                </label>
                <input
                  value={saleForm.entity}
                  onChange={(e) =>
                    setSaleForm({ ...saleForm, entity: e.target.value })
                  }
                  className="input-field"
                  placeholder={tr("Name")}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("Sale price")}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={saleForm.price}
                  onChange={(e) =>
                    setSaleForm({ ...saleForm, price: e.target.value })
                  }
                  className="input-field"
                  placeholder="150000"
                />
              </div>
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("Currency")}
                </label>
                <select
                  value={saleForm.currency}
                  onChange={(e) =>
                    setSaleForm({ ...saleForm, currency: e.target.value })
                  }
                  className="input-field"
                >
                  {pickerCurrencies(saleForm.currency).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("Start / contract date")}
                </label>
                <input
                  type="date"
                  value={saleForm.startDate}
                  onChange={(e) =>
                    setSaleForm({ ...saleForm, startDate: e.target.value })
                  }
                  className="input-field"
                />
              </div>
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("Completion date")}
                </label>
                <input
                  type="date"
                  value={saleForm.completionDate}
                  onChange={(e) =>
                    setSaleForm({ ...saleForm, completionDate: e.target.value })
                  }
                  className="input-field"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm text-ink-soft mb-1">{tr("Status")}</label>
              <select
                value={saleForm.status}
                onChange={(e) =>
                  setSaleForm({
                    ...saleForm,
                    status: e.target.value as SaleStatus,
                  })
                }
                className="input-field"
              >
                {SALE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {SALE_STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm text-ink-soft mb-1">{tr("Note")}</label>
              <input
                value={saleForm.note}
                onChange={(e) =>
                  setSaleForm({ ...saleForm, note: e.target.value })
                }
                className="input-field"
                placeholder={tr("optional")}
              />
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSaleOpen(false)}
                className="btn-secondary flex-1"
              >
                {tr("Cancel")}
              </button>
              <button
                type="submit"
                className="btn-primary flex-1"
                disabled={busy}
              >
                {busy ? tr("Saving…") : editingSale ? tr("Save") : tr("Add")}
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
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("Direction")}
                </label>
                <select
                  value={costForm.direction}
                  onChange={(e) =>
                    setCostForm({
                      ...costForm,
                      direction: e.target.value as Direction,
                    })
                  }
                  className="input-field"
                >
                  {DIRECTIONS.map((d) => (
                    <option key={d} value={d}>
                      {d === "IN" ? tr("In — money to you") : tr("Out — a cost")}
                    </option>
                  ))}
                </select>
              </div>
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
            </div>
            <div>
              <label className="block text-sm text-ink-soft mb-1">{tr("Label")}</label>
              <input
                value={costForm.label}
                onChange={(e) =>
                  setCostForm({ ...costForm, label: e.target.value })
                }
                className="input-field"
                placeholder={tr("e.g. Property tax 2025–2026")}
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
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm text-ink-soft mb-1">
                  {tr("Paid by")}
                </label>
                <select
                  value={costForm.paidBy}
                  onChange={(e) =>
                    setCostForm({
                      ...costForm,
                      paidBy: e.target.value as PaidBy,
                    })
                  }
                  className="input-field"
                >
                  {PAID_BYS.map((p) => (
                    <option key={p} value={p}>
                      {PAIDBY_LABEL[p]}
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

function emptySale() {
  return {
    name: "",
    property: "",
    buyer: "",
    entity: "",
    price: "",
    currency: mainCurrency(),
    startDate: "",
    completionDate: "",
    status: "LISTED" as SaleStatus,
    note: "",
  };
}

function emptyCost(saleId: string) {
  return {
    saleId,
    kind: "OTHER" as CostKind,
    direction: "OUT" as Direction,
    paidBy: "SELF" as PaidBy,
    label: "",
    date: "",
    amount: "",
    currency: mainCurrency(),
    status: "PENDING" as CostStatus,
    note: "",
    receiptUrl: "",
  };
}
