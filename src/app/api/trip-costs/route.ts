import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { parseRequest, TripCostCreateSchema } from "@/lib/validators";
import { tr } from "@/lib/i18n";

export async function POST(request: NextRequest) {
  const userId = await requireUserId();
  if (!userId) {
    return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  }

  const parsed = await parseRequest(TripCostCreateSchema, request);
  if (!parsed.success) return parsed.response;
  const d = parsed.data;

  // The cost must attach to a trip this user owns.
  const trip = await prisma.trip.findFirst({
    where: { id: d.tripId, userId },
    select: { id: true },
  });
  if (!trip) {
    return NextResponse.json({ error: tr("Unknown trip") }, { status: 400 });
  }

  const cost = await prisma.tripCost.create({
    data: {
      userId,
      tripId: d.tripId,
      kind: d.kind,
      label: d.label,
      date: d.date ? new Date(d.date) : null,
      amount: d.amount,
      currency: d.currency,
      reimbursable: d.reimbursable ?? false,
      status: d.status,
      note: d.note ?? null,
      receiptUrl: d.receiptUrl ?? null,
    },
  });

  return NextResponse.json({ id: cost.id }, { status: 201 });
}
