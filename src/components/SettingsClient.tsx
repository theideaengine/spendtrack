"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MODULES } from "@/lib/modules";
import { CurrencySelect } from "./CurrencySelect";
import { LanguageSelect } from "./LanguageSelect";
import { tr, language, type Language } from "@/lib/i18n";

export function SettingsClient({ modules, mainCurrency }: { modules: string[]; mainCurrency: string }) {
  const router = useRouter();
  const [on, setOn] = useState(modules);
  const [error, setError] = useState("");
  const [currency, setCurrency] = useState(mainCurrency);
  const [busy, setBusy] = useState(false);

  async function toggle(key: string) {
    const before = on;
    const next = on.includes(key) ? on.filter((k) => k !== key) : [...on, key];
    setOn(next);
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ modules: next }) });
      if (!res.ok) throw new Error();
      router.refresh();
    } catch {
      setOn(before);
      setError(tr("That was not saved. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  async function choose(change: { mainCurrency: string } | { language: Language }) {
    const before = currency;
    if ("mainCurrency" in change) setCurrency(change.mainCurrency);
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) });
      if (!res.ok) throw new Error();
      window.location.reload(); // a full load: every figure or text on every page changes
    } catch {
      setCurrency(before);
      setError(tr("That was not saved. Please try again."));
      setBusy(false);
    }
  }

  return (
    <div className="card p-6">
      {error && <p role="alert" className="text-sm text-coral mb-3">{error}</p>}
      <div className="pb-4 mb-4 border-b border-line">
        <label htmlFor="language" className="block font-semibold">{tr("Language")}</label>
        <span className="block text-sm text-ink-muted mb-2">{tr("Texts, dates and numbers. Names you gave to accounts and categories stay as they are.")}</span>
        <LanguageSelect id="language" value={language()} disabled={busy} onChange={(code) => choose({ language: code })} />
      </div>
      <div className="pb-4 mb-2 border-b border-line">
        <label htmlFor="main-currency" className="block font-semibold">{tr("Main currency")}</label>
        <span className="block text-sm text-ink-muted mb-2">
          {tr("Totals, charts and reports are shown in it. Transactions keep their own currency and are converted with European Central Bank rates.")}
        </span>
        <CurrencySelect id="main-currency" value={currency} disabled={busy} onChange={(code) => choose({ mainCurrency: code })} />
      </div>
      <ul className="divide-y divide-line">
        {MODULES.map((m) => (
          <li key={m.key}>
            <label className="flex items-center justify-between gap-6 py-3.5 cursor-pointer">
              <span>
                <span className="block font-semibold">{m.label}</span>
                <span className="block text-sm text-ink-muted">{m.text}</span>
              </span>
              <input type="checkbox" role="switch" className="switch" checked={on.includes(m.key)} disabled={busy} onChange={() => toggle(m.key)} />
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
