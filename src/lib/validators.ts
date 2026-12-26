import { MODULE_KEYS } from "./modules";
import { z } from "zod";
import { NextResponse } from "next/server";
import { hasRate } from "./currency";
import { LANGUAGE_CODES, tr } from "./i18n";

/**
 * Parse + validate a JSON request body against a Zod schema. Returns a
 * discriminated union: either `{ success: true, data }` or
 * `{ success: false, response }` with a ready-to-return 400.
 */
export async function parseRequest<T extends z.ZodTypeAny>(
  schema: T,
  request: Request,
): Promise<
  | { success: true; data: z.infer<T> }
  | { success: false; response: NextResponse }
> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return {
      success: false,
      response: NextResponse.json({ error: tr("Invalid JSON body") }, { status: 400 }),
    };
  }

  const result = schema.safeParse(body);
  if (!result.success) {
    return {
      success: false,
      response: NextResponse.json(
        { error: tr("Validation failed"), details: result.error.flatten() },
        { status: 400 },
      ),
    };
  }
  return { success: true, data: result.data };
}

export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

/** First start (POST /api/setup): the demo, or the owner's own login. */
export const SetupSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("demo") }),
  z.object({
    mode: z.literal("own"),
    email: z.string().trim().email("Enter an email address"),
    password: z.string().min(12, "The password needs at least 12 characters").max(200),
    // hasRate directly: the MainCurrency schema below is not defined yet at this point of the module.
    mainCurrency: z.string().refine((c) => hasRate(c), { message: "Currency has no exchange rate" }).default("EUR"),
  }),
]);

const TxnType = z.enum(["EXPENSE", "INCOME"]);
const Cadence = z.enum(["WEEKLY", "MONTHLY", "QUARTERLY", "YEARLY"]);
const CategoryGroup = z.enum(["INCOME", "NEEDS", "WANTS", "SAVINGS"]);
// Any code with a EUR rate (currency.ts), not just the seven the pickers offer: a row imported
// in PLN/TRY/CZK, or a cost line a script wrote in TRY, must stay editable. A code with no rate
// is refused — it would be counted 1:1 as euro.
const Currency = z
  .string()
  .trim()
  .toUpperCase()
  .refine((c) => hasRate(c), { message: "Currency has no EUR rate (see RATES_TO_EUR in src/lib/currency.ts)" });
const AccountType = z.enum([
  "BANK",
  "CARD",
  "CASH",
  "SAVINGS",
  "INVESTMENT",
  "OTHER",
]);
/** The business an account belongs to, in the user's words. Empty = private. */
const Company = z.string().trim().max(60).nullable().transform((v) => v || null);

export const AccountCreateSchema = z.object({
  name: z.string().min(1, "Name is required").max(60),
  institution: z.string().max(60).nullable().optional(),
  type: AccountType.default("BANK"),
  company: Company.default(null),
  currency: Currency.default("EUR"),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Must be a hex colour")
    .default("#6ee0c4"),
});

export const AccountUpdateSchema = z.object({
  name: z.string().min(1).max(60).optional(),
  institution: z.string().max(60).nullable().optional(),
  type: AccountType.optional(),
  company: Company.optional(),
  currency: Currency.optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  isArchived: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
  // What the money on the account is set aside for (e.g. "holiday"); "" or null clears it.
  earmark: z
    .preprocess(
      (v) => (typeof v === "string" ? (v.trim() === "" ? null : v.trim()) : v),
      z.string().max(60, "Keep the reason under 60 characters").nullable(),
    )
    .optional(),
});

// Accept "2026-06-02" or full ISO; coerce to Date.
//
// `Date.parse` alone is not a calendar check: V8 reads "2026-02-30" as 2 March and "5" as May 2001,
// so a typo moved a balance or a transaction to another day without a word. A YYYY-MM-DD prefix
// is required and must be a real calendar day.
export function isCalendarDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] && !Number.isNaN(Date.parse(s));
}
const DateString = z
  .string()
  .min(1)
  .refine(isCalendarDate, "Invalid date");

