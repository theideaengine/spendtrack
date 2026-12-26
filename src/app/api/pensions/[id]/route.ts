import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { parseRequest, PensionUpdateSchema, badId } from "@/lib/validators";
import { logError, requestIdOf } from "@/lib/logger";
import { tr } from "@/lib/i18n";

// Every read AND write scopes by userId as well as id — an id-only lookup would
// let any logged-in user read or mutate another user's pension record.
const DATE_KEYS = ["periodFrom", "periodTo", "valuedAt", "startDate"] as const;

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  const { id } = await ctx.params;

  const invalid = badId(id);
  if (invalid) return invalid;
  const parsed = await parseRequest(PensionUpdateSchema, req);
  if (!parsed.success) return parsed.response;

  const { periodFrom, periodTo, valuedAt, startDate, country, ...rest } = parsed.data;
  const dates = { periodFrom, periodTo, valuedAt, startDate };
  const data: Record<string, unknown> = { ...rest };
  if (country !== undefined) data.country = country.toUpperCase();
  for (const k of DATE_KEYS)
    if (dates[k] !== undefined) data[k] = dates[k] ? new Date(dates[k]) : null;

  try {
    const { count } = await prisma.pensionEntitlement.updateMany({
      where: { id, userId: session.userId },
      data,
    });
    if (count === 0) return NextResponse.json({ error: tr("Not found") }, { status: 404 });
    const row = await prisma.pensionEntitlement.findFirst({
      where: { id, userId: session.userId },
    });
    return NextResponse.json({ data: row });
  } catch (err) {
    logError("pension update failed", { route: "/api/pensions/[id]", userId: session.userId, requestId: requestIdOf(req), err });
    return NextResponse.json({ error: tr("Internal server error") }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  const { id } = await ctx.params;

  const invalid = badId(id);
  if (invalid) return invalid;
  try {
    const { count } = await prisma.pensionEntitlement.deleteMany({
      where: { id, userId: session.userId },
    });
    if (count === 0) return NextResponse.json({ error: tr("Not found") }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    logError("pension delete failed", { route: "/api/pensions/[id]", userId: session.userId, requestId: requestIdOf(req), err });
    return NextResponse.json({ error: tr("Internal server error") }, { status: 500 });
  }
}
