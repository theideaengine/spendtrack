import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { storedInMain } from "@/lib/currency";
import { ensureFxRates } from "@/lib/fx";
import { CategoriesClient, type CatFull } from "@/components/CategoriesClient";
import { tr } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function CategoriesPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  await ensureFxRates();
  const categories = await prisma.category.findMany({
    where: { userId: session.userId },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });

  const cats: CatFull[] = categories.map((c) => ({
    id: c.id,
    name: c.name,
    group: c.group,
    color: c.color,
    monthlyBudget: storedInMain(c.monthlyBudget, c.budgetCurrency),
    excludeFromTotals: c.excludeFromTotals,
    isArchived: c.isArchived,
  }));

  return (
    <div className="max-w-3xl">
      <div className="mb-6">
        <h1 className="mb-1">{tr("Categories")}</h1>
        <p className="text-ink-soft text-sm max-w-prose">
          {tr("Group spending into categories, set colours and monthly limits.")}
        </p>
      </div>
      <CategoriesClient categories={cats} />
    </div>
  );
}
