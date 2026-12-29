// @vitest-environment jsdom
/** What the overview, budgets, work trips and reports pages say about their figures. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const data = vi.hoisted(() => ({
  getDashboard: vi.fn(),
  getCompanies: vi.fn(),
  getUsual: vi.fn(),
  getMonthlyTrend: vi.fn(),
  findMany: vi.fn(),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), usePathname: () => "/", useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/auth", () => ({ getSession: vi.fn(async () => ({ userId: "u" })) }));
vi.mock("@/lib/prisma", () => ({ prisma: { category: { findMany: vi.fn(async () => []) }, transaction: { findMany: data.findMany, findFirst: vi.fn(async () => ({ date: new Date("2031-01-01T00:00:00Z") })) } } }));
vi.mock("@/lib/fx", () => ({ ensureFxRates: vi.fn(), ecbRefreshState: () => ({ lastError: null }) }));
vi.mock("@/lib/finance", () => ({
  getDashboard: data.getDashboard,
  getCompanies: data.getCompanies,
  getMonthlyTrend: data.getMonthlyTrend,
  latestTxnMonth: vi.fn(),
  defaultDashboardMonth: vi.fn(async () => new Date("2031-12-01T00:00:00Z")),
  scopeAccountFilter: vi.fn(async () => ({})),
  periodWhere: () => ({}),
  periodDate: (t: { date: Date }) => t.date,
}));
vi.mock("@/lib/overview", async (actual) => ({ ...(await actual<typeof import("@/lib/overview")>()), getUsual: data.getUsual }));
vi.mock("@/lib/goals-data", () => ({ getGoals: vi.fn(async () => []) }));
vi.mock("@/lib/money-data", () => ({ getBalanceRows: vi.fn(async () => []), getRecurringStatuses: vi.fn(async () => ({})) }));
vi.mock("@/lib/unusual-data", () => ({ getUnusual: vi.fn(async () => ({ flags: [] })) }));
vi.mock("@/components/ScopeTabs", async (actual) => ({ ...(await actual<typeof import("@/components/ScopeTabs")>()), ScopeTabs: () => null }));
vi.mock("@/components/MonthPicker", () => ({ MonthPicker: () => null }));
vi.mock("@/components/charts/TrendChart", () => ({ TrendChart: () => null }));
vi.mock("@/components/charts/CategoryDonut", () => ({ CategoryDonut: () => null }));
vi.mock("@/components/charts/CashflowSankey", () => ({ CashflowSankey: () => null }));

import OverviewPage from "@/app/(app)/dashboard/page";
import ReportsPage from "@/app/(app)/reports/page";
import { BudgetsClient } from "@/components/BudgetsClient";
import { TravelClient, type TripFull } from "@/components/TravelClient";

const slice = (name: string, spent: number, budget: number | null) => ({ id: name, name, color: "#000", group: "NEEDS", spent, budget, pct: null });
const categories = [slice("Rent", 980, 980), slice("Groceries", 220.48, 420), slice("Utilities", 191.11, 210), slice("Uncategorised", 147.35, null), slice("Transport", 130.51, 90), slice("Dining", 62.13, 180), slice("Health", 50.33, 70), slice("Fun", 46.75, 60), slice("Apps", 23.98, 30)];

beforeEach(() => {
  data.getDashboard.mockResolvedValue({ spent: 1852.64, income: 0, totalBudget: 2190, hasBudget: true, categories, upcoming: [], recent: [{ id: "t", merchant: "m", date: "2031-12-05", categoryName: "Rent", type: "EXPENSE", amount: 1, currency: "EUR" }], toReviewCount: 0 });
  data.getUsual.mockResolvedValue({ spent: 100, usual: 100 });
  data.getMonthlyTrend.mockResolvedValue([]);
  data.getCompanies.mockResolvedValue(["Studio"]);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const overview = async (scope: string) => render(await OverviewPage({ searchParams: Promise.resolve({ month: "2031-12", scope }) }));

describe("overview", () => {
  it("says by how much a budget is over, and every row shows its own amount", async () => {
    const { container } = await overview("personal");
    expect(screen.getByText("over by €41")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("€1,853 spent.");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("€337 to go.");
    // the usual month is compared up to the same day, not with the whole month
    expect(screen.getByRole("heading", { level: 1 }).textContent).not.toContain("usual");
    const list = container.querySelector("ul")!;
    const figures = [...list.querySelectorAll("li > span:last-child")].map((e) => e.textContent);
    expect(figures).toEqual(["€980", "€220", "€191", "€147", "€131", "€62", "€50"]); // 220.48 stays €220
    expect(screen.getByText("2 smaller").nextElementSibling!.textContent).toBe("€71"); // 46.75 + 23.98
  });

  it("pins a renamed default category to the picture", async () => {
    data.getDashboard.mockResolvedValue({ ...(await data.getDashboard()), categories: [{ ...slice("Flat", 980, 980), defaultKey: "rent" }] });
    const { container } = await overview("personal");
    expect(container.querySelector(".pin")!.textContent).toBe("Flat €980");
  });

  it("keeps the household budgets off a business tab and off All", async () => {
    for (const scope of ["company:Studio", "all"]) {
      const { container } = await overview(scope);
      expect(container.textContent).not.toMatch(/to go|over budget|over by|of €|Set a budget/);
      cleanup();
    }
  });
});

describe("budgets page", () => {
  it("shows no caps or bars where budgets do not apply", () => {
    const { container } = render(<BudgetsClient categories={categories} income={0} capped={false} />);
    expect(screen.queryByText("Total budget")).toBeNull();
    expect(screen.queryByText("Remaining")).toBeNull();
    expect(container.querySelector("input")).toBeNull();
    expect(screen.getByText("Budgets are counted on the Private tab only.")).toBeTruthy();
    cleanup();
    render(<BudgetsClient categories={categories} income={0} capped />);
    expect(screen.getByText("Total budget")).toBeTruthy();
  });
});

describe("work trips", () => {
  it("calls what others still have to pay reimbursable, not paid back", () => {
    const cost = { id: "c", tripId: "t", kind: "HOTEL", label: "Hotel", date: null, amount: 96, currency: "EUR", reimbursable: true, status: "PAID", note: null, receiptUrl: null };
    const trip = { id: "t", name: "Visit", origin: null, destination: null, purpose: null, startDate: null, endDate: null, status: "DONE", note: null, costs: [cost] } as unknown as TripFull;
    const { container } = render(<TravelClient trips={[trip]} />);
    expect(screen.getByText("Reimbursable by others")).toBeTruthy();
    expect(container.textContent).not.toContain("Paid back");
  });
});

describe("reports", () => {
  it("leaves the running month out of the figure per month", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2031-12-10T10:00:00Z"));
    const row = (date: string, amount: number) => ({ amount, currency: "EUR", date: new Date(`${date}T00:00:00Z`), accrualDate: null, categoryId: null, type: "EXPENSE", splits: [] });
    data.findMany.mockResolvedValue([row("2031-10-05", 300), row("2031-11-05", 500), row("2031-12-05", 90)]);
    const { container } = render(await ReportsPage({ searchParams: Promise.resolve({ year: "2031" }) }));
    expect(container.textContent).toContain("€890.00");
    expect(container.textContent).toContain("€72.73 / month over 11 full months");
  });
});
