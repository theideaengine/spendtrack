import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUserId } from "@/lib/auth";
import { logError, requestIdOf } from "@/lib/logger";
import { mainCurrency, storedInMain } from "@/lib/currency";
import { loadMainCurrency } from "@/lib/fx";
import { parseRequest, CategoryUpdateSchema, badId } from "@/lib/validators";
import { tr } from "@/lib/i18n";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireUserId();
  if (!userId) {
    return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  }
  const { id } = await params;

  const invalid = badId(id);
  if (invalid) return invalid;
  const existing = await prisma.category.findFirst({ where: { id, userId } });
  if (!existing) {
    return NextResponse.json({ error: tr("Not found") }, { status: 404 });
  }

  const parsed = await parseRequest(CategoryUpdateSchema, request);
  if (!parsed.success) return parsed.response;
  const d = parsed.data;

  if (d.name && d.name !== existing.name) {
    const dupe = await prisma.category.findFirst({
      where: { userId, name: d.name, id: { not: id } },
      select: { id: true },
    });
    if (dupe) {
      return NextResponse.json(
        { error: tr("A category with that name already exists") },
        { status: 409 },
      );
    }
  }

  await loadMainCurrency();
  // A budget that comes back as it was shown is left as typed, so saving a new colour does not freeze today's rate.
  const newBudget =
    d.monthlyBudget !== undefined &&
    (d.monthlyBudget === null || d.monthlyBudget !== storedInMain(existing.monthlyBudget, existing.budgetCurrency));

  // Scoped by userId as well as id: the ownership lookup above is a separate
  // query, so the write carries the same guard rather than trusting it.
  try {
    const updated = await prisma.category.updateMany({
      where: { id, userId },
      data: {
        ...(d.name !== undefined && { name: d.name }),
        ...(d.group !== undefined && { group: d.group }),
        ...(d.color !== undefined && { color: d.color }),
        ...(d.icon !== undefined && { icon: d.icon }),
        ...(newBudget && { monthlyBudget: d.monthlyBudget, budgetCurrency: mainCurrency() }),
        ...(d.excludeFromTotals !== undefined && {
          excludeFromTotals: d.excludeFromTotals,
        }),
        ...(d.isArchived !== undefined && { isArchived: d.isArchived }),
        ...(d.sortOrder !== undefined && { sortOrder: d.sortOrder }),
      },
    });
    if (updated.count === 0) {
      return NextResponse.json({ error: tr("Not found") }, { status: 404 });
    }
  } catch (err) {
    logError("category update failed", { route: "/api/categories/[id]", userId, requestId: requestIdOf(request), err });
    return NextResponse.json({ error: tr("Internal server error") }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await requireUserId();
  if (!userId) {
    return NextResponse.json({ error: tr("Unauthorized") }, { status: 401 });
  }
  const { id } = await params;

  const invalid = badId(id);
  if (invalid) return invalid;
  // Transactions keep their history (categoryId -> null via SetNull). For a category flagged
  // "excluded from totals" (Transfers, Fixed asset, Property sale) that is NOT harmless: the
  // rows become uncategorised and start counting as ordinary spend and income — the whole
  // an amount of Transfers would land in Private spending. Archive it instead.
  const target = await prisma.category.findFirst({ where: { id, userId }, select: { excludeFromTotals: true } });
  if (target?.excludeFromTotals) {
    const rows = await prisma.transaction.count({ where: { categoryId: id, userId } });
    if (rows > 0) {
      return NextResponse.json(
        { error: tr("This category is excluded from totals and holds {rows} transaction(s). Deleting it would count them as spending or income. Archive it instead.", { rows }) },
        { status: 409 },
      );
    }
  }
  let result: { count: number };
  try {
    result = await prisma.category.deleteMany({ where: { id, userId } });
  } catch (err) {
    logError("category delete failed", { route: "/api/categories/[id]", userId, requestId: requestIdOf(request), err });
    return NextResponse.json({ error: tr("Internal server error") }, { status: 500 });
  }
  if (result.count === 0) {
    return NextResponse.json({ error: tr("Not found") }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
