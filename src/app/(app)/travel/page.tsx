import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { dec } from "@/lib/utils";
import { TravelClient, type TripFull } from "@/components/TravelClient";
import { tr } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function TravelPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  // Holidays live on /holidays off the same tables — without the kind filter
  // they'd show up here too, inside the reimbursable-vs-yours framing.
  const trips = await prisma.trip.findMany({
    where: { userId: session.userId, kind: "WORK" },
    orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
    include: {
      costs: { orderBy: [{ date: "asc" }, { createdAt: "asc" }] },
    },
  });

  const data: TripFull[] = trips.map((t) => ({
    id: t.id,
    name: t.name,
    origin: t.origin,
    destination: t.destination,
    purpose: t.purpose,
    startDate: t.startDate ? t.startDate.toISOString().slice(0, 10) : null,
    endDate: t.endDate ? t.endDate.toISOString().slice(0, 10) : null,
    status: t.status,
    note: t.note,
    costs: t.costs.map((c) => ({
      id: c.id,
      tripId: c.tripId,
      kind: c.kind,
      label: c.label,
      date: c.date ? c.date.toISOString().slice(0, 10) : null,
      amount: dec(c.amount),
      currency: c.currency,
      reimbursable: c.reimbursable,
      status: c.status,
      note: c.note,
      receiptUrl: c.receiptUrl,
    })),
  }));

  return (
    <div className="max-w-5xl">
      <div className="mb-6">
        <h1 className="mb-1">{tr("Work trips")}</h1>
        <p className="text-ink-soft text-sm max-w-prose">
          {tr("What each work trip cost and how much of it is reimbursable. Trips are kept apart from your spending totals.")}
        </p>
      </div>
      <TravelClient trips={data} />
    </div>
  );
}
