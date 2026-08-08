// Idempotent dev fixture for the Recette243 POS backend — upserts so
// re-running it never duplicates rows. Mirrors the existing
// scripts/seed-dev.ts pattern (bcrypt-hash before upsert, never plaintext).
//
// Run with: pnpm --filter frontend run seed:pos-dev
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

// hashPin (src/lib/server/auth/pin.ts) is guarded by `import 'server-only'`,
// which throws when loaded outside Next's bundler (this script runs under
// bare tsx) — mirrors seed-dev.ts's own precedent of hashing inline with
// bcryptjs instead of importing the server-only-guarded helper.
const PIN_BCRYPT_COST = 12;
function hashPin(plain: string): Promise<string> {
  return bcrypt.hash(plain, PIN_BCRYPT_COST);
}

const PATRON_EMAIL = 'patron@recette243.test';
const PATRON_PASSWORD = 'ChangeMe123!';
const COMMERCE_SLUG = 'depot-mbote';

const PRODUCTS = [
  { name: 'Coca-Cola 50cl', price: 1500, trackStock: true, stock: 48 },
  { name: 'Primus 65cl', price: 2000, trackStock: true, stock: 12 },
  { name: 'Fanta Orange', price: 1500, trackStock: true, stock: 5 },
  { name: 'Eau Minérale', price: 500, trackStock: false, stock: 0 },
  { name: 'Skol 33cl', price: 1200, trackStock: true, stock: 30, active: false },
];

async function main() {
  const patron = await prisma.user.upsert({
    where: { email: PATRON_EMAIL },
    update: {},
    create: {
      email: PATRON_EMAIL,
      passwordHash: await bcrypt.hash(PATRON_PASSWORD, 12),
      emailVerifiedAt: new Date(),
      name: 'Patron Dépôt Mbote',
    },
  });

  const org = await prisma.organization.upsert({
    where: { slug: COMMERCE_SLUG },
    update: {},
    create: { slug: COMMERCE_SLUG, name: 'Dépôt Mbote', ownerId: patron.id },
  });

  await prisma.organizationMember.upsert({
    where: { organizationId_userId: { organizationId: org.id, userId: patron.id } },
    update: {},
    create: { organizationId: org.id, userId: patron.id, role: 'OWNER' },
  });

  const commerce = await prisma.commerce.upsert({
    where: { slug: COMMERCE_SLUG },
    update: {},
    create: { slug: COMMERCE_SLUG, name: 'Dépôt Mbote', organizationId: org.id },
  });

  const existingPatronEmployee = await prisma.posEmployee.findFirst({
    where: { commerceId: commerce.id, role: 'PATRON' },
  });
  if (!existingPatronEmployee) {
    await prisma.posEmployee.create({
      data: {
        commerceId: commerce.id,
        name: 'Patron',
        role: 'PATRON',
        pinHash: await hashPin('1234'),
      },
    });
  }

  const existingVendeur = await prisma.posEmployee.findFirst({
    where: { commerceId: commerce.id, role: 'VENDEUR' },
  });
  if (!existingVendeur) {
    await prisma.posEmployee.create({
      data: {
        commerceId: commerce.id,
        name: 'Vendeur',
        role: 'VENDEUR',
        pinHash: await hashPin('5678'),
      },
    });
  }

  for (const p of PRODUCTS) {
    const existing = await prisma.product.findFirst({
      where: { commerceId: commerce.id, name: p.name },
    });
    if (!existing) {
      await prisma.product.create({
        data: {
          commerceId: commerce.id,
          name: p.name,
          price: p.price,
          trackStock: p.trackStock,
          stock: p.stock,
          active: p.active ?? true,
        },
      });
    }
  }

  console.log(`Seeded commerce "${COMMERCE_SLUG}" — PATRON pin 1234, VENDEUR pin 5678`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
