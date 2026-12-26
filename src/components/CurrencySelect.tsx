import { RATED_CURRENCIES } from "@/lib/currency";
import { locale } from "@/lib/i18n";

/** Every currency the app has a rate for. */
export function CurrencySelect({ id, value, disabled, onChange }: { id: string; value: string; disabled?: boolean; onChange: (code: string) => void }) {
  const names = new Intl.DisplayNames([locale()], { type: "currency" });
  return (
    <select id={id} className="input-field" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      {[...RATED_CURRENCIES].sort().map((code) => (
        <option key={code} value={code}>
          {code} · {names.of(code)}
        </option>
      ))}
    </select>
  );
}
