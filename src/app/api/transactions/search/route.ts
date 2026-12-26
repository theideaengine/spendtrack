import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { dec } from "@/lib/utils";
import { badId } from "@/lib/validators";
import { tr } from "@/lib/i18n";

/**
 * Candidate charges for the "link a real charge" pickers — `tripId` for a
 * holiday, `vehicleId` for a car. Exactly
 * one of the two is passed.
 *
 * Only rows that are unlinked, or already linked to THAT trip/vehicle, are
 * returned — a charge can only pay for one trip or one car, and offering one
 * that is already tagged elsewhere is how it would silently get moved. The two
 * tags are independent of each other: fuel bought on a work trip can be both,
 * so the trip filter never looks at `vehicleId` and vice versa.
 *
 * A holiday is often paid months before it happens (the Lisbon flights will
 * be bought in September for October), so this deliberately does NOT filter by
 * the trip's dates. Search is the filter.
 */
export const dynamic = "force-dynamic";

const MAX_LIMIT = 100;

export async function GET(request: NextRequest) {
  const userId = await requireUserId();
  if (!userId) {
    return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  }

  const { searchParams } = request.nextUrl;
  const q = (searchParams.get("q") ?? "").trim().slice(0, 120);
  const tripId = searchParams.get("tripId")?.trim() || null;
  const vehicleId = searchParams.get("vehicleId")?.trim() || null;
  const limit = Math.min(
    MAX_LIMIT,
    Math.max(1, parseInt(searchParams.get("limit") ?? "40", 10) || 40),
  );

  // The ids arrive in the query string: malformed → 400 before Prisma sees them,
  // like every `[id]` route.
  const invalid = (tripId ? badId(tripId) : null) ?? (vehicleId ? badId(vehicleId) : null);
  if (invalid) return invalid;

  if (tripId) {
    const trip = await prisma.trip.findFirst({
      where: { id: tripId, userId },
      select: { id: true },
    });
    if (!trip) {
      return NextResponse.json({ error: tr("Unknown trip") }, { status: 400 });
    }
  }

  if (vehicleId) {
    const vehicle = await prisma.vehicle.findFirst({
      where: { id: vehicleId, userId },
      select: { id: true },
    });
    if (!vehicle) {
      return NextResponse.json({ error: tr("Unknown vehicle") }, { status: 400 });
    }
  }

  // A bare number in the search box means "find this amount", which is how you
  // actually recognise a hotel charge among a month of card rows.
  // Passed as a STRING: `amount` is DECIMAL(12,2), and a JS float such as 59.62
  // (really 64.3499999…) equals no numeric in the table — the match silently
  // returned nothing for some amounts and not others.
  const asAmount = /^\d+([.,]\d{1,2})?$/.test(q)
    ? parseFloat(q.replace(",", ".")).toFixed(2)
    : null;

  const search = q
    ? {
        OR: [
          { merchant: { contains: q, mode: "insensitive" as const } },
          ...(asAmount !== null ? [{ amount: asAmount }] : []),
        ],
      }
    : {};

  // The picker that asked is the one that filters. A car page must not hide a
  // charge because it is tagged to a trip — the tags are independent.
  const unlinkedOrMine = vehicleId
    ? { OR: [{ vehicleId: null }, { vehicleId }] }
    : { OR: [{ tripId: null }, ...(tripId ? [{ tripId }] : [])] };

  const rows = await prisma.transaction.findMany({
    where: {
      userId,
      AND: [unlinkedOrMine, search],
    },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: limit,
    select: {
      id: true,
      merchant: true,
      date: true,
      accrualDate: true,
      amount: true,
      currency: true,
      type: true,
      tripId: true,
      vehicleId: true,
      account: { select: { name: true } },
      category: { select: { name: true } },
    },
  });

  return NextResponse.json({
    data: rows.map((r) => ({
      id: r.id,
      merchant: r.merchant,
      date: r.date.toISOString().slice(0, 10),
      accrualDate: r.accrualDate ? r.accrualDate.toISOString().slice(0, 10) : null,
      amount: dec(r.amount),
      currency: r.currency,
      type: r.type,
      linked: vehicleId ? r.vehicleId != null : r.tripId != null,
      account: r.account?.name ?? null,
      category: r.category?.name ?? null,
    })),
  });
}
