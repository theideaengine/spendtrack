/**
 * The zod layer is the only thing between a request body and the database, so
 * the cases worth pinning are the ones that would write bad money: a negative
 * amount, a currency the app cannot convert, a date range that runs backwards.
 */
import { describe, expect, it } from "vitest";
import {
  AccountCreateSchema,
  AccountUpdateSchema,
  CategoryCreateSchema,
  ImportCommitSchema,
  LoginSchema,
  RecurringCreateSchema,
  SaleCostCreateSchema,
  SaleCreateSchema,
  TransactionCreateSchema,
  TransactionUpdateSchema,
  TripCostCreateSchema,
  TripCreateSchema,
  TripUpdateSchema,
  parseRequest,
} from "@/lib/validators";

const req = (body: unknown) =>
  new Request("http://localhost/api/x", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

describe("parseRequest", () => {
  it("returns parsed data for a valid body", async () => {
    const r = await parseRequest(LoginSchema, req({ email: "n@example.com", password: "pw" }));
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.email).toBe("n@example.com");
  });

  it("400s on invalid JSON", async () => {
    const bad = new Request("http://localhost/api/x", { method: "POST", body: "{oops" });
    const r = await parseRequest(LoginSchema, bad);
    expect(r.success).toBe(false);
    if (!r.success) expect(r.response.status).toBe(400);
  });

  it("400s on a schema violation and says what failed", async () => {
    const r = await parseRequest(LoginSchema, req({ email: "not-an-email", password: "" }));
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(r.response.status).toBe(400);
      await expect(r.response.json()).resolves.toMatchObject({
        error: "Validation failed",
      });
    }
  });
});

describe("money and currency", () => {
  const base = { date: "2031-08-30", merchant: "Corner Store" };

  it("refuses a zero or negative amount", () => {
    expect(TransactionCreateSchema.safeParse({ ...base, amount: 0 }).success).toBe(false);
    expect(TransactionCreateSchema.safeParse({ ...base, amount: -1 }).success).toBe(false);
  });

  it("refuses an absurd amount rather than storing it", () => {
    expect(
      TransactionCreateSchema.safeParse({ ...base, amount: 10_000_000_000 }).success,
    ).toBe(false);
  });

  it("refuses a currency the app has no rate for", () => {
    expect(
      TransactionCreateSchema.safeParse({ ...base, amount: 10, currency: "XAU" }).success,
    ).toBe(false);
    expect(
      TransactionCreateSchema.safeParse({ ...base, amount: 10, currency: "BGN" }).success,
    ).toBe(true);
  });

  it("defaults an expense in EUR", () => {
    const r = TransactionCreateSchema.parse({ ...base, amount: 10 });
    expect(r).toMatchObject({ type: "EXPENSE", currency: "EUR" });
  });

  it("refuses a merchant-less or date-less row", () => {
    expect(TransactionCreateSchema.safeParse({ amount: 1, date: "2031-08-30" }).success).toBe(false);
    expect(TransactionCreateSchema.safeParse({ amount: 1, merchant: "x" }).success).toBe(false);
  });

  it("refuses a date that is not a date", () => {
    expect(
      TransactionCreateSchema.safeParse({ ...base, amount: 1, date: "the 30th" }).success,
    ).toBe(false);
  });
});

describe("trip and holiday fields", () => {
  it("defaults a trip to WORK", () => {
    expect(TripCreateSchema.parse({ name: "Lisbon" }).kind).toBe("WORK");
  });

  it("accepts the holiday fields", () => {
    const r = TripCreateSchema.parse({
      kind: "HOLIDAY",
      name: "Lisbon",
      travellers: 2,
      datesTentative: true,
      budget: 1200,
      bookingUrl: "https://www.trip.com/w/x",
    });
    expect(r).toMatchObject({ kind: "HOLIDAY", travellers: 2, budget: 1200 });
  });

  it("refuses an unknown trip kind", () => {
    expect(TripCreateSchema.safeParse({ kind: "SABBATICAL", name: "x" }).success).toBe(false);
  });

  it("refuses zero or fractional travellers", () => {
    expect(TripCreateSchema.safeParse({ name: "x", travellers: 0 }).success).toBe(false);
    expect(TripCreateSchema.safeParse({ name: "x", travellers: 2.5 }).success).toBe(false);
  });

  it("refuses a negative budget but allows clearing it", () => {
    expect(TripCreateSchema.safeParse({ name: "x", budget: -1 }).success).toBe(false);
    expect(TripCreateSchema.safeParse({ name: "x", budget: null }).success).toBe(true);
  });

  it("refuses an end date before the start date, on create and update", () => {
    const bad = { startDate: "2031-10-25", endDate: "2031-10-21" };
    expect(TripCreateSchema.safeParse({ name: "x", ...bad }).success).toBe(false);
    expect(TripUpdateSchema.safeParse(bad).success).toBe(false);
  });

  it("allows a single-day trip", () => {
    expect(
      TripCreateSchema.safeParse({
        name: "x",
        startDate: "2031-10-21",
        endDate: "2031-10-21",
      }).success,
    ).toBe(true);
  });

  it("accepts the ACTIVITY cost kind added for holidays", () => {
    expect(
      TripCostCreateSchema.parse({ tripId: "t1", label: "Boat", amount: 40, kind: "ACTIVITY" })
        .kind,
    ).toBe("ACTIVITY");
  });

  it("requires a trip id on a cost line", () => {
    expect(TripCostCreateSchema.safeParse({ label: "x", amount: 1 }).success).toBe(false);
  });
});

