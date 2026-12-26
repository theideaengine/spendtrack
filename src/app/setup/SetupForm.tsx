"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CurrencySelect } from "@/components/CurrencySelect";
import { LanguageSelect } from "@/components/LanguageSelect";
import { tr, language, type Language } from "@/lib/i18n";

export function SetupForm({ own }: { own: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<"choose" | "own">(own ? "own" : "choose");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mainCurrency, setMainCurrency] = useState("EUR");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function chooseLanguage(code: Language) {
    document.cookie = `language=${code}; path=/; max-age=31536000; samesite=lax`;
    window.location.reload();
  }

  async function send(body: object) {
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || tr("That did not work. Please try again."));
        setBusy(false);
        return;
      }
      router.push("/dashboard");
      router.refresh(); // the new session applies to everything
    } catch {
      setError(tr("Network error"));
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="card p-8 w-full max-w-md">
        <div className="text-center mb-8">
          <h1>Spending <span className="text-coral">tracker</span></h1>
          <p className="text-sm text-ink-soft mt-1">
            {mode === "choose" ? tr("See where your money goes. Everything stays on this computer.") : tr("Create your login for this computer.")}
          </p>
        </div>
        <div className="mb-6">
          <label htmlFor="language" className="block text-sm text-ink-soft mb-1">{tr("Language")}</label>
          <LanguageSelect id="language" value={language()} disabled={busy} onChange={chooseLanguage} />
        </div>
        {error && (
          <p role="alert" className="text-sm text-coral bg-coral/10 rounded-lg p-3 mb-4">
            {error}
          </p>
        )}
        {mode === "choose" ? (
          <div className="space-y-5">
            <div>
              <button type="button" className="btn-primary w-full" disabled={busy} onClick={() => send({ mode: "demo" })}>
                {busy ? tr("Preparing the demo…") : tr("Look around with demo data")}
              </button>
              <p className="text-xs text-ink-muted mt-2">{tr("A year of made-up spending. Edit anything.")}</p>
            </div>
            <div>
              <button type="button" className="btn-secondary w-full" disabled={busy} onClick={() => setMode("own")}>
                {tr("Start with my own numbers")}
              </button>
              <p className="text-xs text-ink-muted mt-2">{tr("You can also do this later. The demo is then deleted.")}</p>
            </div>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void send({ mode: "own", email, password, mainCurrency });
            }}
          >
            <div>
              <label htmlFor="email" className="block text-sm text-ink-soft mb-1">{tr("Email")}</label>
              <input id="email" type="email" autoComplete="username" className="input-field" value={email} onChange={(e) => setEmail(e.target.value)} required />
              <p className="text-xs text-ink-muted mt-1">{tr("Used to sign in only. No mail is sent.")}</p>
            </div>
            <div>
              <label htmlFor="password" className="block text-sm text-ink-soft mb-1">{tr("Password")}</label>
              <input id="password" type="password" autoComplete="new-password" minLength={12} className="input-field" value={password} onChange={(e) => setPassword(e.target.value)} required />
              <p className="text-xs text-ink-muted mt-1">{tr("At least 12 characters. Write it down: there is no reset by email.")}</p>
            </div>
            <div>
              <label htmlFor="main-currency" className="block text-sm text-ink-soft mb-1">{tr("Main currency")}</label>
              <CurrencySelect id="main-currency" value={mainCurrency} onChange={setMainCurrency} />
              <p className="text-xs text-ink-muted mt-1">{tr("Totals are shown in it. You can change it in Settings.")}</p>
            </div>
            <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? tr("Creating…") : tr("Create my login")}</button>
            <button type="button" className="btn-secondary w-full" disabled={busy} onClick={() => setMode("choose")}>{tr("Back")}</button>
          </form>
        )}
      </div>
    </div>
  );
}