// Import rows: the dedup key slices the raw string and compares it with the DB
// side's toISOString(), so anything but YYYY-MM-DD silently misses its twin and
// re-imports as a duplicate. Every producer (dialog, parsers, CSV mapper) sends
// YYYY-MM-DD already; this makes it a contract.
const ImportDateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
  .refine(isCalendarDate, "Invalid date");

export const TransactionCreateSchema = z.object({
  type: TxnType.default("EXPENSE"),
  amount: z.number().positive("Amount must be greater than 0").max(9_999_999_999.99, "Amount too large"),
  // Any code with a EUR rate, like the statement import — a receipt from a TRY/PLN/CZK trip
  // drafted fine but the commit refused it with the 7-value enum.
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .default("EUR")
    .refine((c) => hasRate(c), { message: "Currency has no EUR rate (see RATES_TO_EUR in src/lib/currency.ts)" }),
  date: DateString,
  merchant: z.string().min(1, "Merchant is required").max(200),
  accountId: z.string().nullable().optional(),
  categoryId: z.string().nullable().optional(),
  note: z.string().max(500).nullable().optional(),
  reviewed: z.boolean().optional(),
});

export const TransactionUpdateSchema = z.object({
  type: TxnType.optional(),
  amount: z.number().positive().max(9_999_999_999.99, "Amount too large").optional(),
  // Same rule as create: any code with a EUR rate. The edit dialog always sends the row's
  // own currency back, so the 7-value enum made a PLN/TRY/CZK row impossible to edit at all.
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .refine((c) => hasRate(c), { message: "Currency has no EUR rate (see RATES_TO_EUR in src/lib/currency.ts)" })
    .optional(),
  date: DateString.optional(),
  merchant: z.string().min(1).max(200).optional(),
  accountId: z.string().nullable().optional(),
  categoryId: z.string().nullable().optional(),
  note: z.string().max(500).nullable().optional(),
  reviewed: z.boolean().optional(),
  // Tag the charge to the trip/holiday it paid for. Null unlinks it.
  tripId: z.string().nullable().optional(),
  // Tag the charge to the vehicle it is an outgoing for. Null unlinks it.
  vehicleId: z.string().nullable().optional(),
  // The period the spend belongs to when that differs from the charge date —
  // a flight bought in August for an October holiday. Null = same as `date`.
  accrualDate: DateString.nullable().optional(),
  // Where the receipt for this cost lives (path, link or reference). Null = none on file.
  receiptRef: z.string().max(500).nullable().optional(),
});

// ─── BALANCES ───────────────

// A statement closing balance. Negative is normal — a card's balance is what you owe.
const BalanceAmount = z
  .number()
  .finite()
  .refine((n) => Math.abs(n) <= 999_999_999_999.99, "Amount too large");

const IsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
  .refine(isCalendarDate, "Invalid date");

/** The optional pages the user wants in the menu (PATCH /api/settings). */
const MainCurrency = z.string().refine((c) => hasRate(c), { message: "Currency has no exchange rate" });

export const SettingsSchema = z
  .object({ modules: z.array(z.enum(MODULE_KEYS)).max(MODULE_KEYS.length).optional(), mainCurrency: MainCurrency.optional(), language: z.enum(LANGUAGE_CODES).optional() })
  .refine((s) => s.modules !== undefined || s.mainCurrency !== undefined || s.language !== undefined, { message: "Nothing to save" });

// Typed on /balances. The server records it as origin MANUAL, source "manual" —
// a statement figure only ever comes from scripts/import-balances.ts.
export const AccountBalanceCreateSchema = z.object({
  accountId: z.string().min(1, "Account is required"),
  asOf: IsoDate,
  balance: BalanceAmount,
  currency: Currency.default("EUR"),
});

export const AccountBalanceUpdateSchema = z.object({
  asOf: IsoDate.optional(),
  balance: BalanceAmount.optional(),
  currency: Currency.optional(),
  source: z.string().max(200).nullable().optional(),
});

export const FxUpdateSchema = z.object({
  mode: z.enum(["daily", "hist90", "full"]).default("daily"),
});

