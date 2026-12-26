import { redirect } from "next/navigation";
import { SettingsClient } from "@/components/SettingsClient";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { tr } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { modules: true, mainCurrency: true } });
  return (
    <div className="max-w-5xl">
      <h1 className="mb-1">{tr("Settings")}</h1>
      <p className="text-ink-soft text-sm max-w-prose mb-6">{tr("Choose your language and main currency, and switch on the pages you need. Switched-on pages appear in the menu. Switching one off hides it and deletes nothing.")}</p>
      <SettingsClient modules={user?.modules ?? []} mainCurrency={user?.mainCurrency ?? "EUR"} />
    </div>
  );
}
