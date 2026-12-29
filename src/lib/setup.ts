import { randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { hashPassword } from "./auth";
import { createDefaultCategories } from "./default-categories";
import { buildDemo, type DemoAccount, type DemoTag } from "./demo-data";
import { MODULE_KEYS } from "./modules";
import { snapshotMonth } from "./net-worth-data";
import { prisma } from "./prisma";
import { translateStored } from "./translate-stored";
import { isLanguage, language } from "./i18n";

/** The demo is a user of its own: removing it removes every demo row with it, and nothing else. */
export const DEMO_ROLE = "demo";
const DEMO_EMAIL = "demo@example.com";

/** First start = nobody has created a login yet. The demo user does not count. */
export async function needsSetup(): Promise<boolean> {
  return (await prisma.user.count({ where: { role: { not: DEMO_ROLE } } })) === 0;
}

export class SetupDoneError extends Error {}

/** One setup at a time, and none after the first login exists: two clicks must not create two owners. */
async function guarded<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(710001)`;
      if ((await tx.user.count({ where: { role: { not: DEMO_ROLE } } })) > 0) throw new SetupDoneError();
      return work(tx);
    },
    { timeout: 60_000, maxWait: 10_000 },
  );
}

export interface SetupUser {
  id: string;
  email: string;
}

/** The owner's login with empty books. The demo, if there was one, is deleted. */
export async function createOwner(email: string, password: string, mainCurrency = "EUR"): Promise<SetupUser> {
  const passwordHash = await hashPassword(password);
  return guarded(async (tx) => {
    await tx.user.deleteMany({ where: { role: DEMO_ROLE } });
    const user = await tx.user.create({ data: { email: email.trim().toLowerCase(), passwordHash, mainCurrency, language: language() }, select: { id: true, email: true } });
    await createDefaultCategories(tx, user.id);
    return user;
  });
}

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** The demo user with its data; an existing one is opened again. Nobody can sign in with a password: it is random and not kept. */
export async function openDemo(today: Date = new Date()): Promise<SetupUser> {
  const user = await createDemo(today);
  // The net worth chart needs one stored figure per month. Best effort: the live figure shows without them.
  for (let back = 6; back >= 1; back--) {
    const month = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 1)).toISOString().slice(0, 10);
    await snapshotMonth(user.id, month, today).catch(() => undefined);
  }
  return user;
}

async function createDemo(today: Date): Promise<SetupUser> {
  const passwordHash = await hashPassword(randomBytes(32).toString("hex"));
  return guarded(async (tx) => {
    const there = await tx.user.findUnique({ where: { email: DEMO_EMAIL }, select: { id: true, email: true, role: true, language: true } });
    if (there?.role === DEMO_ROLE) {
      await translateStored(tx, there, isLanguage(there.language) ? there.language : "en", language());
      await tx.user.update({ where: { id: there.id }, data: { language: language() } });
      return { id: there.id, email: there.email };
    }

    const demo = buildDemo(today);
    const user = await tx.user.create({ data: { email: DEMO_EMAIL, passwordHash, role: DEMO_ROLE, name: "Demo", modules: [...MODULE_KEYS], language: language() }, select: { id: true, email: true } });
    const userId = user.id;
    const category = await createDefaultCategories(tx, userId, demo.budgets);
    const account = {} as Record<DemoAccount, string>;
    for (const [i, { key, ...a }] of demo.accounts.entries()) {
      account[key] = (await tx.account.create({ data: { userId, ...a, institution: "Demo Bank", sortOrder: i }, select: { id: true } })).id;
    }

    // Sample records for the optional pages, so every page of the demo shows something.
    const x = demo.extras;
    const tagIds: Record<DemoTag, string> = { car: "", holiday: "", work: "" };
    const vehicle = await tx.vehicle.create({
      data: { userId, name: x.vehicle.name, make: x.vehicle.make, model: x.vehicle.model, year: x.vehicle.year, registration: x.vehicle.registration, seller: x.vehicle.seller,
        purchaseDate: day(x.vehicle.purchaseDate), purchasePrice: x.vehicle.purchasePrice, insurer: x.vehicle.insurer, insuranceUntil: day(x.vehicle.insuranceUntil), roadTaxUntil: day(x.vehicle.roadTaxUntil) },
      select: { id: true },
    });
    tagIds.car = vehicle.id;
    for (const trip of x.trips) {
      const row = await tx.trip.create({
        data: { userId, kind: trip.kind, name: trip.name, origin: trip.origin, destination: trip.destination, purpose: trip.purpose, startDate: day(trip.startDate), endDate: day(trip.endDate),
          datesTentative: trip.datesTentative, travellers: trip.travellers, budget: trip.budget, status: trip.status,
          costs: { create: trip.costs.map((c) => ({ userId, kind: c.kind, label: c.label, date: day(c.date), amount: c.amount, reimbursable: c.reimbursable, status: c.status })) } },
        select: { id: true },
      });
      if (!tagIds[trip.key] || trip.status === "DONE") tagIds[trip.key] = row.id;
    }
    await tx.move.create({
      data: { userId, name: x.move.name, fromAddress: x.move.fromAddress, toAddress: x.move.toAddress, moveDate: day(x.move.moveDate), oldLeaseEnd: day(x.move.oldLeaseEnd), status: "BOOKED",
        costs: { create: x.move.costs.map((c) => ({ userId, kind: c.kind, label: c.label, date: day(c.date), amount: c.amount, status: c.status })) } },
    });
    await tx.sale.create({
      data: { userId, name: x.sale.name, property: x.sale.property, buyer: x.sale.buyer, entity: x.sale.entity, price: x.sale.price, startDate: day(x.sale.startDate), completionDate: day(x.sale.completionDate), status: "DEPOSIT_PAID",
        costs: { create: x.sale.costs.map((c) => ({ userId, kind: c.kind, direction: c.direction, paidBy: c.paidBy, label: c.label, date: day(c.date), amount: c.amount, status: c.status })) } },
    });
    await tx.pensionEntitlement.createMany({
      data: x.pensions.map((p) => ({ userId, country: p.country, provider: p.provider, periodFrom: day(p.periodFrom), periodTo: day(p.periodTo), yearsCounted: p.yearsCounted,
        monthlyAmount: p.monthlyAmount, valuedAt: day(p.valuedAt), upliftPct: p.upliftPct, pensionAge: p.pensionAge, status: p.status })),
    });
    await tx.netWorthItem.createMany({
      data: x.netWorthItems.map((n) => ({ userId, kind: n.kind, name: n.name, amount: n.amount, asOf: day(n.asOf), note: n.note, vehicleId: n.kind === "CAR" ? vehicle.id : null })),
    });
    for (const [i, r] of x.rules.entries()) {
      await tx.txnRule.create({
        data: {
          userId, name: r.name, priority: i, stopProcessing: false,
          conditions: { ...(r.payee ? { payee: { op: "contains", value: r.payee } } : {}), ...(r.amountMin != null ? { amountMin: r.amountMin } : {}), ...(r.type ? { type: r.type } : {}) },
          actions: { ...(r.categorySlug ? { categoryId: category[r.categorySlug] } : {}), ...(r.displayMerchant ? { displayMerchant: r.displayMerchant } : {}), ...(r.note ? { note: r.note } : {}), ...(r.tags ? { tags: r.tags } : {}) },
        },
      });
    }
    await tx.transaction.createMany({
      data: demo.transactions.map((t) => ({
        userId, accountId: account[t.account], categoryId: t.category ? category[t.category] : null, type: t.type,
        amount: t.amount, date: day(t.date), merchant: t.merchant, reviewed: t.category != null,
        tripId: t.tag === "holiday" || t.tag === "work" ? tagIds[t.tag] : null, vehicleId: t.tag === "car" ? tagIds.car : null,
      })),
    });
    await tx.recurringRule.createMany({
      data: demo.recurring.map((r) => ({
        userId, categoryId: category[r.category], accountId: account[r.account], merchant: r.merchant, amount: r.amount, type: r.type, cadence: r.cadence, nextDate: day(r.nextDate), anchorDay: day(r.nextDate).getUTCDate(),
      })),
    });
    await tx.accountBalance.createMany({ data: demo.balances.map((b) => ({ userId, accountId: account[b.account], asOf: day(b.asOf), balance: b.balance, source: "demo" })) });
    for (const [i, g] of demo.goals.entries()) {
      await tx.goal.create({
        data: {
          userId, name: g.name, target: g.target, targetDate: day(g.targetDate), sortOrder: i,
          source: g.account ? "ACCOUNT" : "MANUAL", accountId: g.account ? account[g.account] : null, manualAmount: g.manualAmount ?? null,
        },
      });
    }
    return user;
  });
}
