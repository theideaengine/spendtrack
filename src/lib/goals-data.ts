/** Loads every goal with its progress. Reads only; the maths is in goals.ts. */
import { prisma } from "./prisma";
import { storedInMain, toMain } from "./currency";
import { getForecastAccounts } from "./money-data";
import { computeGoal, type GoalProgress, type GoalSource } from "./goals";
import { tr } from "./i18n";

export interface GoalRow extends GoalProgress {
  id: string;
  name: string;
  source: GoalSource;
  targetDate: string | null;
  startDate: string;
  accountId: string | null;
  accountName: string | null;
  /** What the account's money is set aside for, if anything. */
  earmark: string | null;
  manualAmount: number | null;
  /** The target stored on the goal. */
  ownTarget: number | null;
  note: string | null;
  archived: boolean;
  sortOrder: number;
  /** ACCOUNT: the date of the balance used. */
  asOf: string | null;
  /** Why there is no figure, when there is none. */
  missing: string | null;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

export async function getGoals(userId: string, now: Date = new Date()): Promise<GoalRow[]> {
  const today = iso(now);
  const goals = await prisma.goal.findMany({
    where: { userId },
    orderBy: [{ archived: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
    include: { account: { select: { id: true, name: true, earmark: true } } },
  });
  if (!goals.length) return [];

  const accounts = goals.some((g) => g.source === "ACCOUNT") ? await getForecastAccounts(userId) : [];
  const acct = new Map(accounts.map((a) => [a.id, a]));

  return goals.map((g) => {
    let current: number | null = null;
    let asOf: string | null = null;
    let missing: string | null = null;
    const target = storedInMain(g.target, g.currency);

    if (g.source === "MANUAL") {
      current = storedInMain(g.manualAmount, g.currency);
      if (current == null) missing = tr("No amount entered");
    } else {
      const a = g.accountId ? acct.get(g.accountId) : undefined;
      if (!g.accountId || !a) missing = tr("The account is gone");
      else if (!a.latest) missing = tr("No balance stored for {account}", { account: a.name });
      else {
        current = toMain(a.latest.balance, a.latest.currency, new Date(`${a.latest.asOf}T00:00:00Z`)) + a.flowSinceEur;
        asOf = a.latest.asOf;
      }
    }

    const progress = computeGoal({
      current,
      target: target ?? 0,
      targetDate: g.targetDate ? iso(g.targetDate) : null,
      startDate: iso(g.createdAt),
      today,
    });
    return {
      ...progress,
      id: g.id,
      name: g.name,
      source: g.source,
      targetDate: g.targetDate ? iso(g.targetDate) : null,
      startDate: iso(g.createdAt),
      accountId: g.accountId,
      accountName: g.account?.name ?? null,
      earmark: g.account?.earmark ?? null,
      manualAmount: storedInMain(g.manualAmount, g.currency),
      ownTarget: target,
      note: g.note,
      archived: g.archived,
      sortOrder: g.sortOrder,
      asOf,
      missing,
    };
  });
}
