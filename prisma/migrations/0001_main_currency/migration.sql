-- The currency totals are shown in, and the currency of every stored amount that had none (all of them were EUR).
ALTER TABLE "users" ADD COLUMN "main_currency" TEXT NOT NULL DEFAULT 'EUR';
ALTER TABLE "categories" ADD COLUMN "budget_currency" TEXT NOT NULL DEFAULT 'EUR';
ALTER TABLE "goals" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'EUR';
ALTER TABLE "trips" ADD COLUMN "budget_currency" TEXT NOT NULL DEFAULT 'EUR';
ALTER TABLE "net_worth_snapshots" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'EUR';