/** ISO-2 country code, upper-cased; "" or null clears it. */
export const CountryCode = z.preprocess(
  (v) => (typeof v === "string" ? (v.trim() === "" ? null : v.trim().toUpperCase()) : v),
  z.string().regex(/^[A-Z]{2}$/, "Country is an ISO-2 code like DE").nullable(),
);

export const CategoryCreateSchema = z.object({
  name: z.string().min(1, "Name is required").max(60),
  group: CategoryGroup.default("WANTS"),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Must be a hex colour")
    .default("#6ee0c4"),
  icon: z.string().max(40).nullable().optional(),
  monthlyBudget: z.number().nonnegative().nullable().optional(),
  excludeFromTotals: z.boolean().optional(),
});

export const CategoryUpdateSchema = z.object({
  name: z.string().min(1).max(60).optional(),
  group: CategoryGroup.optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  excludeFromTotals: z.boolean().optional(),
  icon: z.string().max(40).nullable().optional(),
  monthlyBudget: z.number().nonnegative().nullable().optional(),
  isArchived: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});

export const RecurringCreateSchema = z.object({
  merchant: z.string().min(1).max(200),
  amount: z.number().positive().max(9_999_999_999.99, "Amount too large"),
  currency: Currency.default("EUR"),
  type: TxnType.default("EXPENSE"),
  cadence: Cadence.default("MONTHLY"),
  nextDate: DateString,
  endDate: DateString.nullable().optional(),
  categoryId: z.string().nullable().optional(),
  accountId: z.string().nullable().optional(),
  active: z.boolean().optional(),
});

export const RecurringUpdateSchema = z.object({
  merchant: z.string().min(1).max(200).optional(),
  amount: z.number().positive().max(9_999_999_999.99, "Amount too large").optional(),
  currency: Currency.optional(),
  type: TxnType.optional(),
  cadence: Cadence.optional(),
  nextDate: DateString.optional(),
  endDate: DateString.nullable().optional(),
  categoryId: z.string().nullable().optional(),
  accountId: z.string().nullable().optional(),
  active: z.boolean().optional(),
});

// Recurring detect: a suggestion is addressed by the detector's group key.
const SuggestionKey = z.string().min(3).max(400);
export const RecurringConfirmSchema = z.object({
  key: SuggestionKey,
  merchant: z.string().trim().min(1).max(200).optional(),
  categoryId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).nullable().optional(),
});
export const RecurringDismissSchema = z.object({ key: SuggestionKey });

// ─── GOALS ───────────────────────────────────────────
// Display only. The source decides which extra field is needed: ACCOUNT an account, MANUAL an amount.
const GoalSource = z.enum(["ACCOUNT", "MANUAL"]);
const GoalMoney = z.number().min(0).max(9_999_999_999.99, "Amount too large");
const goalShape = {
  name: z.string().trim().min(1, "Name is required").max(80),
  source: GoalSource,
  target: GoalMoney.nullable().optional(),
  targetDate: DateString.nullable().optional(),
  accountId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).nullable().optional(),
  manualAmount: GoalMoney.nullable().optional(),
  note: z.string().max(500).nullable().optional(),
  archived: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
};
type GoalFields = { source?: string; target?: number | null; accountId?: string | null; manualAmount?: number | null };
const goalNeeds = (g: GoalFields, ctx: z.RefinementCtx) => {
  if (g.source === "ACCOUNT" && !g.accountId) ctx.addIssue({ code: "custom", path: ["accountId"], message: tr("An account goal needs an account") });
  if (g.source === "MANUAL" && g.manualAmount == null) ctx.addIssue({ code: "custom", path: ["manualAmount"], message: tr("A manual goal needs the amount saved so far") });
  if (g.target == null || g.target <= 0) ctx.addIssue({ code: "custom", path: ["target"], message: tr("Set a target greater than 0") });
};
export const GoalCreateSchema = z.object(goalShape).superRefine(goalNeeds);
/** PATCH: any subset; the route re-checks the merged goal with GoalCreateSchema. */
export const GoalUpdateSchema = z.object({
  ...goalShape,
  name: goalShape.name.optional(),
  source: GoalSource.optional(),
});