describe("linking a charge", () => {
  it("accepts a trip tag and an accrual date", () => {
    const r = TransactionUpdateSchema.parse({
      tripId: "t1",
      accrualDate: "2031-10-21",
    });
    expect(r).toMatchObject({ tripId: "t1", accrualDate: "2031-10-21" });
  });

  it("accepts an explicit null to unlink", () => {
    expect(TransactionUpdateSchema.parse({ tripId: null }).tripId).toBeNull();
    expect(TransactionUpdateSchema.parse({ accrualDate: null }).accrualDate).toBeNull();
  });

  it("refuses a nonsense accrual date", () => {
    expect(TransactionUpdateSchema.safeParse({ accrualDate: "soon" }).success).toBe(false);
  });
});

describe("other schemas", () => {
  it("requires a hex colour on an account", () => {
    expect(AccountCreateSchema.safeParse({ name: "R", color: "red" }).success).toBe(false);
    expect(AccountCreateSchema.parse({ name: "R", color: "#bf5a36" }).color).toBe("#bf5a36");
  });

  it("defaults an account to a personal EUR bank account", () => {
    expect(AccountCreateSchema.parse({ name: "R" })).toMatchObject({
      type: "BANK",
      company: null,
      currency: "EUR",
    });
  });

  it("takes any business name, and an empty one means private", () => {
    expect(AccountUpdateSchema.parse({ company: " Studio One " }).company).toBe("Studio One");
    expect(AccountUpdateSchema.parse({ company: "  " }).company).toBeNull();
    expect(AccountUpdateSchema.parse({ name: "x" })).not.toHaveProperty("company");
    expect(AccountUpdateSchema.safeParse({ company: "x".repeat(61) }).success).toBe(false);
  });

  it("defaults a category to WANTS", () => {
    expect(CategoryCreateSchema.parse({ name: "Food" }).group).toBe("WANTS");
  });

  it("refuses a negative category budget", () => {
    expect(CategoryCreateSchema.safeParse({ name: "Food", monthlyBudget: -5 }).success).toBe(false);
  });

  it("requires a next date on a recurring rule and defaults the cadence", () => {
    expect(RecurringCreateSchema.safeParse({ merchant: "Rent", amount: 1 }).success).toBe(false);
    expect(
      RecurringCreateSchema.parse({ merchant: "Rent", amount: 1, nextDate: "2031-09-01" }).cadence,
    ).toBe("MONTHLY");
  });

  it("refuses a sale completing before it started", () => {
    expect(
      SaleCreateSchema.safeParse({
        name: "Seaville",
        startDate: "2031-08-01",
        completionDate: "2031-07-01",
      }).success,
    ).toBe(false);
  });

  it("defaults a sale cost to an OUT payment made by you", () => {
    expect(SaleCostCreateSchema.parse({ saleId: "s1", label: "Fee", amount: 10 })).toMatchObject({
      direction: "OUT",
      paidBy: "SELF",
      status: "PENDING",
    });
  });

  it("validates every row of an import batch, not just the first", () => {
    const rows = [
      { date: "2031-08-01", merchant: "a", amount: 1, type: "EXPENSE" },
      { date: "2031-08-02", merchant: "b", amount: -3, type: "EXPENSE" },
    ];
    expect(ImportCommitSchema.safeParse({ rows }).success).toBe(false);
  });
});

describe("calendar dates", () => {
  // Date.parse("2031-02-30") is 2 March in V8, so a typo used to move a balance, a trip or a
  // transaction to another day without an error.
  it("refuses a day that is not on the calendar, accepts a real one and a full ISO stamp", async () => {
    const { AccountBalanceCreateSchema } = await import("@/lib/validators");
    const base = { accountId: "a1", balance: 100, currency: "EUR" };
    expect(AccountBalanceCreateSchema.safeParse({ ...base, asOf: "2031-02-30" }).success).toBe(false);
    expect(AccountBalanceCreateSchema.safeParse({ ...base, asOf: "2031-13-01" }).success).toBe(false);
    expect(AccountBalanceCreateSchema.safeParse({ ...base, asOf: "2031-02-28" }).success).toBe(true);
    expect(AccountBalanceCreateSchema.safeParse({ ...base, asOf: "2028-02-29" }).success).toBe(true);
    const t = (date: string) => TransactionCreateSchema.safeParse({ amount: 5, merchant: "x", date }).success;
    expect(t("2031-04-31")).toBe(false);
    expect(t("5")).toBe(false);
    expect(t("2031")).toBe(false);
    expect(t("2031-11-20")).toBe(true);
    expect(t("2031-11-20T00:00:00.000Z")).toBe(true);
  });

  it("the import commit refuses an impossible date", () => {
    expect(
      ImportCommitSchema.safeParse({ rows: [{ date: "2031-06-31", merchant: "a", amount: 3, type: "EXPENSE" }] }).success,
    ).toBe(false);
  });
});

describe("currencies outside the manual seven stay editable", () => {
  it("accepts any rated code on the update/create schemas of recurring rules and trip costs", async () => {
    const { RecurringUpdateSchema, TripCostUpdateSchema } = await import("@/lib/validators");
    expect(RecurringUpdateSchema.safeParse({ currency: "try" }).data?.currency).toBe("TRY");
    expect(TripCostUpdateSchema.safeParse({ currency: "PLN" }).success).toBe(true);
    expect(RecurringUpdateSchema.safeParse({ currency: "XYZ" }).success).toBe(false);
    expect(RecurringCreateSchema.safeParse({ merchant: "m", amount: 5, nextDate: "2031-12-01", currency: "CZK" }).success).toBe(true);
    expect(TransactionUpdateSchema.safeParse({ currency: "HUF" }).success).toBe(true);
  });
});
