/** Pages that not everybody needs. Off until the user switches them on in Settings; the data behind them is never touched. */
import { lazy } from "./i18n";

export const MODULES = lazy([
  { key: "business", href: "/business", label: "Business", text: "Income, costs and result of each business you keep accounts for." },
  { key: "receipts", href: "/receipts", label: "Receipts", text: "Business costs that still need a receipt." },
  { key: "travel", href: "/travel", label: "Work trips", text: "What a trip cost and how much of it is reimbursable." },
  { key: "holidays", href: "/holidays", label: "Holidays", text: "Plan a holiday, compare the plan with what it really cost." },
  { key: "car", href: "/car", label: "Car", text: "Fuel, insurance, repairs and the cost per month." },
  { key: "pension", href: "/pension", label: "Pension", text: "Pension entitlements, also from more than one country." },
  { key: "moving", href: "/moving", label: "Moving house", text: "The costs of a move, planned and paid." },
  { key: "sale", href: "/sale", label: "Property sale", text: "Everything that goes in and out when you sell a home." },
] as const);

export type ModuleKey = (typeof MODULES)[number]["key"];
export const MODULE_KEYS = MODULES.map((m) => m.key) as [ModuleKey, ...ModuleKey[]];
