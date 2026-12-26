import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { logError, requestIdOf } from "@/lib/logger";
import { badId } from "@/lib/validators";
import { stillAsApplied, type LabelState } from "@/lib/rule-apply";
import { tr } from "@/lib/i18n";

/**
 * POST — restore the rows of an apply batch to their logged `before`. Once per batch. A row that
 * was changed again since the apply (by hand, or by a later apply) is left alone and counted in
 * `skipped` — undo must never overwrite newer work.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ batch: string }> }) {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  const { batch } = await params;
  const invalid = badId(batch);
  if (invalid) return invalid;
  const logs = await prisma.ruleApplyLog.findMany({
    where: { userId, batch, undoneAt: null },
    select: { id: true, transactionId: true, before: true, after: true },
  });
  if (logs.length === 0) return NextResponse.json({ error: tr("Not found") }, { status: 404 });
  const current = await prisma.transaction.findMany({
    where: { userId, id: { in: logs.map((l) => l.transactionId) } },
    select: { id: true, categoryId: true, displayMerchant: true, note: true, tags: true },
  });
  const byId = new Map((current ?? []).map((t) => [t.id, t]));
  const restorable = logs.filter((l) => {
    const now = byId.get(l.transactionId);
    return !now || stillAsApplied(now, l.after as Partial<LabelState> | null);
  });
  try {
    await prisma.$transaction([
      ...restorable.map((l) => {
        const b = (l.before ?? {}) as Partial<LabelState>;
        return prisma.transaction.updateMany({
          where: { id: l.transactionId, userId },
          data: {
            categoryId: b.categoryId ?? null,
            displayMerchant: b.displayMerchant ?? null,
            note: b.note ?? null,
            tags: Array.isArray(b.tags) ? b.tags : [],
          },
        });
      }),
      prisma.ruleApplyLog.updateMany({ where: { userId, batch, undoneAt: null }, data: { undoneAt: new Date() } }),
    ]);
  } catch (err) {
    logError("rule undo failed", { route: "/api/rules/undo/[batch]", userId, requestId: requestIdOf(request), err });
    return NextResponse.json({ error: tr("Internal server error") }, { status: 500 });
  }
  return NextResponse.json({ ok: true, restored: restorable.length, skipped: logs.length - restorable.length });
}
