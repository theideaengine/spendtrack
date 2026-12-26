import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { logError, requestIdOf } from "@/lib/logger";
import { parseRequest, MoveUpdateSchema, badId } from "@/lib/validators";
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
  const existing = await prisma.move.findFirst({ where: { id, userId } });
  if (!existing) {
    return NextResponse.json({ error: tr("Not found") }, { status: 404 });
  }

  const parsed = await parseRequest(MoveUpdateSchema, request);
  if (!parsed.success) return parsed.response;
  const d = parsed.data;

  // Scoped by userId as well as id: the ownership lookup above is a separate
  // query, so the write carries the same guard rather than trusting it.
  try {
    const updated = await prisma.move.updateMany({
      where: { id, userId },
      data: {
        ...(d.name !== undefined && { name: d.name }),
        ...(d.fromAddress !== undefined && { fromAddress: d.fromAddress }),
        ...(d.toAddress !== undefined && { toAddress: d.toAddress }),
        ...(d.moveDate !== undefined && {
          moveDate: d.moveDate ? new Date(d.moveDate) : null,
        }),
        ...(d.oldLeaseEnd !== undefined && {
          oldLeaseEnd: d.oldLeaseEnd ? new Date(d.oldLeaseEnd) : null,
        }),
        ...(d.status !== undefined && { status: d.status }),
        ...(d.note !== undefined && { note: d.note }),
      },
    });
    if (updated.count === 0) {
      return NextResponse.json({ error: tr("Not found") }, { status: 404 });
    }
  } catch (err) {
    logError("move update failed", { route: "/api/moves/[id]", userId, requestId: requestIdOf(request), err });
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
  // Cost lines cascade-delete with the move.
  let result: { count: number };
  try {
    result = await prisma.move.deleteMany({ where: { id, userId } });
  } catch (err) {
    logError("move delete failed", { route: "/api/moves/[id]", userId, requestId: requestIdOf(request), err });
    return NextResponse.json({ error: tr("Internal server error") }, { status: 500 });
  }
  if (result.count === 0) {
    return NextResponse.json({ error: tr("Not found") }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
