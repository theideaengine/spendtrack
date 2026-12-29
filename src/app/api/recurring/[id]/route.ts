import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { logError, requestIdOf } from "@/lib/logger";
import { parseRequest, RecurringUpdateSchema, badId } from "@/lib/validators";
import { tr } from "@/lib/i18n";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireUserId();
  if (!userId) {
    return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  }
  const { id } = await params;

  const invalid = badId(id);
  if (invalid) return invalid;
  const existing = await prisma.recurringRule.findFirst({
    where: { id, userId },
    select: { id: true, nextDate: true },
  });
  if (!existing) {
    return NextResponse.json({ error: tr("Not found") }, { status: 404 });
  }

  const parsed = await parseRequest(RecurringUpdateSchema, request);
  if (!parsed.success) return parsed.response;
  const d = parsed.data;

  if (d.categoryId) {
    const cat = await prisma.category.findFirst({
      where: { id: d.categoryId, userId },
      select: { id: true },
    });
    if (!cat) {
      return NextResponse.json({ error: tr("Unknown category") }, { status: 400 });
    }
  }

  if (d.accountId) {
    const acct = await prisma.account.findFirst({
      where: { id: d.accountId, userId },
      select: { id: true },
    });
    if (!acct) {
      return NextResponse.json({ error: tr("Unknown account") }, { status: 400 });
    }
  }

  // Compare against the stored nextDate when the patch only moves one end.
  if (d.endDate) {
    const current = await prisma.recurringRule.findFirst({
      where: { id, userId },
      select: { nextDate: true, endDate: true },
    });
    const start = d.nextDate ? new Date(d.nextDate) : current?.nextDate;
    // Only when the dates are being CHANGED: logging a rule's last payment rolls nextDate past its
    // endDate, and the edit dialog echoes both back — that finished rule must still be editable
    // (tick Active, fix the amount) without being forced to move its end date.
    const day = (v: Date) => v.toISOString().slice(0, 10);
    const unchanged =
      current?.endDate != null &&
      day(current.endDate) === d.endDate.slice(0, 10) &&
      (!d.nextDate || day(current.nextDate) === d.nextDate.slice(0, 10));
    if (!unchanged && start && new Date(d.endDate) < start) {
      return NextResponse.json(
        { error: tr("End date cannot be before the next date") },
        { status: 400 },
      );
    }
  }

  // Scoped by userId as well as id: the ownership lookup above is a separate
  // query, so the write carries the same guard rather than trusting it.
  try {
    const updated = await prisma.recurringRule.updateMany({
      where: { id, userId },
      data: {
        ...(d.merchant !== undefined && { merchant: d.merchant }),
        ...(d.amount !== undefined && { amount: d.amount }),
        ...(d.currency !== undefined && { currency: d.currency }),
        ...(d.type !== undefined && { type: d.type }),
        ...(d.cadence !== undefined && { cadence: d.cadence }),
        ...(d.nextDate !== undefined && { nextDate: new Date(d.nextDate) }),
        // A date moved by hand is the bill's new day; the edit dialog echoes an unmoved one back, which keeps it.
        ...(d.nextDate !== undefined && existing.nextDate?.toISOString().slice(0, 10) !== d.nextDate.slice(0, 10) && { anchorDay: new Date(d.nextDate).getUTCDate() }),
        ...(d.endDate !== undefined && {
          endDate: d.endDate ? new Date(d.endDate) : null,
        }),
        ...(d.categoryId !== undefined && { categoryId: d.categoryId }),
        ...(d.accountId !== undefined && { accountId: d.accountId }),
        ...(d.active !== undefined && { active: d.active }),
      },
    });
    if (updated.count === 0) {
      return NextResponse.json({ error: tr("Not found") }, { status: 404 });
    }
  } catch (err) {
    logError("recurringRule update failed", { route: "/api/recurring/[id]", userId, requestId: requestIdOf(request), err });
    return NextResponse.json({ error: tr("Internal server error") }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireUserId();
  if (!userId) {
    return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  }
  const { id } = await params;

  const invalid = badId(id);
  if (invalid) return invalid;
  let result: { count: number };
  try {
    result = await prisma.recurringRule.deleteMany({
      where: { id, userId },
    });
  } catch (err) {
    logError("recurringRule delete failed", { route: "/api/recurring/[id]", userId, requestId: requestIdOf(request), err });
    return NextResponse.json({ error: tr("Internal server error") }, { status: 500 });
  }
  if (result.count === 0) {
    return NextResponse.json({ error: tr("Not found") }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