// ─── NET WORTH ───────────────────────────────────────
const NetWorthItemKind = z.enum(["CAR", "ASSET", "LIABILITY"]);
export const NetWorthItemCreateSchema = z.object({
  kind: NetWorthItemKind,
  name: z.string().trim().min(1, "Name is required").max(120),
  amount: z.number().min(0).max(999_999_999_999.99, "Amount too large"),
  currency: Currency.default("EUR"),
  asOf: DateString,
  vehicleId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).nullable().optional(),
  note: z.string().max(500).nullable().optional(),
});
export const NetWorthItemUpdateSchema = z.object({
  kind: NetWorthItemKind.optional(),
  name: z.string().trim().min(1).max(120).optional(),
  amount: z.number().min(0).max(999_999_999_999.99, "Amount too large").optional(),
  currency: Currency.optional(),
  asOf: DateString.optional(),
  vehicleId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).nullable().optional(),
  note: z.string().max(500).nullable().optional(),
});
/** POST /api/net-worth/snapshot — a month as YYYY-MM; omitted = the last complete month. */
export const NetWorthSnapshotSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Month as YYYY-MM").optional(),
});

// ─── TRAVEL ──────────────────────────────────────────────────────────

const TripKind = z.enum(["WORK", "HOLIDAY"]);
const TripStatus = z.enum(["PLANNED", "BOOKED", "ACTIVE", "DONE"]);
const TripCostKind = z.enum([
  "FLIGHT",
  "TRAIN",
  "TAXI",
  "TRANSFER",
  "HOTEL",
  "FOOD",
  "FUEL",
  "ACTIVITY",
  "OTHER",
]);
const TripCostStatus = z.enum(["PLANNED", "BOOKED", "PAID", "REIMBURSED"]);

export const TripCreateSchema = z.object({
  kind: TripKind.default("WORK"),
  country: CountryCode.optional(),
  datesTentative: z.boolean().optional(),
  travellers: z.number().int().min(1, "At least one traveller").max(50).optional(),
  budget: z.number().nonnegative().max(9_999_999_999.99, "Budget too large").nullable().optional(),
  bookingUrl: z.string().max(500).nullable().optional(),
  name: z.string().min(1, "Name is required").max(120),
  origin: z.string().max(80).nullable().optional(),
  destination: z.string().max(80).nullable().optional(),
  purpose: z.string().max(120).nullable().optional(),
  startDate: DateString.nullable().optional(),
  endDate: DateString.nullable().optional(),
  status: TripStatus.default("PLANNED"),
  note: z.string().max(1000).nullable().optional(),
}).refine((t) => !t.startDate || !t.endDate || t.endDate >= t.startDate, {
  message: "End date must not be before start date",
  path: ["endDate"],
});

export const TripUpdateSchema = z.object({
  kind: TripKind.optional(),
  country: CountryCode.optional(),
  datesTentative: z.boolean().optional(),
  travellers: z.number().int().min(1).max(50).optional(),
  budget: z.number().nonnegative().max(9_999_999_999.99, "Budget too large").nullable().optional(),
  bookingUrl: z.string().max(500).nullable().optional(),
  name: z.string().min(1).max(120).optional(),
  origin: z.string().max(80).nullable().optional(),
  destination: z.string().max(80).nullable().optional(),
  purpose: z.string().max(120).nullable().optional(),
  startDate: DateString.nullable().optional(),
  endDate: DateString.nullable().optional(),
  status: TripStatus.optional(),
  note: z.string().max(1000).nullable().optional(),
}).refine((t) => !t.startDate || !t.endDate || t.endDate >= t.startDate, {
  message: "End date must not be before start date",
  path: ["endDate"],
});

export const TripCostCreateSchema = z.object({
  tripId: z.string().min(1, "Trip is required"),
  kind: TripCostKind.default("OTHER"),
  label: z.string().min(1, "Label is required").max(160),
  date: DateString.nullable().optional(),
  // Negative = refund/credit on a trip (cancelled leg, chargeback); 0 = a line kept for the record.
  amount: z.number().refine((n) => Math.abs(n) <= 9_999_999_999.99, "Amount too large"),
  currency: Currency.default("EUR"),
  reimbursable: z.boolean().optional(),
  status: TripCostStatus.default("PLANNED"),
  note: z.string().max(500).nullable().optional(),
  receiptUrl: z.string().max(500).nullable().optional(),
});

