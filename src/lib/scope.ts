// An account is private (company = null) or belongs to a business, which has the name the user gave it on /accounts.
export type Scope = "all" | "personal" | "business" | `company:${string}`;

/** Budgets are household caps: they say nothing about business spending, alone or mixed in. */
export function budgetsApply(scope: Scope, companies: string[]): boolean {
  return scope === "personal" || companies.length === 0;
}

/** Does an account (its `company`) belong to the scope? One rule for queries and for lists in memory. */
export function inScope(company: string | null | undefined, scope: Scope): boolean {
  if (scope === "all") return true;
  if (scope === "personal") return !company;
  if (scope === "business") return !!company;
  return company === scope.slice("company:".length);
}
