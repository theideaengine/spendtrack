import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getBalanceRows } from "@/lib/money-data";
import { BalancesClient } from "@/components/BalancesClient";
import { tr } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function BalancesPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const rows = await getBalanceRows(session.userId);
  // Passed from the server so the stale/fresh chips cannot hydrate differently.
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="max-w-5xl">
      <div className="mb-6">
        <h1 className="mb-1">{tr("Balances")}</h1>
        <p className="text-ink-soft text-sm max-w-prose">
          {tr("The real balance of each cash account: the closing balance printed on its latest statement, or a figure you entered. It is never a sum of imported rows.")}
        </p>
      </div>
      <BalancesClient rows={rows} today={today} />
    </div>
  );
}
