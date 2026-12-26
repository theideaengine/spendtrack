import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { parseRequest, MoveCostCreateSchema } from "@/lib/validators";
import { tr } from "@/lib/i18n";

export async function POST(request: NextRequest) {
  const userId = await requireUserId();
  if (!userId) {
    return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  }

  const parsed = await parseRequest(MoveCostCreateSchema, request);
  if (!parsed.success) return parsed.response;
  const d = parsed.data;

  // The cost must attach to a move this user owns.
  const move = await prisma.move.findFirst({
    where: { id: d.moveId, userId },
    select: { id: true },
  });
  if (!move) {
    return NextResponse.json({ error: tr("Unknown move") }, { status: 400 });
  }

  const cost = await prisma.moveCost.create({
    data: {
      userId,
      moveId: d.moveId,
      kind: d.kind,
      label: d.label,
      date: d.date ? new Date(d.date) : null,
      amount: d.amount,
      currency: d.currency,
      status: d.status,
      note: d.note ?? null,
    },
  });

  return NextResponse.json({ id: cost.id }, { status: 201 });
}
