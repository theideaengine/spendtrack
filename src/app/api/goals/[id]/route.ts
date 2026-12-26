import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { logError, requestIdOf } from "@/lib/logger";
import { parseRequest, GoalCreateSchema, GoalUpdateSchema, badId } from "@/lib/validators";
import { mainCurrency, storedInMain } from "@/lib/currency";
import { loadMainCurrency } from "@/lib/fx";
import { checkGoalAccount } from "../account-check";
import { tr } from "@/lib/i18n";

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** PATCH — any subset; the merged goal must still be valid for its source. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  const { id } = await params;
  const invalid = badId(id);
  if (invalid) return invalid;
  const existing = await prisma.goal.findFirst({ where: { id, userId } });
  if (!existing) return NextResponse.json({ error: tr("Not found") }, { status: 404 });

  const parsed = await parseRequest(GoalUpdateSchema, request);
  if (!parsed.success) return parsed.response;
  const d = parsed.data;

  await loadMainCurrency();
  // The stored amounts as the form shows them, i.e. in the main currency.
  const shown = {
    target: storedInMain(existing.target, existing.currency),
    manualAmount: storedInMain(existing.manualAmount, existing.currency),
  };
  const merged = {
    name: d.name ?? existing.name,
    source: d.source ?? existing.source,
    target: d.target !== undefined ? d.target : shown.target,
    targetDate: d.targetDate !== undefined ? d.targetDate : existing.targetDate ? iso(existing.targetDate) : null,
    accountId: d.accountId !== undefined ? d.accountId : existing.accountId,
    manualAmount: d.manualAmount !== undefined ? d.manualAmount : shown.manualAmount,
    note: d.note !== undefined ? d.note : existing.note,
    archived: d.archived ?? existing.archived,
    sortOrder: d.sortOrder ?? existing.sortOrder,
  };
  const check = GoalCreateSchema.safeParse(merged);
  if (!check.success) {
    return NextResponse.json({ error: tr("Validation failed"), details: check.error.flatten() }, { status: 400 });
  }
  if (merged.source === "ACCOUNT" && (d.accountId !== undefined || d.source !== undefined)) {
    const problem = await checkGoalAccount(userId, merged.accountId ?? null);
    if (problem) return problem;
  }

  // Amounts nobody changed stay as they were typed: saving a new name must not freeze today's rate into them.
  const manual = merged.source === "MANUAL" ? merged.manualAmount : null;
  const untouched = merged.target === shown.target && (merged.source !== "MANUAL" || manual === shown.manualAmount);
  const amounts = untouched
    ? { ...(merged.source !== "MANUAL" && { manualAmount: null }) }
    : { target: merged.target, manualAmount: manual, currency: mainCurrency() };

  try {
    const updated = await prisma.goal.updateMany({
      where: { id, userId },
      data: {
        name: merged.name,
        source: merged.source,
        ...amounts,
        targetDate: merged.targetDate ? new Date(merged.targetDate) : null,
        accountId: merged.source === "ACCOUNT" ? merged.accountId : null,
        note: merged.note?.trim() || null,
        archived: merged.archived,
        sortOrder: merged.sortOrder,
      },
    });
    if (updated.count === 0) return NextResponse.json({ error: tr("Not found") }, { status: 404 });
  } catch (err) {
    logError("goal update failed", { route: "/api/goals/[id]", userId, requestId: requestIdOf(request), err });
    return NextResponse.json({ error: tr("Internal server error") }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  const { id } = await params;
  const invalid = badId(id);
  if (invalid) return invalid;
  const res = await prisma.goal.deleteMany({ where: { id, userId } });
  if (res.count === 0) return NextResponse.json({ error: tr("Not found") }, { status: 404 });
  return NextResponse.json({ ok: true });
}
