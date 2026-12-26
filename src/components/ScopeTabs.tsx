/**
 * Private · one tab per business · All. Shown only to people who keep accounts for a business: a name typed on
 * /accounts makes the tab appear.
 */
import Link from "next/link";
import { getCompanies, type Scope } from "@/lib/finance";
import { cn } from "@/lib/utils";
import { tr } from "@/lib/i18n";

export function parseScope(raw: string | undefined, fallback: Scope): Scope {
  if (raw === "all" || raw === "personal" || raw === "business") return raw;
  return raw?.startsWith("company:") && raw.length > 8 && raw.length <= 68 ? (raw as Scope) : fallback;
}

export function scopeLabel(scope: Scope): string {
  if (scope === "all") return tr("All");
  if (scope === "personal") return tr("Private");
  return scope === "business" ? tr("Business") : scope.slice("company:".length);
}

export async function ScopeTabs({ userId, scope, hrefFor }: { userId: string; scope: Scope; hrefFor: (s: string) => string }) {
  const companies = await getCompanies(userId);
  if (companies.length === 0) return null;
  const tabs: Scope[] = ["personal", ...companies.map((c) => `company:${c}` as Scope), "all"];
  return (
    <nav aria-label={tr("Accounts shown")} className="inline-flex max-w-full rounded-full bg-panel p-1 overflow-x-auto mb-5">
      {tabs.map((t) => (
        <Link
          key={t}
          href={hrefFor(encodeURIComponent(t))}
          aria-current={t === scope ? "page" : undefined}
          className={cn("shrink-0 rounded-full px-4 py-1.5 text-sm whitespace-nowrap hover:no-underline", t === scope ? "bg-coral/15 text-ink" : "text-ink-soft hover:bg-ink/[0.05]")}
        >
          {scopeLabel(t)}
        </Link>
      ))}
    </nav>
  );
}
