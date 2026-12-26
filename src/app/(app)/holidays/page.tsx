import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { storedInMain } from "@/lib/currency";
import { ensureFxRates } from "@/lib/fx";
import { dec } from "@/lib/utils";
import { HolidaysClient, type HolidayFull } from "@/components/HolidaysClient";
import { tr } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function HolidaysPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  // Holidays and work travel share the Trip/TripCost tables and are split by
  // `kind` — /travel asks "what is still to be paid back", this page asks "what is
  // this costing us". Never drop the kind filter or the two views merge.
  //
  // `transactions` are the REAL charges tagged to the trip. They are already
  // counted in every spending total; loading them here only labels them, so
  // planned and charged can be shown side by side without adding up to twice
  // the money.
  await ensureFxRates();
  const trips = await prisma.trip.findMany({
    where: { userId: session.userId, kind: "HOLIDAY" },
    orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
    include: {
      costs: { orderBy: [{ date: "asc" }, { createdAt: "asc" }] },
      transactions: {
        orderBy: [{ date: "desc" }],
        select: {
          id: true,
          merchant: true,
          date: true,
          accrualDate: true,
          amount: true,
          currency: true,
          type: true,
          account: { select: { name: true } },
          category: { select: { name: true } },
        },
      },
    },
  });

  const data: HolidayFull[] = trips.map((t) => ({
    id: t.id,
    name: t.name,
    origin: t.origin,
    destination: t.destination,
    startDate: t.startDate ? t.startDate.toISOString().slice(0, 10) : null,
    endDate: t.endDate ? t.endDate.toISOString().slice(0, 10) : null,
    datesTentative: t.datesTentative,
    travellers: t.travellers,
    budget: storedInMain(t.budget, t.budgetCurrency),
    bookingUrl: t.bookingUrl,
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
      status: c.status,
      note: c.note,
      receiptUrl: c.receiptUrl,
    })),
    charges: t.transactions.map((x) => ({
      id: x.id,
      merchant: x.merchant,
      date: x.date.toISOString().slice(0, 10),
      accrualDate: x.accrualDate
        ? x.accrualDate.toISOString().slice(0, 10)
        : null,
      amount: dec(x.amount),
      currency: x.currency,
      type: x.type,
      account: x.account?.name ?? null,
      category: x.category?.name ?? null,
    })),
  }));

  // Sent down as a string so the "days until" countdown renders identically on
  // the server and on the client.
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="max-w-5xl">
      <div className="mb-6">
        <h1 className="mb-1">{tr("Holidays")}</h1>
        <p className="text-ink-soft text-sm max-w-prose">
          {tr("Trips you take for yourself: what they cost, what was charged, and each person's share. Dates can stay tentative. Link the real card charges and they stay counted once, in your normal spending.")}
        </p>
      </div>
      <HolidaysClient holidays={data} today={today} />
    </div>
  );
}
