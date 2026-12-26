/**
 * Demo data: thirteen months of an invented household, ending today. Every name and figure is made up.
 * Pure and repeatable (own random numbers with a fixed seed), so the demo looks the same on every PC.
 */
import { tr } from "./i18n";

export type DemoAccount = "everyday" | "card" | "savings" | "business";

/** A charge that also belongs to a car, a holiday or a work trip. A label only: it counts once in every total. */
export type DemoTag = "car" | "holiday" | "work";

export interface DemoTxn {
  date: string; // yyyy-mm-dd
  merchant: string;
  amount: number;
  type: "EXPENSE" | "INCOME";
  category: string | null; // slug of default-categories.ts, null = still to review
  account: DemoAccount;
  tag?: DemoTag;
}

export interface DemoData {
  accounts: { key: DemoAccount; name: string; type: "BANK" | "CARD" | "SAVINGS"; color: string; company: string | null }[];
  budgets: Record<string, number>;
  transactions: DemoTxn[];
  recurring: { merchant: string; amount: number; type: "EXPENSE" | "INCOME"; category: string; account: DemoAccount; cadence: "MONTHLY" | "YEARLY"; nextDate: string }[];
  /** Closing balance of each account on the last day of every finished month. */
  balances: { account: DemoAccount; asOf: string; balance: number }[];
  goals: { name: string; target: number; targetDate: string; account?: DemoAccount; manualAmount?: number }[];
  extras: DemoExtras;
}

type CostStatus = "PLANNED" | "BOOKED" | "PAID" | "REIMBURSED";
export interface DemoExtras {
  trips: {
    key: DemoTag;
    kind: "WORK" | "HOLIDAY";
    name: string;
    origin: string | null;
    destination: string;
    purpose: string | null;
    startDate: string;
    endDate: string;
    datesTentative: boolean;
    travellers: number;
    budget: number | null;
    status: "PLANNED" | "BOOKED" | "ACTIVE" | "DONE";
    costs: { kind: "FLIGHT" | "TRAIN" | "TAXI" | "HOTEL" | "FOOD" | "FUEL" | "ACTIVITY" | "OTHER"; label: string; date: string; amount: number; reimbursable: boolean; status: CostStatus }[];
  }[];
  vehicle: { name: string; make: string; model: string; year: number; registration: string; seller: string; purchaseDate: string; purchasePrice: number; insurer: string; insuranceUntil: string; roadTaxUntil: string };
  move: { name: string; fromAddress: string; toAddress: string; moveDate: string; oldLeaseEnd: string; costs: { kind: "MOVER" | "RENT" | "DEPOSIT" | "UTILITIES" | "CLEANING"; label: string; date: string; amount: number; status: "ESTIMATE" | "BOOKED" | "PAID" }[] };
  sale: { name: string; property: string; buyer: string; entity: string; price: number; startDate: string; completionDate: string; costs: { kind: "DEPOSIT" | "PROCEEDS" | "COMMISSION" | "LEGAL" | "DEED"; direction: "IN" | "OUT"; paidBy: "SELF" | "MANAGER" | "BUYER"; label: string; date: string; amount: number; status: "PENDING" | "PAID" | "RECEIVED" | "SETTLED" }[] };
  pensions: { country: string; provider: string; periodFrom: string; periodTo: string; yearsCounted: number; monthlyAmount: number; valuedAt: string; upliftPct: number; pensionAge: number; status: "DOCUMENTED" | "ESTIMATED" }[];
  netWorthItems: { kind: "CAR" | "ASSET" | "LIABILITY"; name: string; amount: number; asOf: string; note: string | null }[];
  /** Rules for /rules. `categorySlug` is a slug of default-categories.ts. */
  rules: { name: string; payee?: string; amountMin?: number; type?: "EXPENSE" | "INCOME"; categorySlug?: string; displayMerchant?: string; note?: string; tags?: string[] }[];
}

const OPENING: Record<DemoAccount, number> = { everyday: 2400, card: 0, savings: 6500, business: 4000 };

function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (n: number) => String(n).padStart(2, "0");
const cents = (n: number) => Math.round(n * 100) / 100;

