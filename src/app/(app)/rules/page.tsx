import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { RulesClient, type RuleRow } from "@/components/RulesClient";
import { toRuleLite } from "@/lib/rule-engine";
import { tr } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function RulesPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const userId = session.userId;

  const [rules, categories, accounts] = await Promise.all([
    prisma.txnRule.findMany({
      where: { userId },
      orderBy: [{ tier: "asc" }, { priority: "asc" }, { matchText: "asc" }, { id: "asc" }],
      select: { id: true, tier: true, name: true, priority: true, active: true, stopProcessing: true, matchText: true, conditions: true, actions: true },
    }),
    prisma.category.findMany({ where: { userId, isArchived: false }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    prisma.account.findMany({ where: { userId, isArchived: false }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
  ]);

  const rows: RuleRow[] = rules.map((r) => ({ ...toRuleLite(r), name: r.name }));
  const user = rows.filter((r) => r.tier === "USER").sort((a, b) => a.priority - b.priority || (a.id < b.id ? -1 : 1));
  const learned = rows.filter((r) => r.tier === "LEARNED");

  return (
    <div className="max-w-6xl">
      <div className="mb-6">
        <h1 className="mb-1">{tr("Rules")}</h1>
        <p className="text-ink-soft text-sm max-w-prose">
          {tr("A rule gives a purchase its category, a nicer name, a note or tags. Rules run from top to bottom on every import and on what you type. Amount, date and account never change. Preview shows the effect before anything is saved.")}
        </p>
      </div>
      <RulesClient user={user} learned={learned} categories={categories} accounts={accounts} />
    </div>
  );
}
