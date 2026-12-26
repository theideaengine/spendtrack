import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { parseRequest, VehicleCreateSchema } from "@/lib/validators";
import { tr } from "@/lib/i18n";

export async function POST(request: NextRequest) {
  const userId = await requireUserId();
  if (!userId) {
    return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  }

  const parsed = await parseRequest(VehicleCreateSchema, request);
  if (!parsed.success) return parsed.response;
  const d = parsed.data;

  const vehicle = await prisma.vehicle.create({
    data: {
      userId,
      name: d.name,
      make: d.make ?? null,
      model: d.model ?? null,
      year: d.year ?? null,
      registration: d.registration ?? null,
      owner: d.owner ?? null,
      seller: d.seller ?? null,
      purchaseDate: d.purchaseDate ? new Date(d.purchaseDate) : null,
      purchasePrice: d.purchasePrice ?? null,
      currency: d.currency,
      insurer: d.insurer ?? null,
      policyRef: d.policyRef ?? null,
      insuranceUntil: d.insuranceUntil ? new Date(d.insuranceUntil) : null,
      roadTaxUntil: d.roadTaxUntil ? new Date(d.roadTaxUntil) : null,
      mot: d.mot ? new Date(d.mot) : null,
      status: d.status,
      soldDate: d.soldDate ? new Date(d.soldDate) : null,
      soldPrice: d.soldPrice ?? null,
      note: d.note ?? null,
    },
  });

  return NextResponse.json({ id: vehicle.id }, { status: 201 });
}