export const TripCostUpdateSchema = z.object({
  kind: TripCostKind.optional(),
  label: z.string().min(1).max(160).optional(),
  date: DateString.nullable().optional(),
  amount: z.number().refine((n) => Math.abs(n) <= 9_999_999_999.99, "Amount too large").optional(),
  currency: Currency.optional(),
  reimbursable: z.boolean().optional(),
  status: TripCostStatus.optional(),
  note: z.string().max(500).nullable().optional(),
  receiptUrl: z.string().max(500).nullable().optional(),
});

// ─── PROPERTY SALES ──────────────────────────────────────────────────

const SaleStatus = z.enum([
  "LISTED",
  "UNDER_OFFER",
  "DEPOSIT_PAID",
  "COMPLETED",
]);
const SaleCostKind = z.enum([
  "DEPOSIT",
  "PROCEEDS",
  "COMMISSION",
  "TAX",
  "VAT",
  "DEED",
  "ADMIN",
  "UTILITY",
  "LEGAL",
  "MORTGAGE",
  "OTHER",
]);
const SaleCostDirection = z.enum(["IN", "OUT"]);
const SaleCostPaidBy = z.enum(["SELF", "MANAGER", "BUYER", "OTHER"]);
const SaleCostStatus = z.enum(["PENDING", "PAID", "RECEIVED", "SETTLED"]);

export const SaleCreateSchema = z.object({
  name: z.string().min(1, "Name is required").max(120),
  property: z.string().max(240).nullable().optional(),
  buyer: z.string().max(160).nullable().optional(),
  entity: z.string().max(160).nullable().optional(),
  price: z.number().positive().max(99_999_999_999.99, "Amount too large").nullable().optional(),
  currency: Currency.default("EUR"),
  startDate: DateString.nullable().optional(),
  completionDate: DateString.nullable().optional(),
  status: SaleStatus.default("LISTED"),
  note: z.string().max(1000).nullable().optional(),
}).refine(
  (s) => !s.startDate || !s.completionDate || s.completionDate >= s.startDate,
  { message: "Completion date must not be before the start date", path: ["completionDate"] },
);

export const SaleUpdateSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  property: z.string().max(240).nullable().optional(),
  buyer: z.string().max(160).nullable().optional(),
  entity: z.string().max(160).nullable().optional(),
  price: z.number().positive().max(99_999_999_999.99, "Amount too large").nullable().optional(),
  currency: Currency.optional(),
  startDate: DateString.nullable().optional(),
  completionDate: DateString.nullable().optional(),
  status: SaleStatus.optional(),
  note: z.string().max(1000).nullable().optional(),
}).refine(
  (s) => !s.startDate || !s.completionDate || s.completionDate >= s.startDate,
  { message: "Completion date must not be before the start date", path: ["completionDate"] },
);

export const SaleCostCreateSchema = z.object({
  saleId: z.string().min(1, "Sale is required"),
  kind: SaleCostKind.default("OTHER"),
  direction: SaleCostDirection.default("OUT"),
  paidBy: SaleCostPaidBy.default("SELF"),
  label: z.string().min(1, "Label is required").max(160),
  date: DateString.nullable().optional(),
  amount: z.number().positive("Amount must be greater than 0").max(99_999_999_999.99, "Amount too large"),
  currency: Currency.default("EUR"),
  status: SaleCostStatus.default("PENDING"),
  note: z.string().max(500).nullable().optional(),
  receiptUrl: z.string().max(500).nullable().optional(),
});

export const SaleCostUpdateSchema = z.object({
  kind: SaleCostKind.optional(),
  direction: SaleCostDirection.optional(),
  paidBy: SaleCostPaidBy.optional(),
  label: z.string().min(1).max(160).optional(),
  date: DateString.nullable().optional(),
  amount: z.number().positive().max(99_999_999_999.99, "Amount too large").optional(),
  currency: Currency.optional(),
  status: SaleCostStatus.optional(),
  note: z.string().max(500).nullable().optional(),
  receiptUrl: z.string().max(500).nullable().optional(),
});

