import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";
import { createDefaultCategories, DEFAULT_CATEGORIES } from "../src/lib/default-categories";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

async function main() {
  // ── Admin user ────────────────────────────────────────────────────
  // For development only; the app itself starts on its setup page. No default password,
  // because a password printed in a public repository is no password.
  const seedPassword = process.env.SEED_ADMIN_PASSWORD;
  if (!seedPassword || seedPassword.length < 12) {
    throw new Error(
      "SEED_ADMIN_PASSWORD must be set (12+ characters) — the seed has no default password",
    );
  }
  const passwordHash = await bcrypt.hash(seedPassword, 12);
  const user = await prisma.user.upsert({
    where: { email: "admin@example.com" },
    update: {},
    create: {
      email: "admin@example.com",
      passwordHash,
      name: "Example User",
      role: "admin",
    },
  });
  console.log(`✓ user: ${user.email}`);

  if ((await prisma.category.count({ where: { userId: user.id } })) === 0) {
    await prisma.$transaction((tx) => createDefaultCategories(tx, user.id));
    console.log(`✓ ${DEFAULT_CATEGORIES.length} default categories`);
  }

  console.log("\nSeed complete. Login: admin@example.com with SEED_ADMIN_PASSWORD");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
