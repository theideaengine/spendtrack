"use client";

import { seedDailyRates, setMainCurrency, type DailyRate } from "@/lib/currency";

/**
 * Hands the main currency to the browser before anything below it renders, so `formatMoney` and `toMain` there match
 * the server. `rates` = the newest fixings: the pages that convert in the browser use the same ECB rates as the server.
 */
export function MainCurrencyProvider({ code, rates, children }: { code: string; rates: DailyRate[]; children: React.ReactNode }) {
  setMainCurrency(code);
  seedDailyRates(rates);
  return <>{children}</>;
}
