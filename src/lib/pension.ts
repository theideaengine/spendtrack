// Retirement projection maths.
//
// A career in several countries earns a partial state pension in each. The
// insurance periods can count towards each country's qualifying threshold,
// then each country pays pro-rata on its own years. The practical
// consequence modelled here: the pensions do NOT all start at the same age, so
// retiring early leaves a self-funded gap that shrinks as each one switches on.
//
// Everything is computed in TODAY's money. `realReturn` is the return net of
// inflation, so no separate inflation term is needed.

export interface Entitlement {
  id: string;
  country: string;
  provider: string;
  monthlyAmount: number; // as printed on the statement
  currency: string;
  upliftPct: number | null; // brings the printed figure to today's money
  pensionAge: number;
}

/** Statement figure brought to today's money and converted to EUR. */
export function monthlyToday(e: Entitlement, toEur: (n: number, ccy: string) => number): number {
  const uplifted = e.monthlyAmount * (1 + (e.upliftPct ?? 0) / 100);
  return toEur(uplifted, e.currency);
}

/** Combined monthly pension income once you have reached `age`. */
export function incomeAtAge(
  age: number,
  entitlements: Entitlement[],
  toEur: (n: number, ccy: string) => number,
): number {
  return entitlements
    .filter((e) => age >= e.pensionAge)
    .reduce((sum, e) => sum + monthlyToday(e, toEur), 0);
}

/** Distinct ages at which income steps up, ascending. */
export function stepAges(entitlements: Entitlement[]): number[] {
  return [...new Set(entitlements.map((e) => e.pensionAge))].sort((a, b) => a - b);
}

export interface ProjectionRow {
  retireAge: number;
  yearsUnfunded: number; // years before the FIRST pension starts
  pensionAtFirstStep: number; // monthly, once the first pension switches on
  pensionAtLastStep: number; // monthly, once all of them have
  capitalNeeded: number;
}

/**
 * Capital required at `retireAge` to fund `monthlyBurn` through to `lifeTo`,
 * net of whatever state pension is in payment each year.
 *
 * Worked backwards year by year and discounted at the real return, which is the
 * same thing as a declining-balance drawdown but avoids iterating to a solution.
 */
export function capitalNeeded(
  retireAge: number,
  monthlyBurn: number,
  realReturn: number,
  lifeTo: number,
  entitlements: Entitlement[],
  toEur: (n: number, ccy: string) => number,
): number {
  let cap = 0;
  for (let age = lifeTo; age > retireAge; age--) {
    const net = (monthlyBurn - incomeAtAge(age, entitlements, toEur)) * 12;
    // A later surplus cannot be spent before it is paid, so it never counts for an earlier year.
    cap = Math.max(0, (cap + net) / (1 + realReturn));
  }
  return cap;
}

export function project(
  retireAges: number[],
  monthlyBurn: number,
  realReturn: number,
  lifeTo: number,
  entitlements: Entitlement[],
  toEur: (n: number, ccy: string) => number,
): ProjectionRow[] {
  const steps = stepAges(entitlements);
  const first = steps[0] ?? lifeTo;
  const last = steps[steps.length - 1] ?? lifeTo;
  return retireAges.map((retireAge) => ({
    retireAge,
    yearsUnfunded: Math.max(0, first - retireAge),
    pensionAtFirstStep: incomeAtAge(first, entitlements, toEur),
    pensionAtLastStep: incomeAtAge(last, entitlements, toEur),
    capitalNeeded: capitalNeeded(retireAge, monthlyBurn, realReturn, lifeTo, entitlements, toEur),
  }));
}

/**
 * Level annual saving needed to close the gap between capital you have now
 * (grown at the real return) and the capital the projection says you need.
 * Returns null when the target is already covered.
 */
export function annualSavingNeeded(
  yearsToRetire: number,
  startCapital: number,
  target: number,
  realReturn: number,
): number | null {
  if (yearsToRetire <= 0) return null;
  const grown = startCapital * Math.pow(1 + realReturn, yearsToRetire);
  const gap = target - grown;
  if (gap <= 0) return null;
  let annuityFactor = 0;
  for (let i = 0; i < yearsToRetire; i++) annuityFactor += Math.pow(1 + realReturn, yearsToRetire - i - 1);
  return gap / annuityFactor;
}

export function ageInYear(birthYear: number, year: number): number {
  return year - birthYear;
}

export function yearAtAge(birthYear: number, age: number): number {
  return birthYear + age;
}
