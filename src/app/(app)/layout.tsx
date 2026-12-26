import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { AppShell } from "@/components/AppShell";
import { MainCurrencyProvider } from "@/components/MainCurrencyProvider";
import { latestDailyRates, mainCurrency } from "@/lib/currency";
import { ensureFxRates, maybeRefreshEcb } from "@/lib/fx";
import { prisma } from "@/lib/prisma";
import { DEMO_ROLE } from "@/lib/setup";
import { tr, trx } from "@/lib/i18n";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  // Fire-and-forget: tops fx_rates up when it is > 3 business days behind. Never
  // awaited (a slow ECB must not hold a page) and never throws.
  void maybeRefreshEcb();

  await ensureFxRates();
  const currency = mainCurrency();

  const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { role: true, modules: true } });
  return (
    <AppShell email={session.email} modules={user?.modules ?? []}>
      {user?.role === DEMO_ROLE && (
        <p className="mb-4 rounded-2xl bg-panel px-4 py-2.5 text-sm text-ink-soft" data-testid="demo-banner">
          {trx("You are looking at demo data. {link}", { link: <Link href="/setup?own=1" className="text-accent-green font-medium underline">
            {tr("Start with my own numbers")}
          </Link> })}
        </p>
      )}
      <MainCurrencyProvider code={currency} rates={currency === "EUR" ? [] : latestDailyRates()}>
        {children}
      </MainCurrencyProvider>
    </AppShell>
  );
}
