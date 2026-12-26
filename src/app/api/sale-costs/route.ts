import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { parseRequest, SaleCostCreateSchema } from "@/lib/validators";
import { tr } from "@/lib/i18n";

export async function POST(request: NextRequest) {
  const userId = await requireUserId();
  if (!userId) {
    return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  }

  const parsed = await parseRequest(SaleCostCreateSchema, request);
  if (!parsed.success) return parsed.response;
  const d = parsed.data;

  // The cost must attach to a sale this user owns.
  const sale = await prisma.sale.findFirst({
    where: { id: d.saleId, userId },
    select: { id: true },
  });
  if (!sale) {
    return NextResponse.json({ error: tr("Unknown sale") }, { status: 400 });
  }

  const cost = await prisma.saleCost.create({
    data: {
      userId,
      saleId: d.saleId,
      kind: d.kind,
      direction: d.direction,
      paidBy: d.paidBy,
      label: d.label,
      date: d.date ? new Date(d.date) : null,
      amount: d.amount,
      currency: d.currency,
      status: d.status,
      note: d.note ?? null,
      receiptUrl: d.receiptUrl ?? null,
    },
  });

  return NextResponse.json({ id: cost.id }, { status: 201 });
}
