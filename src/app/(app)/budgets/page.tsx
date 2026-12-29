import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getBudgetStatus, getCompanies, getDashboard, latestTxnMonth, type Scope } from "@/lib/finance";
import { budgetsApply } from "@/lib/scope";
import { ScopeTabs, parseScope, scopeLabel } from "@/components/ScopeTabs";
import { monthLabel } from "@/lib/utils";
import { MonthPicker } from "@/components/MonthPicker";
import { BudgetsClient } from "@/components/BudgetsClient";
import { tr, trx } from "@/lib/i18n";

export const dynamic = "force-dynamic";


export default async function BudgetsPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; scope?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  const sp = await searchParams;

  // Budgets are about personal spending — default to Private so business
  // Tax/Loan/etc. don't inflate the caps. Toggle to view other scopes.
  const scope: Scope = parseScope(sp.scope, "personal");

  const ref =
    sp.month && /^\d{4}-\d{2}$/.test(sp.month)
      ? new Date(sp.month + "-01T00:00:00Z")
      : await latestTxnMonth(session.userId);

  // Income comes from the dashboard engine, not a query of its own. The private
  // aggregate that used to sit here summed native amounts across currencies, left
  // out uncategorised income and ignored pay handed back
  // dashboard showed for the same month and scope.
  const [categories, dashboard, companies] = await Promise.all([
    getBudgetStatus(session.userId, ref, scope),
    getDashboard(session.userId, ref, scope),
    getCompanies(session.userId),
  ]);

  const monthStr = ref.toISOString().slice(0, 7);

  return (
    <div className="max-w-5xl">
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <div>
          <h1 className="mb-1">{tr("Budgets")}</h1>
          <p className="text-ink-soft text-sm max-w-prose">
            {trx("Monthly limits per category, {ref}{scope}", { ref: monthLabel(ref), scope: scope !== "all" && (
              <> · {scopeLabel(scope)}</>
            ) })}
          </p>
        </div>
        <MonthPicker value={monthStr} basePath="/budgets" extraQuery={`scope=${encodeURIComponent(scope)}`} />
      </div>

      {/* Together / Private / Business toggle — budgets default to Private */}
      <ScopeTabs userId={session.userId} scope={scope} hrefFor={(s) => `/budgets?month=${monthStr}&scope=${s}`} />

      <BudgetsClient
        categories={categories}
        income={dashboard.income}
        capped={budgetsApply(scope, companies)}
      />
    </div>
  );
}
