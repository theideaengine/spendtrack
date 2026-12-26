import { language, lazy, locale } from "./i18n";

/** Codes from the database, in words. */
const NAMES: Record<string, string> = lazy({
  BANK: "Bank", CARD: "Card", CASH: "Cash", SAVINGS: "Savings", INVESTMENT: "Investment", OTHER: "Other",
  PLANNED: "Planned", PLANNING: "Planning", BOOKED: "Booked", ACTIVE: "Active", DONE: "Done", PAID: "Paid", REIMBURSED: "Reimbursed",
  ESTIMATE: "Estimate", PENDING: "Pending", RECEIVED: "Received", SETTLED: "Settled",
  DOCUMENTED: "Documented", ESTIMATED: "Estimated", PROJECTED: "Projected",
  WEEKLY: "Weekly", MONTHLY: "Monthly", QUARTERLY: "Quarterly", YEARLY: "Yearly",
});

export const codeLabel = (code: string): string => NAMES[code] ?? code.charAt(0) + code.slice(1).toLowerCase();

/** The same word inside a line of text. German keeps the capital: many of them are nouns. */
export function codeLabelLower(code: string): string {
  return language() === "de" ? codeLabel(code) : codeLabel(code).toLocaleLowerCase(locale());
}

/** Month 0–11 on its own: "Sep" or "September". */
export function monthName(month: number, style: "short" | "long" = "short"): string {
  return new Intl.DateTimeFormat(language() === "en" ? "en-US" : locale(), { month: style, timeZone: "UTC" }).format(new Date(Date.UTC(2026, month, 1)));
}

/** Money: the lakh and crore grouping when the total is in rupees, also in English. */
export function moneyLocale(currency: string): string {
  if (language() !== "en") return locale();
  return currency === "INR" ? "en-IN" : "en-IE";
}
