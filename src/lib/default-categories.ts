import type { Prisma } from "@prisma/client";
import { tr, mark } from "./i18n";

type Group = "INCOME" | "NEEDS" | "WANTS" | "SAVINGS";

/** Is this the default category `slug`? By its key, whatever it is called; a category made by hand, by its name. */
export function isDefaultCategory(c: { name: string; defaultKey?: string | null }, slug: string, names: string[]): boolean {
  return c.defaultKey === slug || (!c.defaultKey && names.includes(c.name));
}

export interface DefaultCategory {
  slug: string;
  name: string;
  group: Group;
  color: string;
  /** Moves between own accounts: not income, not spending. */
  excludeFromTotals?: boolean;
}

/** What a new user starts with, stored in the language of that moment. No budgets and no transactions. */
export const DEFAULT_CATEGORIES: DefaultCategory[] = mark([
  { slug: "salary", name: "Salary", group: "INCOME", color: "#34d399" },
  { slug: "rent", name: "Rent", group: "NEEDS", color: "#6ee0c4" },
  { slug: "groceries", name: "Groceries", group: "NEEDS", color: "#06b6d4" },
  { slug: "utilities", name: "Utilities", group: "NEEDS", color: "#3b82f6" },
  { slug: "transport", name: "Transport", group: "NEEDS", color: "#a78bfa" },
  { slug: "health", name: "Health", group: "NEEDS", color: "#14b8a6" },
  { slug: "dining", name: "Dining Out", group: "WANTS", color: "#f59e0b" },
  { slug: "entertainment", name: "Entertainment", group: "WANTS", color: "#ec4899" },
  { slug: "shopping", name: "Shopping", group: "WANTS", color: "#ffa88c" },
  { slug: "subscriptions", name: "Subscriptions", group: "WANTS", color: "#7c3aed" },
  { slug: "travel", name: "Travel", group: "WANTS", color: "#8fc3e6" },
  { slug: "savings", name: "Savings", group: "SAVINGS", color: "#6ee0c4" },
  { slug: "transfers", name: "Transfers", group: "SAVINGS", color: "#94a3b8", excludeFromTotals: true },
]);

/** Creates the default categories for a user and returns slug → id. */
export async function createDefaultCategories(
  tx: Prisma.TransactionClient,
  userId: string,
  budgets: Record<string, number> = {},
): Promise<Record<string, string>> {
  const ids: Record<string, string> = {};
  for (const [i, c] of DEFAULT_CATEGORIES.entries()) {
    const row = await tx.category.create({
      data: {
        userId, name: tr(c.name), defaultKey: c.slug, group: c.group, color: c.color, sortOrder: i,
        excludeFromTotals: c.excludeFromTotals ?? false, monthlyBudget: budgets[c.slug] ?? null,
      },
      select: { id: true },
    });
    ids[c.slug] = row.id;
  }
  return ids;
}
