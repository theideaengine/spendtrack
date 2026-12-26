import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { parseRequest, MoveCreateSchema } from "@/lib/validators";
import { tr } from "@/lib/i18n";

export async function POST(request: NextRequest) {
  const userId = await requireUserId();
  if (!userId) {
    return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  }

  const parsed = await parseRequest(MoveCreateSchema, request);
  if (!parsed.success) return parsed.response;
  const d = parsed.data;

  const move = await prisma.move.create({
    data: {
      userId,
      name: d.name,
      fromAddress: d.fromAddress ?? null,
      toAddress: d.toAddress ?? null,
      moveDate: d.moveDate ? new Date(d.moveDate) : null,
      oldLeaseEnd: d.oldLeaseEnd ? new Date(d.oldLeaseEnd) : null,
      status: d.status,
      note: d.note ?? null,
    },
  });

  return NextResponse.json({ id: move.id }, { status: 201 });
}
