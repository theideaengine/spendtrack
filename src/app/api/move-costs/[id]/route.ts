import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { logError, requestIdOf } from "@/lib/logger";
import { parseRequest, MoveCostUpdateSchema, badId } from "@/lib/validators";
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
  const existing = await prisma.moveCost.findFirst({ where: { id, userId } });
  if (!existing) {
    return NextResponse.json({ error: tr("Not found") }, { status: 404 });
  }

  const parsed = await parseRequest(MoveCostUpdateSchema, request);
  if (!parsed.success) return parsed.response;
  const d = parsed.data;

  try {
    const updated = await prisma.moveCost.updateMany({
      where: { id, userId },
      data: {
        ...(d.kind !== undefined && { kind: d.kind }),
        ...(d.label !== undefined && { label: d.label }),
        ...(d.date !== undefined && { date: d.date ? new Date(d.date) : null }),
        ...(d.amount !== undefined && { amount: d.amount }),
        ...(d.currency !== undefined && { currency: d.currency }),
        ...(d.status !== undefined && { status: d.status }),
        ...(d.note !== undefined && { note: d.note }),
      },
    });
    if (updated.count === 0) {
      return NextResponse.json({ error: tr("Not found") }, { status: 404 });
    }
  } catch (err) {
    logError("move cost update failed", { route: "/api/move-costs/[id]", userId, requestId: requestIdOf(request), err });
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
    result = await prisma.moveCost.deleteMany({ where: { id, userId } });
  } catch (err) {
    logError("move cost delete failed", { route: "/api/move-costs/[id]", userId, requestId: requestIdOf(request), err });
    return NextResponse.json({ error: tr("Internal server error") }, { status: 500 });
  }
  if (result.count === 0) {
    return NextResponse.json({ error: tr("Not found") }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