// ─── MOVING HOUSE ────────────────────────────────────────────────────

const MoveStatus = z.enum(["PLANNING", "BOOKED", "DONE"]);
const MoveCostKind = z.enum([
  "MOVER",
  "RENT",
  "DEPOSIT",
  "UTILITIES",
  "FURNITURE",
  "CLEANING",
  "OTHER",
]);
const MoveCostStatus = z.enum(["ESTIMATE", "BOOKED", "PAID"]);

export const MoveCreateSchema = z.object({
  name: z.string().min(1, "Name is required").max(120),
  fromAddress: z.string().max(240).nullable().optional(),
  toAddress: z.string().max(240).nullable().optional(),
  moveDate: DateString.nullable().optional(),
  oldLeaseEnd: DateString.nullable().optional(),
  status: MoveStatus.default("PLANNING"),
  note: z.string().max(1000).nullable().optional(),
});

export const MoveUpdateSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  fromAddress: z.string().max(240).nullable().optional(),
  toAddress: z.string().max(240).nullable().optional(),
  moveDate: DateString.nullable().optional(),
  oldLeaseEnd: DateString.nullable().optional(),
  status: MoveStatus.optional(),
  note: z.string().max(1000).nullable().optional(),
});

export const MoveCostCreateSchema = z.object({
  moveId: z.string().min(1, "Move is required"),
  kind: MoveCostKind.default("OTHER"),
  label: z.string().min(1, "Label is required").max(160),
  date: DateString.nullable().optional(),
  amount: z.number().positive("Amount must be greater than 0").max(99_999_999_999.99, "Amount too large"),
  currency: Currency.default("EUR"),
  status: MoveCostStatus.default("ESTIMATE"),
  note: z.string().max(500).nullable().optional(),
});

export const MoveCostUpdateSchema = z.object({
  kind: MoveCostKind.optional(),
  label: z.string().min(1).max(160).optional(),
  date: DateString.nullable().optional(),
  amount: z.number().positive().max(99_999_999_999.99, "Amount too large").optional(),
  currency: Currency.optional(),
  status: MoveCostStatus.optional(),
  note: z.string().max(500).nullable().optional(),
});

// ─── VEHICLES ────────────────────────────────────────────────────────
// A vehicle carries no cost lines of its own — its outgoings are transactions
// tagged with `vehicleId` (see TransactionUpdateSchema above), so there is no
// VehicleCost schema here and there never should be.

const VehicleStatus = z.enum(["OWNED", "SOLD"]);

const vehicleShape = {
  name: z.string().min(1, "Name is required").max(120),
  make: z.string().max(60).nullable().optional(),
  model: z.string().max(60).nullable().optional(),
  year: z.number().int().min(1900).max(2100).nullable().optional(),
  registration: z.string().max(40).nullable().optional(),
  owner: z.string().max(160).nullable().optional(),
  seller: z.string().max(160).nullable().optional(),
  purchaseDate: DateString.nullable().optional(),
  purchasePrice: z
    .number()
    .positive()
    .max(99_999_999_999.99, "Amount too large")
    .nullable()
    .optional(),
  currency: Currency.default("EUR"),
  insurer: z.string().max(160).nullable().optional(),
  policyRef: z.string().max(80).nullable().optional(),
  insuranceUntil: DateString.nullable().optional(),
  roadTaxUntil: DateString.nullable().optional(),
  mot: DateString.nullable().optional(),
  status: VehicleStatus.default("OWNED"),
  soldDate: DateString.nullable().optional(),
  soldPrice: z
    .number()
    .positive()
    .max(99_999_999_999.99, "Amount too large")
    .nullable()
    .optional(),
  note: z.string().max(1000).nullable().optional(),
};

