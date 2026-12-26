import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { parseRequest, SaleCreateSchema } from "@/lib/validators";
import { tr } from "@/lib/i18n";

export async function POST(request: NextRequest) {
  const userId = await requireUserId();
  if (!userId) {
    return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  }

  const parsed = await parseRequest(SaleCreateSchema, request);
  if (!parsed.success) return parsed.response;
  const d = parsed.data;

  const sale = await prisma.sale.create({
    data: {
      userId,
      name: d.name,
      property: d.property ?? null,
      buyer: d.buyer ?? null,
      entity: d.entity ?? null,
      price: d.price ?? null,
      currency: d.currency,
      startDate: d.startDate ? new Date(d.startDate) : null,
      completionDate: d.completionDate ? new Date(d.completionDate) : null,
      status: d.status,
      note: d.note ?? null,
    },
  });

  return NextResponse.json({ id: sale.id }, { status: 201 });
}
