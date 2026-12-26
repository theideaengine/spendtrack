import { NextRequest, NextResponse } from "next/server";
import { requireUserId } from "@/lib/auth";
import { logError, requestIdOf } from "@/lib/logger";
import { parseRequest, FxUpdateSchema } from "@/lib/validators";
import { backfillFrom } from "@/lib/ecb";
import { fetchAndSaveEcb, oldestTransactionDay } from "@/lib/fx";
import { tr } from "@/lib/i18n";

/**
 * Pull the ECB euro reference rates into `fx_rates` on demand. `mode: "daily"` =
 * today's fixing, `"hist90"` = the last ~90 days, `"full"` = every day since the oldest
 * transaction. Authenticated like every
 * other write: it is an outbound call plus a DB write, not a public endpoint.
 * If the container has no outbound network, run `npm run fx:update` on the host.
 */
export async function POST(request: NextRequest) {
  const userId = await requireUserId();
  if (!userId) {
    return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  }
  const parsed = await parseRequest(FxUpdateSchema, request);
  if (!parsed.success) return parsed.response;

  try {
    const { mode } = parsed.data;
    const since = mode === "full" ? backfillFrom(await oldestTransactionDay(), null) : null;
    const result = await fetchAndSaveEcb(mode === "full" && !since ? "hist90" : mode, since ?? undefined);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    logError("ECB fx update failed", { route: "/api/fx/update", userId, requestId: requestIdOf(request), err });
    return NextResponse.json(
      { error: tr("Could not fetch the ECB rates. Run `npm run fx:update` on the host instead") },
      { status: 502 },
    );
  }
}