/** A car cannot be sold before it was bought. */
const soldAfterBought = (v: {
  purchaseDate?: string | null;
  soldDate?: string | null;
}) => !v.purchaseDate || !v.soldDate || v.soldDate >= v.purchaseDate;
const soldAfterBoughtMsg = {
  message: "Sold date must not be before the purchase date",
  path: ["soldDate"],
};

export const VehicleCreateSchema = z
  .object(vehicleShape)
  .refine(soldAfterBought, soldAfterBoughtMsg);

export const VehicleUpdateSchema = z
  .object({
    ...vehicleShape,
    name: z.string().min(1).max(120).optional(),
    currency: Currency.optional(),
    status: VehicleStatus.optional(),
  })
  .refine(soldAfterBought, soldAfterBoughtMsg);

// ─── PENSIONS ────────────────────────────────────────────────────────
// The form posts "" for every blank optional field, so blanks are folded to
// null before validation rather than rejected.
const blankToNull = (v: unknown) => (v === "" ? null : v);
const PensionStatus = z.enum(["DOCUMENTED", "ESTIMATED", "PROJECTED"]);
const PensionText = (max: number) =>
  z.preprocess(blankToNull, z.string().max(max).nullable().optional());
const PensionDate = z.preprocess(blankToNull, DateString.nullable().optional());
const PensionAmount = z.number().finite().min(0).max(9_999_999_999.99);
const PensionSmallNumber = z.preprocess(
  blankToNull,
  z.number().finite().min(0).max(9999.99).nullable().optional(),
);

export const PensionCreateSchema = z.object({
  country: z.string().trim().length(2, "Country is an ISO-2 code"),
  provider: z.string().trim().min(1, "Provider is required").max(120),
  reference: PensionText(80),
  periodFrom: PensionDate,
  periodTo: PensionDate,
  yearsCounted: PensionSmallNumber,
  monthlyAmount: PensionAmount,
  currency: Currency.default("EUR"),
  valuedAt: PensionDate,
  upliftPct: PensionSmallNumber,
  pensionAge: z.number().int().min(50).max(80),
  startDate: PensionDate,
  status: PensionStatus.default("DOCUMENTED"),
  sourceDoc: PensionText(300),
  note: PensionText(1000),
});

export const PensionUpdateSchema = z.object({
  country: z.string().trim().length(2, "Country is an ISO-2 code").optional(),
  provider: z.string().trim().min(1).max(120).optional(),
  reference: PensionText(80),
  periodFrom: PensionDate,
  periodTo: PensionDate,
  yearsCounted: PensionSmallNumber,
  monthlyAmount: PensionAmount.optional(),
  currency: Currency.optional(),
  valuedAt: PensionDate,
  upliftPct: PensionSmallNumber,
  pensionAge: z.number().int().min(50).max(80).optional(),
  startDate: PensionDate,
  status: PensionStatus.optional(),
  sourceDoc: PensionText(300),
  note: PensionText(1000),
});

export const ImportCommitSchema = z.object({
  accountId: z.string().nullable().optional(),
  rows: z
    .array(
      z.object({
        date: ImportDateString,
        merchant: z.string().min(1).max(200),
        amount: z.number().positive().max(9_999_999_999.99, "Amount too large"),
        currency: Currency.default("EUR"),
        type: TxnType,
        categoryId: z.string().nullable().optional(),
        note: z.string().max(500).nullable().optional(),
      }),
    )
    .min(1, "No rows to import")
    .max(5000, "Too many rows in one import"),
});

// ─── RULE ENGINE ─────────────────────────────────────
// Shapes stored as jsonb on `txn_rules`; the pure engine (src/lib/rule-engine.ts)
// reads exactly these. A rule must carry at least one condition and one action.

