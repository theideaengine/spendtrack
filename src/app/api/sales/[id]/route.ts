import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { logError, requestIdOf } from "@/lib/logger";
import { parseRequest, SaleUpdateSchema, badId } from "@/lib/validators";
import { mergedOrderError } from "@/lib/date-order";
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
  const existing = await prisma.sale.findFirst({ where: { id, userId } });
  if (!existing) {
    return NextResponse.json({ error: tr("Not found") }, { status: 404 });
  }

  const parsed = await parseRequest(SaleUpdateSchema, request);
  if (!parsed.success) return parsed.response;
  const d = parsed.data;
  const order = mergedOrderError({ first: existing.startDate, last: existing.completionDate }, { first: d.startDate, last: d.completionDate }, "Completion date must not be before the start date", "completionDate");
  if (order) return order;

  // Scoped by userId as well as id: the ownership lookup above is a separate
  // query, so the write carries the same guard rather than trusting it.
  try {
    const updated = await prisma.sale.updateMany({
      where: { id, userId },
      data: {
        ...(d.name !== undefined && { name: d.name }),
        ...(d.property !== undefined && { property: d.property }),
        ...(d.buyer !== undefined && { buyer: d.buyer }),
        ...(d.entity !== undefined && { entity: d.entity }),
        ...(d.price !== undefined && { price: d.price }),
        ...(d.currency !== undefined && { currency: d.currency }),
        ...(d.startDate !== undefined && {
          startDate: d.startDate ? new Date(d.startDate) : null,
        }),
        ...(d.completionDate !== undefined && {
          completionDate: d.completionDate ? new Date(d.completionDate) : null,
        }),
        ...(d.status !== undefined && { status: d.status }),
        ...(d.note !== undefined && { note: d.note }),
      },
    });
    if (updated.count === 0) {
      return NextResponse.json({ error: tr("Not found") }, { status: 404 });
    }
  } catch (err) {
    logError("sale update failed", { route: "/api/sales/[id]", userId, requestId: requestIdOf(request), err });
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
  // Cost line items cascade-delete with the sale.
  let result: { count: number };
  try {
    result = await prisma.sale.deleteMany({ where: { id, userId } });
  } catch (err) {
    logError("sale delete failed", { route: "/api/sales/[id]", userId, requestId: requestIdOf(request), err });
    return NextResponse.json({ error: tr("Internal server error") }, { status: 500 });
  }
  if (result.count === 0) {
    return NextResponse.json({ error: tr("Not found") }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
