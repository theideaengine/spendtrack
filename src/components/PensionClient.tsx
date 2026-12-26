"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Plus,
  Pencil,
  Trash2,
  CalendarClock,
  FileText,
  TrendingUp,
  AlertTriangle,
} from "lucide-react";
import { formatMoney, formatAmount, formatDate, cn } from "@/lib/utils";
import { toMain, pickerCurrencies, mainCurrency } from "@/lib/currency";
import {
  project,
  annualSavingNeeded,
  incomeAtAge,
  stepAges,
  monthlyToday,
  yearAtAge,
  type Entitlement,
} from "@/lib/pension";
import { Modal } from "./Modal";
import { tr, trx } from "@/lib/i18n";
import { codeLabelLower } from "@/lib/labels";

type Status = "DOCUMENTED" | "ESTIMATED" | "PROJECTED";

export interface PensionRow extends Entitlement {
  reference: string | null;
  periodFrom: string | null;
  periodTo: string | null;
  yearsCounted: number | null;
  valuedAt: string | null;
  startDate: string | null;
  status: Status;
  sourceDoc: string | null;
  note: string | null;
}

const STATUS_STYLE: Record<Status, string> = {
  DOCUMENTED: "bg-emerald-500/15 text-emerald-400",
  ESTIMATED: "bg-amber-500/15 text-amber-400",
  PROJECTED: "bg-slate-500/15 text-ink-soft",
};

const RETIRE_AGES = [60, 62, 65, 67];
const INPUT =
  "w-full px-2.5 py-1.5 rounded-lg bg-surface-2 border border-line text-sm";

const EMPTY = {
  country: "",
  provider: "",
  reference: "",
  periodFrom: "",
  periodTo: "",
  yearsCounted: "",
  monthlyAmount: "",
  currency: "",
  valuedAt: "",
  upliftPct: "",
  pensionAge: "67",
  startDate: "",
  status: "DOCUMENTED" as Status,
  sourceDoc: "",
  note: "",
};