export const RuleConditionsSchema = z
  .object({
    payee: z
      .object({
        op: z.enum(["contains", "word", "exact", "regex"]),
        value: z.string().min(1).max(200),
      })
      .optional(),
    amountMin: z.number().min(0).max(9_999_999_999.99).optional(),
    amountMax: z.number().min(0).max(9_999_999_999.99).optional(),
    type: TxnType.optional(),
    accountIds: z.array(z.string().max(64)).max(20).optional(),
    currency: z.string().min(3).max(3).optional(),
  })
  .refine(
    (c) =>
      c.payee !== undefined ||
      c.amountMin !== undefined ||
      c.amountMax !== undefined ||
      c.type !== undefined ||
      (c.accountIds !== undefined && c.accountIds.length > 0) ||
      c.currency !== undefined,
    { message: "A rule needs at least one condition" },
  )
  .refine((c) => c.amountMin === undefined || c.amountMax === undefined || c.amountMin <= c.amountMax, {
    message: "amountMin must not exceed amountMax",
  })
  .refine(
    (c) => {
      if (!c.payee || c.payee.op !== "regex") return true;
      try {
        new RegExp(c.payee.value, "i");
        return true;
      } catch {
        return false;
      }
    },
    { message: "Invalid regular expression" },
  );

export const RuleActionsSchema = z
  .object({
    categoryId: z.string().max(64).nullable().optional(),
    displayMerchant: z.string().max(200).nullable().optional(),
    note: z.string().max(500).nullable().optional(),
    tags: z.array(z.string().min(1).max(40)).max(10).optional(),
  })
  .refine(
    (a) => !!a.categoryId || !!(a.displayMerchant && a.displayMerchant.trim()) || !!(a.note && a.note.trim()) || !!(a.tags && a.tags.length),
    { message: "A rule needs at least one action" },
  );

export const RuleCreateSchema = z.object({
  name: z.string().max(80).default(""),
  active: z.boolean().optional(),
  stopProcessing: z.boolean().optional(),
  conditions: RuleConditionsSchema,
  actions: RuleActionsSchema,
});

export const RuleUpdateSchema = z.object({
  name: z.string().max(80).optional(),
  active: z.boolean().optional(),
  stopProcessing: z.boolean().optional(),
  conditions: RuleConditionsSchema.optional(),
  actions: RuleActionsSchema.optional(),
});

export const RuleReorderSchema = z.object({
  ids: z.array(z.string().max(64)).min(1).max(500),
});

/** Date window for preview/apply: inclusive, by charge `date`. */
export const RuleRangeSchema = z.object({
  from: DateString,
  to: DateString,
}).refine((r) => r.from <= r.to, { message: "from must not be after to" });

// ─── SPLITS ──────────────────────────────────────────
// PUT replaces the whole set; [] unsplits. The sum-to-the-cent rule lives in
// src/lib/splits.ts (validateSplits) and in the deferred DB trigger.
export const SplitsPutSchema = z.object({
  parts: z
    .array(
      z.object({
        amount: z.number().positive("Every part must be greater than 0").max(9_999_999_999.99, "Amount too large"),
        categoryId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).nullable().optional(),
        note: z.string().max(200).nullable().optional(),
      }),
    )
    .max(20, "At most 20 parts"),
});

/** Body of POST /api/transactions/import/preview: the CSV text itself, 2 MB at most. */
export const IMPORT_PREVIEW_MAX_CHARS = 2_000_000;
export const ImportPreviewSchema = z.object({
  csv: z.string().min(1).max(IMPORT_PREVIEW_MAX_CHARS),
  /** What the user set by hand in the column chooser; everything left out is detected (src/lib/csv.ts). */
  options: z
    .object({
      mapping: z.partialRecord(
        z.enum(["date", "merchant", "amount", "debit", "credit", "direction", "currency", "category", "note"]),
        z.number().int().min(-1).max(500),
      ).optional(),
      dateOrder: z.enum(["dmy", "mdy"]).optional(),
      dateOrderHint: z.enum(["dmy", "mdy"]).optional(),
      decimal: z.enum([",", "."]).optional(),
      spending: z.enum(["negative", "positive"]).optional(),
    })
    .optional(),
});

/** Row ids are Prisma cuids; anything else is a 400 before it reaches the database. */
export const IdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

/** A ready-to-return 400 for an id that cannot exist, or null when it is well-formed. */
export function badId(id: string): NextResponse | null {
  return IdSchema.safeParse(id).success ? null : NextResponse.json({ error: tr("Invalid id") }, { status: 400 });
}
