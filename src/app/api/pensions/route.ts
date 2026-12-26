import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { parseRequest, PensionCreateSchema } from "@/lib/validators";
import { logError, requestIdOf } from "@/lib/logger";
import { tr } from "@/lib/i18n";

const toDate = (s: string | null | undefined) => (s ? new Date(s) : null);

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });

  const rows = await prisma.pensionEntitlement.findMany({
    where: { userId: session.userId },
    orderBy: [{ pensionAge: "asc" }, { country: "asc" }],
  });
  return NextResponse.json({ data: rows });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });

  const parsed = await parseRequest(PensionCreateSchema, req);
  if (!parsed.success) return parsed.response;
  const b = parsed.data;

  try {
    const row = await prisma.pensionEntitlement.create({
      data: {
        userId: session.userId,
        country: b.country.toUpperCase(),
        provider: b.provider,
        reference: b.reference ?? null,
        periodFrom: toDate(b.periodFrom),
        periodTo: toDate(b.periodTo),
        yearsCounted: b.yearsCounted ?? null,
        monthlyAmount: b.monthlyAmount,
        currency: b.currency,
        valuedAt: toDate(b.valuedAt),
        upliftPct: b.upliftPct ?? null,
        pensionAge: b.pensionAge,
        startDate: toDate(b.startDate),
        status: b.status,
        sourceDoc: b.sourceDoc ?? null,
        note: b.note ?? null,
      },
    });
    return NextResponse.json({ data: row }, { status: 201 });
  } catch (err) {
    logError("pension create failed", { route: "/api/pensions", userId: session.userId, requestId: requestIdOf(req), err });
    return NextResponse.json({ error: tr("Internal server error") }, { status: 500 });
  }
}
