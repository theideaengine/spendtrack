import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { logError, requestIdOf } from "@/lib/logger";
import { parseRequest, VehicleUpdateSchema, badId } from "@/lib/validators";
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
  const existing = await prisma.vehicle.findFirst({ where: { id, userId } });
  if (!existing) {
    return NextResponse.json({ error: tr("Not found") }, { status: 404 });
  }

  const parsed = await parseRequest(VehicleUpdateSchema, request);
  if (!parsed.success) return parsed.response;
  const d = parsed.data;
  const order = mergedOrderError({ first: existing.purchaseDate, last: existing.soldDate }, { first: d.purchaseDate, last: d.soldDate }, "Sold date must not be before the purchase date", "soldDate");
  if (order) return order;

  // Scoped by userId as well as id: the ownership lookup above is a separate
  // query, so the write carries the same guard rather than trusting it.
  try {
    const updated = await prisma.vehicle.updateMany({
      where: { id, userId },
      data: {
        ...(d.name !== undefined && { name: d.name }),
        ...(d.make !== undefined && { make: d.make }),
        ...(d.model !== undefined && { model: d.model }),
        ...(d.year !== undefined && { year: d.year }),
        ...(d.registration !== undefined && { registration: d.registration }),
        ...(d.owner !== undefined && { owner: d.owner }),
        ...(d.seller !== undefined && { seller: d.seller }),
        ...(d.purchaseDate !== undefined && {
          purchaseDate: d.purchaseDate ? new Date(d.purchaseDate) : null,
        }),
        ...(d.purchasePrice !== undefined && { purchasePrice: d.purchasePrice }),
        ...(d.currency !== undefined && { currency: d.currency }),
        ...(d.insurer !== undefined && { insurer: d.insurer }),
        ...(d.policyRef !== undefined && { policyRef: d.policyRef }),
        ...(d.insuranceUntil !== undefined && {
          insuranceUntil: d.insuranceUntil ? new Date(d.insuranceUntil) : null,
        }),
        ...(d.roadTaxUntil !== undefined && {
          roadTaxUntil: d.roadTaxUntil ? new Date(d.roadTaxUntil) : null,
        }),
        ...(d.mot !== undefined && { mot: d.mot ? new Date(d.mot) : null }),
        ...(d.status !== undefined && { status: d.status }),
        ...(d.soldDate !== undefined && {
          soldDate: d.soldDate ? new Date(d.soldDate) : null,
        }),
        ...(d.soldPrice !== undefined && { soldPrice: d.soldPrice }),
        ...(d.note !== undefined && { note: d.note }),
      },
    });
    if (updated.count === 0) {
      return NextResponse.json({ error: tr("Not found") }, { status: 404 });
    }
  } catch (err) {
    logError("vehicle update failed", { route: "/api/vehicles/[id]", userId, requestId: requestIdOf(request), err });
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
  // `Transaction.vehicleId` is ON DELETE SET NULL: the tagged charges survive,
  // untagged. Deleting a car must never delete real money rows.
  let result: { count: number };
  try {
    result = await prisma.vehicle.deleteMany({ where: { id, userId } });
  } catch (err) {
    logError("vehicle delete failed", { route: "/api/vehicles/[id]", userId, requestId: requestIdOf(request), err });
    return NextResponse.json({ error: tr("Internal server error") }, { status: 500 });
  }
  if (result.count === 0) {
    return NextResponse.json({ error: tr("Not found") }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
