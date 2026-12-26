import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getGoals } from "@/lib/goals-data";
import { GoalsClient } from "@/components/GoalsClient";
import { tr } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function GoalsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const userId = session.userId;
  const [goals, accounts] = await Promise.all([
    getGoals(userId),
    prisma.account.findMany({
      where: { userId, isArchived: false },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
  ]);

  return (
    <div className="max-w-5xl">
      <div className="mb-6">
        <h1 className="mb-1">{tr("Goals")}</h1>
        <p className="text-ink-soft text-sm max-w-prose">
          {tr("What you are saving towards. A goal follows the balance of an account, or an amount you type.")}
        </p>
      </div>
      <GoalsClient goals={goals} accounts={accounts} />
    </div>
  );
}