export function PensionClient({ rows }: { rows: PensionRow[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<PensionRow | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ ...EMPTY });
  const [saving, setSaving] = useState(false);

  // Adjustable: the burn rate is the input the answer is most sensitive to.
  const [burn, setBurn] = useState(() => Math.round(toMain(2000, "EUR")));
  const [birthYear, setBirthYear] = useState(1985);
  const [realReturn, setRealReturn] = useState(4);
  const [lifeTo, setLifeTo] = useState(90);
  const [startCapital, setStartCapital] = useState(0);

  const steps = useMemo(() => stepAges(rows), [rows]);
  const currentAge = new Date().getFullYear() - birthYear;

  const projection = useMemo(
    () => project(RETIRE_AGES, burn, realReturn / 100, lifeTo, rows, toMain),
    [rows, burn, realReturn, lifeTo],
  );

  const totalAtLastStep = useMemo(
    () => (steps.length ? incomeAtAge(steps[steps.length - 1], rows, toMain) : 0),
    [rows, steps],
  );

  function openAdd() {
    setForm({ ...EMPTY, currency: mainCurrency() });
    setAdding(true);
  }

  function openEdit(r: PensionRow) {
    setForm({
      country: r.country,
      provider: r.provider,
      reference: r.reference ?? "",
      periodFrom: r.periodFrom ?? "",
      periodTo: r.periodTo ?? "",
      yearsCounted: r.yearsCounted != null ? String(r.yearsCounted) : "",
      monthlyAmount: String(r.monthlyAmount),
      currency: r.currency,
      valuedAt: r.valuedAt ?? "",
      upliftPct: r.upliftPct != null ? String(r.upliftPct) : "",
      pensionAge: String(r.pensionAge),
      startDate: r.startDate ?? "",
      status: r.status,
      sourceDoc: r.sourceDoc ?? "",
      note: r.note ?? "",
    });
    setEditing(r);
  }

  async function save() {
    setSaving(true);
    const payload = {
      ...form,
      yearsCounted: form.yearsCounted === "" ? null : Number(form.yearsCounted),
      monthlyAmount: Number(form.monthlyAmount),
      upliftPct: form.upliftPct === "" ? null : Number(form.upliftPct),
      pensionAge: Number(form.pensionAge),
    };
    const res = await fetch(
      editing ? `/api/pensions/${editing.id}` : "/api/pensions",
      {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
    );
    setSaving(false);
    if (res.ok) {
      setEditing(null);
      setAdding(false);
      router.refresh();
    }
  }

  async function remove(r: PensionRow) {
    if (!confirm(tr("Delete the {country} entitlement ({provider})?", { country: r.country, provider: r.provider }))) return;
    const res = await fetch(`/api/pensions/${r.id}`, { method: "DELETE" });
    if (res.ok) router.refresh();
  }

  return (
    <div className="space-y-8">
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-semibold">{tr("What switches on, and when")}</h2>
          <button
            onClick={openAdd}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-coral text-coral-ink text-sm font-medium"
          >
            <Plus size={15} />{tr(" Add entitlement")}
          </button>
        </div>

        {steps.length === 0 ? (
          <p className="text-ink-soft text-sm">
            {tr("No entitlements recorded yet. Add one per country you have paid into.")}
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((age) => {
              const income = incomeAtAge(age, rows, toMain);
              const newHere = rows.filter((r) => r.pensionAge === age);
              return (
                <div
                  key={age}
                  className="rounded-xl border border-line p-4 bg-surface"
                >
                  <div className="flex items-center gap-2 text-ink-soft text-xs mb-1">
                    <CalendarClock size={13} />{trx(" age {age} · {yearAtAge}", { age, yearAtAge: yearAtAge(birthYear, age) })}
                  </div>
                  <div className="text-xl font-semibold">
                    {formatMoney(income, true)}
                  </div>
                  <div className="text-ink-soft text-xs">
                    {tr("per month, combined")}
                  </div>
                  <div className="mt-2 text-xs text-ink-soft">
                    {trx("starts here: {newHere}", { newHere: newHere.map((r) => r.country).join(", ") })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-3">{tr("Entitlements")}</h2>
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-ink-soft">
              <tr>
                <th className="text-left px-3 py-2 font-medium">{tr("Country")}</th>
                <th className="text-left px-3 py-2 font-medium">{tr("Provider")}</th>
                <th className="text-left px-3 py-2 font-medium">{tr("Period")}</th>
                <th className="text-right px-3 py-2 font-medium">{tr("Yrs")}</th>
                <th className="text-right px-3 py-2 font-medium">{tr("As stated")}</th>
                <th className="text-right px-3 py-2 font-medium">
                  {trx("Today {mainCurrency}/mo", { mainCurrency: mainCurrency() })}
                </th>
                <th className="text-right px-3 py-2 font-medium">{tr("From age")}</th>
                <th className="text-left px-3 py-2 font-medium">{tr("Basis")}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className="px-3 py-2 whitespace-nowrap">{r.country}</td>
                  <td className="px-3 py-2">
                    <div>{r.provider}</div>
                    {r.reference && (
                      <div className="text-ink-soft text-xs">{r.reference}</div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-ink-soft whitespace-nowrap text-xs">
                    {r.periodFrom ? formatDate(r.periodFrom) : "-"}
                    {r.periodTo ? ` - ${formatDate(r.periodTo)}` : ""}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {r.yearsCounted ?? "-"}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    {formatAmount(r.monthlyAmount, r.currency)}
                    {r.valuedAt && (
                      <div className="text-ink-soft text-xs">
                        {formatDate(r.valuedAt)}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-medium whitespace-nowrap">
                    {formatMoney(monthlyToday(r, toMain), true)}
                    {r.upliftPct != null && (
                      <div className="text-ink-soft text-xs">
                        +{String(r.upliftPct)}%
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {r.pensionAge}
                    <div className="text-ink-soft text-xs">
                      {yearAtAge(birthYear, r.pensionAge)}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={cn(
                        "px-2 py-0.5 rounded text-xs font-medium",
                        STATUS_STYLE[r.status],
                      )}
                    >
                      {codeLabelLower(r.status)}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    <button
                      onClick={() => openEdit(r)}
                      className="p-1.5 text-ink-soft hover:text-ink"
                      aria-label={tr("Edit")}
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      onClick={() => remove(r)}
                      className="p-1.5 text-ink-soft hover:text-red-400"
                      aria-label={tr("Delete")}
                    >
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
              {rows.length > 0 && (
                <tr className="border-t border-line bg-surface-2 font-semibold">
                  <td className="px-3 py-2" colSpan={5}>
                    {tr("Combined, once all are in payment")}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {formatMoney(totalAtLastStep, true)}
                  </td>
                  <td className="px-3 py-2" colSpan={3} />
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {rows.some((r) => r.sourceDoc) && (
          <div className="mt-2 space-y-0.5">
            {rows
              .filter((r) => r.sourceDoc)
              .map((r) => (
                <div
                  key={r.id}
                  className="flex items-start gap-1.5 text-ink-soft text-xs"
                >
                  <FileText size={12} className="mt-0.5 shrink-0" />
                  <span>
                    {r.country}: <code>{r.sourceDoc}</code>
                    {r.note ? ` - ${r.note}` : ""}
                  </span>
                </div>
              ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-1">{tr("Capital needed to retire")}</h2>
        <p className="text-ink-soft text-sm mb-4">
          {trx("In today's money. The return is {part}, net of inflation, so nothing is indexed separately. Each row pays for what you spend from that age to {lifeTo}, less whatever pension is in payment that year.", { part: <em>{tr("real")}</em>, lifeTo })}
        </p>

        <div className="grid gap-3 grid-cols-2 sm:grid-cols-5 mb-4">
          <Field label={tr("Born in")}>
            <input type="number" value={birthYear} onChange={(e) => setBirthYear(Number(e.target.value) || 0)} className={INPUT} />
          </Field>
          <Field label={tr("You spend a month")} suffix={mainCurrency()}>
            <input
              type="number"
              value={burn}
              onChange={(e) => setBurn(Number(e.target.value) || 0)}
              className={INPUT}
            />
          </Field>
          <Field label={tr("Real return")} suffix="%">
            <input
              type="number"
              step="0.5"
              value={realReturn}
              onChange={(e) => setRealReturn(Number(e.target.value) || 0)}
              className={INPUT}
            />
          </Field>
          <Field label={tr("Plan to age")}>
            <input
              type="number"
              value={lifeTo}
              onChange={(e) => setLifeTo(Number(e.target.value) || 0)}
              className={INPUT}
            />
          </Field>
          <Field label={tr("Capital now")} suffix={mainCurrency()}>
            <input
              type="number"
              value={startCapital}
              onChange={(e) => setStartCapital(Number(e.target.value) || 0)}
              className={INPUT}
            />
          </Field>
        </div>

        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-ink-soft">
              <tr>
                <th className="text-left px-3 py-2 font-medium">{tr("Retire at")}</th>
                <th className="text-left px-3 py-2 font-medium">{tr("Year")}</th>
                <th className="text-right px-3 py-2 font-medium">
                  {tr("Years with no pension")}
                </th>
                <th className="text-right px-3 py-2 font-medium">
                  {tr("Capital needed")}
                </th>
                <th className="text-right px-3 py-2 font-medium">{tr("Shortfall")}</th>
                <th className="text-right px-3 py-2 font-medium">
                  {tr("Save per year")}
                </th>
              </tr>
            </thead>
            <tbody>
              {projection.map((p) => {
                const years = p.retireAge - currentAge;
                const save = annualSavingNeeded(
                  years,
                  startCapital,
                  p.capitalNeeded,
                  realReturn / 100,
                );
                const grown =
                  startCapital *
                  Math.pow(1 + realReturn / 100, Math.max(0, years));
                const gap = Math.max(0, p.capitalNeeded - grown);
                return (
                  <tr key={p.retireAge} className="border-t border-line">
                    <td className="px-3 py-2 font-medium">{p.retireAge}</td>
                    <td className="px-3 py-2 text-ink-soft">
                      {yearAtAge(birthYear, p.retireAge)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {p.yearsUnfunded > 0 ? (
                        <span className="text-amber-400 inline-flex items-center gap-1">
                          <AlertTriangle size={12} />
                          {p.yearsUnfunded}
                        </span>
                      ) : (
                        "-"
                      )}
                    </td>
                    <td className="px-3 py-2 text-right font-medium">
                      {formatMoney(p.capitalNeeded, true)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {gap > 0 ? (
                        formatMoney(gap, true)
                      ) : (
                        <span className="text-emerald-400">{tr("covered")}</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {save ? (
                        <span className="inline-flex items-center gap-1">
                          <TrendingUp size={12} className="text-ink-soft" />
                          {formatMoney(save, true)}
                        </span>
                      ) : (
                        <span className="text-emerald-400">-</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {(adding || editing) && (
        <Modal
          title={editing ? tr("Edit entitlement") : tr("Add entitlement")}
          onClose={() => {
            setAdding(false);
            setEditing(null);
          }}
          wide
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tr("Country (ISO-2)")}>
              <input
                value={form.country}
                onChange={(e) => setForm({ ...form, country: e.target.value })}
                placeholder="DE"
                className={INPUT}
              />
            </Field>
            <Field label={tr("Provider")}>
              <input
                value={form.provider}
                onChange={(e) => setForm({ ...form, provider: e.target.value })}
                className={INPUT}
              />
            </Field>
            <Field label={tr("Reference")}>
              <input
                value={form.reference}
                onChange={(e) => setForm({ ...form, reference: e.target.value })}
                className={INPUT}
              />
            </Field>
            <Field label={tr("Years counted")}>
              <input
                type="number"
                step="0.1"
                value={form.yearsCounted}
                onChange={(e) =>
                  setForm({ ...form, yearsCounted: e.target.value })
                }
                className={INPUT}
              />
            </Field>
            <Field label={tr("Period from")}>
              <input
                type="date"
                value={form.periodFrom}
                onChange={(e) =>
                  setForm({ ...form, periodFrom: e.target.value })
                }
                className={INPUT}
              />
            </Field>
            <Field label={tr("Period to")}>
              <input
                type="date"
                value={form.periodTo}
                onChange={(e) => setForm({ ...form, periodTo: e.target.value })}
                className={INPUT}
              />
            </Field>
            <Field label={tr("Monthly amount as stated")}>
              <input
                type="number"
                step="0.01"
                value={form.monthlyAmount}
                onChange={(e) =>
                  setForm({ ...form, monthlyAmount: e.target.value })
                }
                className={INPUT}
              />
            </Field>
            <Field label={tr("Currency")}>
              <select
                value={form.currency}
                onChange={(e) => setForm({ ...form, currency: e.target.value })}
                className={INPUT}
              >
                {pickerCurrencies(form.currency).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={tr("Statement date")}>
              <input
                type="date"
                value={form.valuedAt}
                onChange={(e) => setForm({ ...form, valuedAt: e.target.value })}
                className={INPUT}
              />
            </Field>
            <Field label={tr("Uplift to today")} suffix="%">
              <input
                type="number"
                step="0.1"
                value={form.upliftPct}
                onChange={(e) => setForm({ ...form, upliftPct: e.target.value })}
                className={INPUT}
              />
            </Field>
            <Field label={tr("Pension age")}>
              <input
                type="number"
                value={form.pensionAge}
                onChange={(e) =>
                  setForm({ ...form, pensionAge: e.target.value })
                }
                className={INPUT}
              />
            </Field>
            <Field label={tr("Basis")}>
              <select
                value={form.status}
                onChange={(e) =>
                  setForm({ ...form, status: e.target.value as Status })
                }
                className={INPUT}
              >
                <option value="DOCUMENTED">{tr("documented")}</option>
                <option value="ESTIMATED">{tr("estimated")}</option>
                <option value="PROJECTED">{tr("projected")}</option>
              </select>
            </Field>
            <div className="sm:col-span-2">
              <Field label={tr("Source document")}>
                <input
                  value={form.sourceDoc}
                  onChange={(e) =>
                    setForm({ ...form, sourceDoc: e.target.value })
                  }
                  className={INPUT}
                />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label={tr("Note")}>
                <textarea
                  value={form.note}
                  onChange={(e) => setForm({ ...form, note: e.target.value })}
                  rows={2}
                  className={INPUT}
                />
              </Field>
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-4">
            <button
              onClick={() => {
                setAdding(false);
                setEditing(null);
              }}
              className="px-3 py-1.5 rounded-lg border border-line text-sm"
            >
              {tr("Cancel")}
            </button>
            <button
              onClick={save}
              disabled={
                saving || !form.country || !form.provider || !form.monthlyAmount
              }
              className="px-3 py-1.5 rounded-lg bg-coral text-coral-ink text-sm font-medium disabled:opacity-50"
            >
              {saving ? tr("Saving...") : tr("Save")}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Field({
  label,
  suffix,
  children,
}: {
  label: string;
  suffix?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="block text-ink-soft text-xs mb-1">
        {label}
        {suffix ? ` (${suffix})` : ""}
      </span>
      {children}
    </label>
  );
}
