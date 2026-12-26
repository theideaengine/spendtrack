import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { dec } from "@/lib/utils";
import { SaleClient, type SaleFull } from "@/components/SaleClient";
import { tr } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function SalePage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const sales = await prisma.sale.findMany({
    where: { userId: session.userId },
    orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
    include: {
      costs: { orderBy: [{ date: "asc" }, { createdAt: "asc" }] },
    },
  });

  const data: SaleFull[] = sales.map((s) => ({
    id: s.id,
    name: s.name,
    property: s.property,
    buyer: s.buyer,
    entity: s.entity,
    price: s.price != null ? dec(s.price) : null,
    currency: s.currency,
    startDate: s.startDate ? s.startDate.toISOString().slice(0, 10) : null,
    completionDate: s.completionDate
      ? s.completionDate.toISOString().slice(0, 10)
      : null,
    status: s.status,
    note: s.note,
    costs: s.costs.map((c) => ({
      id: c.id,
      saleId: c.saleId,
      kind: c.kind,
      direction: c.direction,
      paidBy: c.paidBy,
      label: c.label,
      date: c.date ? c.date.toISOString().slice(0, 10) : null,
      amount: dec(c.amount),
      currency: c.currency,
      status: c.status,
      note: c.note,
      receiptUrl: c.receiptUrl,
    })),
  }));

  return (
    <div className="max-w-5xl">
      <div className="mb-6">
        <h1 className="mb-1">{tr("Property sale")}</h1>
        <p className="text-ink-soft text-sm max-w-prose">
          {tr("Every money flow around a property deal: proceeds in, costs out, and what you still owe whoever paid costs for you. Kept apart from your spending totals.")}
        </p>
      </div>
      <SaleClient sales={data} />
    </div>
  );
}
