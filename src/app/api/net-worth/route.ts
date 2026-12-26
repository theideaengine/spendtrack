import { NextResponse } from "next/server";
import { requireUserId } from "@/lib/auth";
import { logError, requestIdOf } from "@/lib/logger";
import { computeNetWorthFor, listSnapshots } from "@/lib/net-worth-data";
import { tr } from "@/lib/i18n";

/** GET — net worth as of today + every stored monthly snapshot. Writes nothing. */
export async function GET(request?: Request) {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  try {
    const today = new Date().toISOString().slice(0, 10);
    const [current, snapshots] = await Promise.all([computeNetWorthFor(userId, today), listSnapshots(userId)]);
    return NextResponse.json({ current, snapshots });
  } catch (err) {
    logError("net worth load failed", { route: "/api/net-worth", userId, requestId: requestIdOf(request), err });
    return NextResponse.json({ error: tr("Internal server error") }, { status: 500 });
  }
}
