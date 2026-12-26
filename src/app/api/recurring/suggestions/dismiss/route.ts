import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { logError, requestIdOf } from "@/lib/logger";
import { parseRequest, RecurringDismissSchema } from "@/lib/validators";
import { tr } from "@/lib/i18n";

/** POST { key } — never suggest this group again. Idempotent. */
export async function POST(request: NextRequest) {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  const parsed = await parseRequest(RecurringDismissSchema, request);
  if (!parsed.success) return parsed.response;
  try {
    await prisma.recurringDismissal.upsert({
      where: { userId_key: { userId, key: parsed.data.key } },
      create: { userId, key: parsed.data.key },
      update: {},
    });
  } catch (err) {
    logError("recurring dismiss failed", { route: "/api/recurring/suggestions/dismiss", userId, requestId: requestIdOf(request), err });
    return NextResponse.json({ error: tr("Internal server error") }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
