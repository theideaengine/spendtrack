import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

/** A goal on an account: the account must be the caller's own. Null = fine; otherwise the 400. */
export async function checkGoalAccount(userId: string, accountId: string | null): Promise<NextResponse | null> {
  if (!accountId) return NextResponse.json({ error: "An account goal needs an account" }, { status: 400 });
  const acct = await prisma.account.findFirst({ where: { id: accountId, userId }, select: { id: true } });
  return acct ? null : NextResponse.json({ error: "Unknown account" }, { status: 400 });
}
