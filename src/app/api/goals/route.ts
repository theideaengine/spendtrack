import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { logError, requestIdOf } from "@/lib/logger";
import { parseRequest, GoalCreateSchema } from "@/lib/validators";
import { loadMainCurrency } from "@/lib/fx";
import { mainCurrency } from "@/lib/currency";
import { getGoals } from "@/lib/goals-data";
import { checkGoalAccount } from "./account-check";
import { tr } from "@/lib/i18n";

/** GET — every goal with its progress. Display only. */
export async function GET(request?: NextRequest) {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  try {
    return NextResponse.json({ goals: await getGoals(userId) });
  } catch (err) {
    logError("goals load failed", { route: "/api/goals", userId, requestId: requestIdOf(request), err });
    return NextResponse.json({ error: tr("Internal server error") }, { status: 500 });
  }
}

/** POST — create a goal. An ACCOUNT goal needs one of the caller's accounts. */
export async function POST(request: NextRequest) {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  const parsed = await parseRequest(GoalCreateSchema, request);
  if (!parsed.success) return parsed.response;
  const d = parsed.data;

  if (d.source === "ACCOUNT") {
    const problem = await checkGoalAccount(userId, d.accountId ?? null);
    if (problem) return problem;
  }

  await loadMainCurrency();
  const goal = await prisma.goal.create({
    data: {
      userId,
      name: d.name,
      source: d.source,
      target: d.target ?? null,
      targetDate: d.targetDate ? new Date(d.targetDate) : null,
      // Only the field the source reads is kept; the others would be stale noise.
      accountId: d.source === "ACCOUNT" ? (d.accountId ?? null) : null,
      manualAmount: d.source === "MANUAL" ? (d.manualAmount ?? null) : null,
      note: d.note?.trim() || null,
      currency: mainCurrency(),
      archived: d.archived ?? false,
      sortOrder: d.sortOrder ?? 0,
    },
    select: { id: true },
  });
  return NextResponse.json({ id: goal.id }, { status: 201 });
}