export function buildDemo(today: Date = new Date()): DemoData {
  const rnd = random(2026);
  const between = (a: number, b: number) => cents(a + rnd() * (b - a));
  const oneOf = <T,>(list: T[]): T => list[Math.floor(rnd() * list.length)];
  const end = today.toISOString().slice(0, 10);
  const txns: DemoTxn[] = [];
  const balances: DemoData["balances"] = [];
  const y = today.getUTCFullYear();
  const m = today.getUTCMonth();

  for (let back = 12; back >= 0; back--) {
    const first = new Date(Date.UTC(y, m - back, 1));
    const days = new Date(Date.UTC(y, m - back + 1, 0)).getUTCDate();
    const prefix = `${first.getUTCFullYear()}-${pad(first.getUTCMonth() + 1)}-`;
    const winter = [11, 0, 1, 2].includes(first.getUTCMonth());
    const add = (day: number, merchant: string, amount: number, category: string | null, account: DemoAccount = "card", type: DemoTxn["type"] = "EXPENSE", tag?: DemoTag) => {
      txns.push({ date: prefix + pad(Math.min(day, days)), merchant, amount: cents(amount), type, category, account, ...(tag ? { tag } : {}) });
    };

    add(1, "Riverside Homes", 980, "rent", "everyday");
    add(3, "City Energy", winter ? between(118, 142) : between(62, 84), "utilities", "everyday");
    add(5, "Quicknet Internet", 34.9, "utilities", "everyday");
    add(8, "Bluebird Mobile", 18, "utilities", "everyday");
    add(2, "Metro Monthly Pass", 59, "transport");
    add(11, "Streambox", 12.99, "subscriptions");
    add(14, "Tunewave Music", 10.99, "subscriptions");
    add(20, "Anvil Gym", 39, "health");
    add(27, "Northwind Studio", 2850, "salary", "everyday", "INCOME");
    add(28, tr("To savings account"), 300, "transfers", "everyday");
    add(28, tr("From everyday account"), 300, "transfers", "savings", "INCOME");

    for (let d = 2; d <= days; d += 3 + Math.floor(rnd() * 3)) add(d, oneOf(["Green Basket", "Corner Market", "Harvest Foods"]), between(18, 74), "groceries");
    for (let i = 0; i < 6; i++) add(1 + Math.floor(rnd() * days), oneOf(["Cafe Lumen", "Noodle House", "Pizzeria Forno", "The Old Mill"]), between(6, 46), "dining");
    for (let i = 0; i < 2; i++) add(1 + Math.floor(rnd() * days), oneOf(["Parkside Cinema", "Book Nook", "Pixel Arcade"]), between(9, 32), "entertainment");
    for (let i = 0; i < 2; i++) add(1 + Math.floor(rnd() * days), oneOf(["Thread & Co", "Homeware Depot", "Gadget Garage"]), between(16, 95), "shopping");
    if (rnd() > 0.4) add(1 + Math.floor(rnd() * days), "Hilltop Pharmacy", between(7, 28), "health");
    if (rnd() > 0.5) add(1 + Math.floor(rnd() * days), "Swift Taxi", between(11, 29), "transport");
    if (back === 8) {
      add(6, "Sunny Air", 286, "travel", "card", "EXPENSE", "holiday");
      add(7, "Seaview Guesthouse", 540, "travel", "card", "EXPENSE", "holiday");
    }
    if (back === 5) add(9, "Rail Express", 128, "travel", "card", "EXPENSE", "work");
    add(16, "Harbour Fuel", between(48, 66), "transport", "card", "EXPENSE", "car");
    if (back === 6) add(10, "Safe Drive Insurance", 480, "utilities", "everyday", "EXPENSE", "car");

    // A small business account: invoices in, a few costs out.
    add(5, "Brightline Client", between(2900, 3500), "salary", "business", "INCOME");
    if (rnd() > 0.5) add(18, "Harbourview Client", between(600, 1400), "salary", "business", "INCOME");
    add(2, "Cloudhost", 28, "subscriptions", "business");
    add(3, "Coworking Hub", 180, "rent", "business");
    for (let i = 0; i < 2; i++) add(1 + Math.floor(rnd() * days), oneOf(["Office Supply Co", "Print Corner", "Gadget Garage"]), between(18, 120), "shopping", "business");
    if (back === 4) add(12, "Northwind Studio bonus", 900, "salary", "everyday", "INCOME");
    if (back === 1) {
      add(17, "Gadget Garage", 649, "shopping"); // one charge that stands out
      add(22, "Thread & Co refund", 45, "shopping", "card", "INCOME");
    }

    // The card is paid in full from the everyday account on the last day of the month.
    const bill = txns.filter((t) => t.account === "card" && t.date.startsWith(prefix)).reduce((s, t) => s + (t.type === "EXPENSE" ? t.amount : -t.amount), 0);
    add(days, tr("Card payment"), bill, "transfers", "everyday");
    add(days, tr("Payment received"), bill, "transfers", "card", "INCOME");
  }

  const past = txns.filter((t) => t.date <= end).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const t of past.filter((t) => t.category === "dining" || t.category === "shopping").slice(-3)) t.category = null; // something to review

  for (let back = 12; back >= 1; back--) {
    const asOf = new Date(Date.UTC(y, m - back + 1, 0)).toISOString().slice(0, 10);
    for (const account of ["everyday", "card", "savings", "business"] as const) {
      const flow = past.filter((t) => t.account === account && t.date <= asOf).reduce((s, t) => s + (t.type === "INCOME" ? t.amount : -t.amount), 0);
      balances.push({ account, asOf, balance: cents(OPENING[account] + flow) + 0 });
    }
  }

  const next = (day: number) => {
    const inMonth = (k: number) => new Date(Date.UTC(y, m + k, Math.min(day, new Date(Date.UTC(y, m + k + 1, 0)).getUTCDate()))).toISOString().slice(0, 10);
    return inMonth(0) > end ? inMonth(0) : inMonth(1);
  };
  const later = (months: number) => new Date(Date.UTC(y, m + months, 1)).toISOString().slice(0, 10);
  return {
    accounts: [
      { key: "everyday", name: tr("Everyday account"), type: "BANK", color: "#8fc3e6", company: null },
      { key: "card", name: tr("Credit card"), type: "CARD", color: "#ffa88c", company: null },
      { key: "savings", name: tr("Savings account"), type: "SAVINGS", color: "#6ee0c4", company: null },
      { key: "business", name: tr("Business account"), type: "BANK", color: "#f2c46b", company: "Example Studio" },
    ],
    budgets: { rent: 980, groceries: 420, utilities: 210, transport: 90, dining: 180, entertainment: 60, shopping: 150, subscriptions: 30, health: 70 },
    transactions: past,
    recurring: [
      { merchant: "Riverside Homes", amount: 980, type: "EXPENSE", category: "rent", account: "everyday", cadence: "MONTHLY", nextDate: next(1) },
      { merchant: "Quicknet Internet", amount: 34.9, type: "EXPENSE", category: "utilities", account: "everyday", cadence: "MONTHLY", nextDate: next(5) },
      { merchant: "Bluebird Mobile", amount: 18, type: "EXPENSE", category: "utilities", account: "everyday", cadence: "MONTHLY", nextDate: next(8) },
      { merchant: "Streambox", amount: 12.99, type: "EXPENSE", category: "subscriptions", account: "card", cadence: "MONTHLY", nextDate: next(11) },
      { merchant: "Tunewave Music", amount: 10.99, type: "EXPENSE", category: "subscriptions", account: "card", cadence: "MONTHLY", nextDate: next(14) },
      { merchant: "Anvil Gym", amount: 39, type: "EXPENSE", category: "health", account: "card", cadence: "MONTHLY", nextDate: next(20) },
      { merchant: "Northwind Studio", amount: 2850, type: "INCOME", category: "salary", account: "everyday", cadence: "MONTHLY", nextDate: next(27) },
    ],
    balances,
    goals: [
      { name: tr("Emergency fund"), target: 12000, targetDate: later(8), account: "savings" },
      { name: tr("Summer holiday"), target: 1800, targetDate: later(6), manualAmount: 650 },
    ],
    extras: buildExtras(y, m),
  };
}

