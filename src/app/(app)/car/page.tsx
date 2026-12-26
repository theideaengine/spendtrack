import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { dec } from "@/lib/utils";
import { CarClient, type VehicleFull } from "@/components/CarClient";
import { tr } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function CarPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  // A vehicle has no cost lines. Its outgoings are the REAL transaction rows
  // tagged with `vehicleId`, loaded here exactly as the holidays page loads its
  // tagged charges: the rows are already counted once in every spending total,
  // and reading them back only labels them. There is no second copy of the
  // money anywhere, or the purchase would count twice.
  const vehicles = await prisma.vehicle.findMany({
    where: { userId: session.userId },
    orderBy: [{ purchaseDate: "desc" }, { createdAt: "desc" }],
    include: {
      transactions: {
        orderBy: [{ date: "desc" }],
        select: {
          id: true,
          merchant: true,
          date: true,
          amount: true,
          currency: true,
          type: true,
          account: { select: { name: true } },
          category: { select: { name: true, excludeFromTotals: true } },
        },
      },
    },
  });

  const data: VehicleFull[] = vehicles.map((v) => ({
    id: v.id,
    name: v.name,
    make: v.make,
    model: v.model,
    year: v.year,
    registration: v.registration,
    owner: v.owner,
    seller: v.seller,
    purchaseDate: v.purchaseDate
      ? v.purchaseDate.toISOString().slice(0, 10)
      : null,
    purchasePrice: v.purchasePrice != null ? dec(v.purchasePrice) : null,
    currency: v.currency,
    insurer: v.insurer,
    policyRef: v.policyRef,
    insuranceUntil: v.insuranceUntil
      ? v.insuranceUntil.toISOString().slice(0, 10)
      : null,
    roadTaxUntil: v.roadTaxUntil
      ? v.roadTaxUntil.toISOString().slice(0, 10)
      : null,
    mot: v.mot ? v.mot.toISOString().slice(0, 10) : null,
    status: v.status,
    soldDate: v.soldDate ? v.soldDate.toISOString().slice(0, 10) : null,
    soldPrice: v.soldPrice != null ? dec(v.soldPrice) : null,
    note: v.note,
    charges: v.transactions.map((t) => ({
      id: t.id,
      merchant: t.merchant,
      date: t.date.toISOString().slice(0, 10),
      amount: dec(t.amount),
      currency: t.currency,
      type: t.type,
      account: t.account?.name ?? null,
      category: t.category?.name ?? null,
      // The purchase sits in a category flagged out of the app's spending
      // totals. That flag — not a merchant guess — is what splits the capital
      // cost from the running costs on this page.
      capitalised: t.category?.excludeFromTotals ?? false,
    })),
  }));

  // Sent as a string so "months owned" and the renewal countdowns render the
  // same on the server and on the client.
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="max-w-5xl">
      <div className="mb-6">
        <h1 className="mb-1">{tr("Car")}</h1>
        <p className="text-ink-soft text-sm max-w-prose">
          {tr("What the car costs: buying it, insurance, repairs, parking and fuel. Link the real charges; they still count once in your normal spending.")}
        </p>
      </div>
      <CarClient vehicles={data} today={today} />
    </div>
  );
}
