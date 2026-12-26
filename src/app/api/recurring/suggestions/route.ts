import { NextResponse } from "next/server";
import { requireUserId } from "@/lib/auth";
import { logError, requestIdOf } from "@/lib/logger";
import { loadSuggestions } from "@/lib/recurring-suggest";
import { tr } from "@/lib/i18n";

/** GET — repeating charges that are not a recurring rule yet. Writes nothing. */
export async function GET(request?: Request) {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  try {
    const suggestions = await loadSuggestions(userId);
    return NextResponse.json({ suggestions });
  } catch (err) {
    logError("recurring suggestions failed", { route: "/api/recurring/suggestions", userId, requestId: requestIdOf(request), err });
    return NextResponse.json({ error: tr("Internal server error") }, { status: 500 });
  }
}