/** The sample records for the optional pages. All names and figures are made up. */
function buildExtras(y: number, m: number): DemoExtras {
  const on = (back: number, day: number) => new Date(Date.UTC(y, m - back, day)).toISOString().slice(0, 10);
  const first = (months: number) => new Date(Date.UTC(y, m + months, 1)).toISOString().slice(0, 10);
  return {
    trips: [
      {
        key: "holiday", kind: "HOLIDAY", name: tr("Coast holiday"), origin: null, destination: "Northport", purpose: tr("Holiday"),
        startDate: on(8, 6), endDate: on(8, 13), datesTentative: false, travellers: 2, budget: 1500, status: "DONE",
        costs: [
          { kind: "FLIGHT", label: tr("Flights"), date: on(8, 6), amount: 286, reimbursable: false, status: "PAID" },
          { kind: "HOTEL", label: tr("Seaview Guesthouse, 7 nights"), date: on(8, 7), amount: 540, reimbursable: false, status: "PAID" },
          { kind: "FOOD", label: tr("Meals out"), date: on(8, 10), amount: 310, reimbursable: false, status: "PAID" },
          { kind: "ACTIVITY", label: tr("Boat trip"), date: on(8, 11), amount: 90, reimbursable: false, status: "PAID" },
        ],
      },
      {
        key: "holiday", kind: "HOLIDAY", name: tr("Mountain weekend"), origin: null, destination: "Highvale", purpose: tr("Holiday"),
        startDate: on(-3, 14), endDate: on(-3, 16), datesTentative: true, travellers: 2, budget: 600, status: "PLANNED",
        costs: [
          { kind: "HOTEL", label: tr("Cabin, 2 nights"), date: on(-3, 14), amount: 240, reimbursable: false, status: "PLANNED" },
          { kind: "FUEL", label: tr("Petrol"), date: on(-3, 14), amount: 60, reimbursable: false, status: "PLANNED" },
          { kind: "FOOD", label: tr("Food"), date: on(-3, 15), amount: 120, reimbursable: false, status: "PLANNED" },
        ],
      },
      {
        key: "work", kind: "WORK", name: tr("Client visit, Northport"), origin: tr("Home"), destination: "Northport", purpose: tr("Onsite"),
        startDate: on(5, 9), endDate: on(5, 10), datesTentative: false, travellers: 1, budget: null, status: "DONE",
        costs: [
          { kind: "TRAIN", label: tr("Train, return"), date: on(5, 9), amount: 128, reimbursable: true, status: "REIMBURSED" },
          { kind: "HOTEL", label: tr("Hotel, 1 night"), date: on(5, 9), amount: 96, reimbursable: true, status: "PAID" },
          { kind: "FOOD", label: tr("Dinner"), date: on(5, 9), amount: 38, reimbursable: false, status: "PAID" },
        ],
      },
    ],
    vehicle: {
      name: "Example Hatchback", make: "Example", model: "Hatchback", year: 2019, registration: "AB 1234", seller: "Harbour Motors",
      purchaseDate: on(24, 12), purchasePrice: 11800, insurer: "Safe Drive Insurance", insuranceUntil: first(5), roadTaxUntil: first(9),
    },
    move: {
      name: tr("Old flat to new flat"), fromAddress: tr("Old flat"), toAddress: tr("New flat"), moveDate: first(1), oldLeaseEnd: first(2),
      costs: [
        { kind: "MOVER", label: tr("Moving company"), date: first(1), amount: 650, status: "BOOKED" },
        { kind: "DEPOSIT", label: tr("Deposit for the new flat"), date: first(1), amount: 1960, status: "ESTIMATE" },
        { kind: "RENT", label: tr("Overlapping rent"), date: first(1), amount: 980, status: "ESTIMATE" },
        { kind: "UTILITIES", label: tr("Internet and power set-up"), date: first(1), amount: 120, status: "ESTIMATE" },
        { kind: "CLEANING", label: tr("Final clean of the old flat"), date: first(2), amount: 160, status: "ESTIMATE" },
      ],
    },
    sale: {
      name: tr("Example apartment"), property: "12 Example Street, flat 4", buyer: tr("Example buyer"), entity: "Example Holdings", price: 215000,
      startDate: on(4, 3), completionDate: first(2),
      costs: [
        { kind: "DEPOSIT", direction: "IN", paidBy: "BUYER", label: tr("Deposit from the buyer"), date: on(4, 20), amount: 21500, status: "RECEIVED" },
        { kind: "LEGAL", direction: "OUT", paidBy: "SELF", label: tr("Legal fees"), date: on(3, 15), amount: 1200, status: "PAID" },
        { kind: "COMMISSION", direction: "OUT", paidBy: "SELF", label: tr("Agent commission"), date: first(2), amount: 4300, status: "PENDING" },
        { kind: "DEED", direction: "OUT", paidBy: "MANAGER", label: tr("Copies of the deed"), date: on(2, 8), amount: 85, status: "PAID" },
        { kind: "PROCEEDS", direction: "IN", paidBy: "BUYER", label: tr("Balance on completion"), date: first(2), amount: 193500, status: "PENDING" },
      ],
    },
    pensions: [
      { country: "PT", provider: "Example National Pension", periodFrom: "2005-01-01", periodTo: "2012-12-31", yearsCounted: 8, monthlyAmount: 212.4, valuedAt: on(10, 1), upliftPct: 4.5, pensionAge: 66, status: "DOCUMENTED" },
      { country: "FR", provider: "Example Retirement Fund", periodFrom: "2013-01-01", periodTo: "2018-06-30", yearsCounted: 5.5, monthlyAmount: 143.1, valuedAt: on(9, 1), upliftPct: 3, pensionAge: 64, status: "ESTIMATED" },
    ],
    netWorthItems: [
      { kind: "CAR", name: "Example Hatchback", amount: 8200, asOf: on(12, 1), note: tr("Rough resale value") },
      { kind: "ASSET", name: tr("Index fund"), amount: 9400, asOf: on(12, 1), note: null },
      { kind: "LIABILITY", name: tr("Car loan"), amount: 3100, asOf: on(12, 1), note: null },
    ],
    rules: [
      { name: tr("Streaming"), payee: "Streambox", displayMerchant: "Streambox", tags: ["streaming"] },
      { name: tr("Taxis"), payee: "Taxi", categorySlug: "transport", tags: ["taxi"] },
      { name: tr("Large purchases"), amountMin: 500, type: "EXPENSE", note: tr("Keep the receipt"), tags: ["large"] },
    ],
  };
}
