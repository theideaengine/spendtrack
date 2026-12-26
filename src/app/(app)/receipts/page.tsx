import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getReceiptRows } from "@/lib/money-data";
import { ReceiptsClient } from "@/components/ReceiptsClient";
import { tr } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function ReceiptsPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  const sp = await searchParams;
  const thisYear = new Date().getUTCFullYear();
  const year = sp.year && /^\d{4}$/.test(sp.year) ? Number(sp.year) : thisYear;
  const data = await getReceiptRows(session.userId, new Date(Date.UTC(year, 0, 1)));
  // Only rows of the chosen year: the loader's `from` is a lower bound.
  const rows = data.rows.filter((r) => !r.date || r.date < `${year + 1}-01-01`);

  return (
    <div className="max-w-6xl">
      <div className="mb-6">
        <h1 className="mb-1">{tr("Missing receipts")}</h1>
        <p className="text-ink-soft text-sm max-w-prose">
          {tr("Business costs without a receipt: every expense on your business accounts (own transfers left out) and cost lines on work trips. A reference, a link on the trip line or an attached file counts as a receipt.")}
        </p>
      </div>
      <ReceiptsClient rows={rows} year={year} thisYear={thisYear} />
    </div>
  );
}
