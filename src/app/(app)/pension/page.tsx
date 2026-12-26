import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { dec } from "@/lib/utils";
import { PensionClient, type PensionRow } from "@/components/PensionClient";
import { tr } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function PensionPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const rows = await prisma.pensionEntitlement.findMany({
    where: { userId: session.userId },
    orderBy: [{ pensionAge: "asc" }, { country: "asc" }],
  });

  const data: PensionRow[] = rows.map((r) => ({
    id: r.id,
    country: r.country,
    provider: r.provider,
    reference: r.reference,
    periodFrom: r.periodFrom ? r.periodFrom.toISOString().slice(0, 10) : null,
    periodTo: r.periodTo ? r.periodTo.toISOString().slice(0, 10) : null,
    yearsCounted: r.yearsCounted != null ? dec(r.yearsCounted) : null,
    monthlyAmount: dec(r.monthlyAmount),
    currency: r.currency,
    valuedAt: r.valuedAt ? r.valuedAt.toISOString().slice(0, 10) : null,
    upliftPct: r.upliftPct != null ? dec(r.upliftPct) : null,
    pensionAge: r.pensionAge,
    startDate: r.startDate ? r.startDate.toISOString().slice(0, 10) : null,
    status: r.status,
    sourceDoc: r.sourceDoc,
    note: r.note,
  }));

  return (
    <div className="max-w-5xl">
      <div className="mb-6">
        <h1 className="mb-1">{tr("Pension")}</h1>
        <p className="text-ink-soft text-sm max-w-prose">
          {tr("Each country you worked in pays its own part, often from a different age. Add what you are entitled to and see what you still have to save for the years before.")}
        </p>
      </div>
      <PensionClient rows={data} />
    </div>
  );
}
