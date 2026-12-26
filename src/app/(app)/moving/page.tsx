import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { dec } from "@/lib/utils";
import { MovingClient, type MoveFull } from "@/components/MovingClient";
import { tr } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function MovingPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const moves = await prisma.move.findMany({
    where: { userId: session.userId },
    orderBy: [{ moveDate: "desc" }, { createdAt: "desc" }],
    include: {
      costs: { orderBy: [{ date: "asc" }, { createdAt: "asc" }] },
    },
  });

  const data: MoveFull[] = moves.map((m) => ({
    id: m.id,
    name: m.name,
    fromAddress: m.fromAddress,
    toAddress: m.toAddress,
    moveDate: m.moveDate ? m.moveDate.toISOString().slice(0, 10) : null,
    oldLeaseEnd: m.oldLeaseEnd ? m.oldLeaseEnd.toISOString().slice(0, 10) : null,
    status: m.status,
    note: m.note,
    costs: m.costs.map((c) => ({
      id: c.id,
      moveId: c.moveId,
      kind: c.kind,
      label: c.label,
      date: c.date ? c.date.toISOString().slice(0, 10) : null,
      amount: dec(c.amount),
      currency: c.currency,
      status: c.status,
      note: c.note,
    })),
  }));

  // Passed down so the days-to-move countdown can't hydrate differently.
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="max-w-5xl">
      <div className="mb-6">
        <h1 className="mb-1">{tr("Moving house")}</h1>
        <p className="text-ink-soft text-sm max-w-prose">
          {tr("One-off costs around a move: the mover, overlapping rent, the new deposit, connections. They are estimates until paid and are kept apart from your spending totals.")}
        </p>
      </div>
      <MovingClient moves={data} today={today} />
    </div>
  );
}
