import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { logError, requestIdOf } from "@/lib/logger";
import { mainCurrency, storedInMain } from "@/lib/currency";
import { loadMainCurrency } from "@/lib/fx";
import { parseRequest, TripUpdateSchema, badId } from "@/lib/validators";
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
  const existing = await prisma.trip.findFirst({ where: { id, userId } });
  if (!existing) {
    return NextResponse.json({ error: tr("Not found") }, { status: 404 });
  }

  const parsed = await parseRequest(TripUpdateSchema, request);
  if (!parsed.success) return parsed.response;
  const d = parsed.data;
  const order = mergedOrderError({ first: existing.startDate, last: existing.endDate }, { first: d.startDate, last: d.endDate }, "End date must not be before start date", "endDate");
  if (order) return order;

  await loadMainCurrency();
  const newBudget = d.budget !== undefined && (d.budget === null || d.budget !== storedInMain(existing.budget, existing.budgetCurrency));

  // Scoped by userId as well as id: the ownership lookup above is a separate
  // query, so the write carries the same guard rather than trusting it.
  try {
    const updated = await prisma.trip.updateMany({
      where: { id, userId },
      data: {
        ...(d.kind !== undefined && { kind: d.kind }),
        ...(d.name !== undefined && { name: d.name }),
        ...(d.origin !== undefined && { origin: d.origin }),
        ...(d.destination !== undefined && { destination: d.destination }),
        ...(d.country !== undefined && { country: d.country }),
        ...(d.purpose !== undefined && { purpose: d.purpose }),
        ...(d.startDate !== undefined && {
          startDate: d.startDate ? new Date(d.startDate) : null,
        }),
        ...(d.endDate !== undefined && {
          endDate: d.endDate ? new Date(d.endDate) : null,
        }),
        ...(d.datesTentative !== undefined && {
          datesTentative: d.datesTentative,
        }),
        ...(d.travellers !== undefined && { travellers: d.travellers }),
        ...(newBudget && { budget: d.budget, budgetCurrency: mainCurrency() }),
        ...(d.bookingUrl !== undefined && { bookingUrl: d.bookingUrl }),
        ...(d.status !== undefined && { status: d.status }),
        ...(d.note !== undefined && { note: d.note }),
      },
    });
    if (updated.count === 0) {
      return NextResponse.json({ error: tr("Not found") }, { status: 404 });
    }
  } catch (err) {
    logError("trip update failed", { route: "/api/trips/[id]", userId, requestId: requestIdOf(request), err });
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
  // Cost line items cascade-delete with the trip.
  let result: { count: number };
  try {
    result = await prisma.trip.deleteMany({ where: { id, userId } });
  } catch (err) {
    logError("trip delete failed", { route: "/api/trips/[id]", userId, requestId: requestIdOf(request), err });
    return NextResponse.json({ error: tr("Internal server error") }, { status: 500 });
  }
  if (result.count === 0) {
    return NextResponse.json({ error: tr("Not found") }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
