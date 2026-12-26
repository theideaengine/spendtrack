import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { mainCurrency, toMain } from "@/lib/currency";
import { ensureFxRates } from "@/lib/fx";
import { dec } from "@/lib/utils";
import { AccountsClient, type AccountFull } from "@/components/AccountsClient";
import { getBalanceRows } from "@/lib/money-data";
import { tr, trx } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function AccountsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const userId = session.userId;
  await ensureFxRates();

  const [accounts, txns, balanceRows] = await Promise.all([
    prisma.account.findMany({
      where: { userId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    }),
    prisma.transaction.findMany({
      where: { userId, accountId: { not: null } },
      select: { id: true, accountId: true, amount: true, currency: true, type: true, date: true },
    }),
    getBalanceRows(userId),
  ]);
  // The real balance as the bank prints it.
  const bal = new Map(balanceRows.map((b) => [b.accountId, b]));

  const stats = new Map<
    string,
    { balanceEur: number; count: number; lastDate: Date | null }
  >();
  for (const t of txns) {
    if (!t.accountId) continue;
    const s =
      stats.get(t.accountId) ?? { balanceEur: 0, count: 0, lastDate: null };
    const eur = toMain(dec(t.amount), t.currency, t.date);
    s.balanceEur += t.type === "INCOME" ? eur : -eur;
    s.count += 1;
    // Hand-entered placeholders (txn-*) stand in for charges the next statement will
    // bring — they are not the data's edge, so they never set "last".
    if (!t.id.startsWith("txn-") && (!s.lastDate || t.date > s.lastDate)) s.lastDate = t.date;
    stats.set(t.accountId, s);
  }

  const data: AccountFull[] = accounts.map((a) => {
    const s = stats.get(a.id);
    return {
      id: a.id,
      name: a.name,
      institution: a.institution,
      type: a.type,
      company: a.company,
      currency: a.currency,
      color: a.color,
      isArchived: a.isArchived,
      balanceEur: s?.balanceEur ?? 0,
      realEur: bal.get(a.id)?.eur ?? null,
      realAsOf: bal.get(a.id)?.asOf ?? null,
      count: s?.count ?? 0,
      lastDate: s?.lastDate ? s.lastDate.toISOString() : null,
    };
  });

  return (
    <div className="max-w-6xl">
      <div className="mb-6">
        <h1 className="mb-1">{tr("Accounts")}</h1>
        <p className="text-ink-soft text-sm max-w-prose">
          {trx("Your accounts and the balance from each latest statement, in {mainCurrency}.", { mainCurrency: mainCurrency() })}
        </p>
      </div>
      <AccountsClient accounts={data} />
    </div>
  );
}
