"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { MODULES } from "@/lib/modules";
import { cn } from "@/lib/utils";
import { tr, lazy } from "@/lib/i18n";

const MAIN = lazy([
  ["/dashboard", "Overview"], ["/transactions", "Transactions"], ["/budgets", "Budgets"], ["/recurring", "Recurring"],
  ["/accounts", "Accounts"], ["/goals", "Goals"], ["/reports", "Reports"],
] as const);
const MONEY = lazy([["/income", "Income"], ["/net-worth", "Net worth"], ["/balances", "Balances"]] as const);
const SETUP = lazy([["/categories", "Categories"], ["/rules", "Rules"], ["/settings", "Settings"]] as const);

/** Every page in a menu on the left; on a phone the same menu opens from one button. */
export function AppShell({ email, modules, children }: { email: string; modules: string[]; children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const groups: (readonly (readonly [string, string])[])[] = [MAIN, MONEY, MODULES.filter((m) => modules.includes(m.key)).map((m) => [m.href, m.label] as const), SETUP];

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }
  const row = "block w-full rounded-xl px-4 py-2 text-left text-[15px] leading-snug transition-colors hover:no-underline";

  return (
    <div className="mx-auto max-w-[1600px] px-4 pt-5 pb-16 sm:px-6 md:grid md:grid-cols-[188px_minmax(0,1fr)] md:gap-6 xl:grid-cols-[208px_minmax(0,1fr)] xl:gap-9">
      <header className="mb-6 md:sticky md:top-5 md:mb-0 md:max-h-[calc(100vh-40px)] md:self-start md:overflow-y-auto">
        <div className="flex items-center justify-between md:mb-4 md:px-4">
          <Link href="/dashboard" onClick={() => setOpen(false)} className="text-lg font-semibold text-ink hover:no-underline">
            Spending <span className="text-coral">tracker</span>
          </Link>
          <button type="button" aria-expanded={open} aria-controls="pages" onClick={() => setOpen((o) => !o)} className="rounded-full border border-ink px-4 py-2 text-[15px] md:hidden">
            {open ? tr("Close") : tr("Menu")}
          </button>
        </div>
        <nav id="pages" aria-label={tr("Pages")} className={cn("mt-3 rounded-[20px] bg-panel p-2 md:mt-0 md:block", !open && "hidden")}>
          {groups.filter((g) => g.length > 0).map((g, i) => (
            <div key={g[0][0]} className={cn(i > 0 && "mt-1.5 border-t border-line pt-1.5")}>
              {g.map(([href, label]) => {
                const on = path === href || path.startsWith(`${href}/`);
                return (
                  <Link key={href} href={href} onClick={() => setOpen(false)} aria-current={on ? "page" : undefined} className={cn(row, on ? "bg-coral/15 text-ink" : "text-ink hover:bg-ink/[0.06]")}>
                    {label}
                  </Link>
                );
              })}
            </div>
          ))}
          <div className="mt-1.5 border-t border-line pt-1.5">
            <button type="button" onClick={logout} title={email} className={cn(row, "hover:bg-ink/[0.06]")}>{tr("Sign out")}</button>
          </div>
        </nav>
      </header>
      <main className="@container min-w-0">{children}</main>
    </div>
  );
}
