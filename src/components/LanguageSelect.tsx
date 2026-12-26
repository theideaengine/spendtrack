import { LANGUAGES, type Language } from "@/lib/i18n";

/** Every language under its own name. */
export function LanguageSelect({ id, value, disabled, onChange }: { id: string; value: Language; disabled?: boolean; onChange: (code: Language) => void }) {
  return (
    <select id={id} className="input-field" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as Language)}>
      {Object.entries(LANGUAGES).map(([code, l]) => (
        <option key={code} value={code} lang={code}>
          {l.name}
        </option>
      ))}
    </select>
  );
}
