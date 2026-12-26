import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { mainCurrency } from "@/lib/currency";
import { loadMainCurrency } from "@/lib/fx";
import { parseRequest, TripCreateSchema } from "@/lib/validators";
import { tr } from "@/lib/i18n";

export async function POST(request: NextRequest) {
  const userId = await requireUserId();
  if (!userId) {
    return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  }

  const parsed = await parseRequest(TripCreateSchema, request);
  if (!parsed.success) return parsed.response;
  const d = parsed.data;

  await loadMainCurrency();
  const trip = await prisma.trip.create({
    data: {
      userId,
      kind: d.kind,
      name: d.name,
      origin: d.origin ?? null,
      destination: d.destination ?? null,
      country: d.country ?? null,
      purpose: d.purpose ?? null,
      startDate: d.startDate ? new Date(d.startDate) : null,
      endDate: d.endDate ? new Date(d.endDate) : null,
      datesTentative: d.datesTentative ?? false,
      travellers: d.travellers ?? 1,
      budget: d.budget ?? null,
      budgetCurrency: mainCurrency(),
      bookingUrl: d.bookingUrl ?? null,
      status: d.status,
      note: d.note ?? null,
    },
  });

  return NextResponse.json({ id: trip.id }, { status: 201 });
}
