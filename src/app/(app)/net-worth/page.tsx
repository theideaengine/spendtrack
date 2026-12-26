import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { dec } from "@/lib/utils";
import { computeNetWorthFor, ensureLastCompleteSnapshot, listSnapshots } from "@/lib/net-worth-data";
import { NetWorthClient } from "@/components/NetWorthClient";
import { tr } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function NetWorthPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const userId = session.userId;
  const now = new Date();
  const today = now.toISOString().slice(0, 10);

  // The last complete month is snapshotted the first time the page opens after it
  // ends. A failure here must not take the page down — the live figure still shows.
  try {
    await ensureLastCompleteSnapshot(userId, now);
  } catch (err) {
    logError("net worth auto-snapshot failed", { route: "/net-worth", userId, err });
  }

  const [current, snapshots, items, vehicles] = await Promise.all([
    computeNetWorthFor(userId, today, now),
    listSnapshots(userId),
    prisma.netWorthItem.findMany({ where: { userId }, orderBy: [{ kind: "asc" }, { name: "asc" }] }),
    prisma.vehicle.findMany({ where: { userId }, select: { id: true, name: true } }),
  ]);

  return (
    <div className="max-w-5xl">
      <div className="mb-6">
        <h1 className="mb-1">{tr("Net worth")}</h1>
        <p className="text-ink-soft text-sm max-w-prose">
          {tr("What you have minus what you owe: the latest balance of every account, plus your car and other things, minus cards and debts. One figure is kept per month.")}
        </p>
      </div>
      <NetWorthClient
        today={today}
        current={current}
        snapshots={snapshots}
        vehicles={vehicles}
        items={items.map((i) => ({
          id: i.id,
          kind: i.kind,
          name: i.name,
          amount: dec(i.amount),
          currency: i.currency,
          asOf: i.asOf.toISOString().slice(0, 10),
          vehicleId: i.vehicleId,
          note: i.note,
        }))}
      />
    </div>
  );
}
