# Recette243 POS — Backend (Prisma + PIN Auth + Multi-tenant) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the 5 already-built `/pos/*` UI screens (Login, Vente, Produits, Dashboard, Rapports) a real, multi-tenant backend: Prisma models for `Commerce`/`Product`/`Sale`/`SaleItem` layered on the starter's existing `Organization` primitive, a dedicated PIN-based auth flow for POS floor staff (separate from the app's email/OAuth auth), and tenant-isolated API routes under `/api/pos/[commerceSlug]/*`.

**Architecture:** `Commerce` is a 1:1 satellite of the starter's generic `Organization` model (adds POS-specific fields without touching the protected multi-tenancy primitive). POS staff are a **new, separate identity type** (`PosEmployee`) — not `User` rows — because they authenticate with a 4-digit PIN only and never need email/password/OAuth; the Organization **owner** stays a normal `User` for billing/back-office. Every `/api/pos/[commerceSlug]/*` route re-derives the `Commerce` from the URL slug and cross-checks it against the authenticated employee's `commerceId` from their JWT — mismatch → 404 (never 403), so tenant existence never leaks, mirroring the starter's existing `requireOrgRole` pattern. Financial correctness (stock counts, sale totals) is enforced server-side inside `Serializable` Prisma transactions guarded by Postgres advisory locks, mirroring the starter's battle-tested `withdrawals/lock.ts` pattern — never trust client-sent prices/stock.

**Tech Stack:** Next.js 16 (App Router Route Handlers), Prisma 5 + Postgres (Neon), `jose` (JWT), `bcryptjs` (PIN hashing — reuses the existing `hashPin`/`verifyPin` helper), Zod, Vitest + `vitest-mock-extended`.

## Global Constraints

- Every Route Handler MUST `export const runtime = 'nodejs'` (CLAUDE.md invariant; enforced by `runtime-enforcement.test.ts`).
- Payment/money amounts are integers in the smallest currency unit — never decimals. Commerce currency defaults to `"CDF"` (Congolese Franc — the Banani designs render amounts as `"FC"`).
- **NEVER modify** these protected files — only import/reuse their exports: `frontend/src/lib/server/auth.ts`, `crypto.ts`, `logger.ts`, `redis.ts`, `rate-limit-store.ts`, `slug.ts`, `zod-helpers.ts`, `frontend/src/lib/server/middleware/index.ts`, `require-admin.ts`, `require-org-role.ts`, `frontend/src/lib/server/withdrawals/lock.ts`, `frontend/src/lib/api.ts`, `frontend/src/lib/server/observability/request-context.ts`. New POS-specific logic goes in **new sibling files** modeled on these, exactly like the starter's own `oauth/google.ts` pattern for adding new OAuth providers.
- Mutating routes reached via a browser session need CSRF (`x-csrf-token` header vs. cookie, double-submit). **Login routes are the one exception** — no prior session exists yet to protect, matching the existing `/api/auth/login` route which also skips `verifyCsrf`.
- Cross-tenant access attempts return **404, not 403** (don't leak whether a `commerceSlug` exists) — mirrors `requireOrgRole`.
- Every new DB write path that touches money or stock uses a `Prisma.TransactionClient` with `isolationLevel: Serializable` plus a `pg_advisory_xact_lock(hashtext(...))` acquired as the **first** awaited statement in the transaction (CLAUDE.md "advisory-lock withdrawals" invariant, generalized here to stock).
- **POS employee access tokens are shift-length (12h), not the 15m used by the main app's `auth.ts`.** A vendeur must never be forced to re-enter their PIN mid-service between two customers — confirmed explicitly by the user before Étape 1 starts. This is a deliberate divergence from the main auth's short-access/silent-refresh pattern, not an oversight.
- `pnpm format && pnpm lint && pnpm typecheck && pnpm test` must stay green after every task; run `pnpm build` at the end of each Étape.

---

## Étape 0 — Fondations Prisma (schéma, migration, seed)

### Task 1: Prisma schema — Commerce / PosEmployee / Product / Sale / SaleItem

**Files:**
- Modify: `frontend/prisma/schema.prisma` (append new models; add one relation line to the existing `Organization` model)

**Interfaces:**
- Produces: Prisma models `Commerce`, `PosEmployee`, `Product`, `Sale`, `SaleItem` and their generated `@prisma/client` types, consumed by every task in Étapes 1–4.

- [ ] **Step 1: Add the `commerce` back-relation to the existing `Organization` model**

Find the `Organization` model (`frontend/prisma/schema.prisma`, currently ends at the `@@index([ownerId])` line) and add one field — do not touch any other line of this model (CLAUDE.md: "do not rename the generic models"):

```prisma
model Organization {
  id        String   @id @default(cuid())
  slug      String   @unique
  name      String
  ownerId   String
  owner     User     @relation("OrgOwner", fields: [ownerId], references: [id], onDelete: Restrict)
  members   OrganizationMember[]
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  commerce  Commerce?

  @@index([ownerId])
}
```

- [ ] **Step 2: Append the POS domain models at the end of `schema.prisma`**

```prisma
// ───────────────────────────────────────────────────────────────────────
// Recette243 POS — opt-in domain models layered on the generic
// Organization multi-tenancy primitive (CLAUDE.md: "apps that need orgs
// add organizationId case by case").
//
// Commerce is the 1:1 POS satellite of one Organization (one depot).
// PosEmployee is a SEPARATE identity type from User: floor staff
// authenticate with a 4-digit PIN only (see lib/server/pos/session.ts)
// and never need an email/password/OAuth account. The Organization
// OWNER keeps a normal User account (email/password) for billing and the
// app-wide admin back-office — PosEmployee rows with role="PATRON" are
// how that same person operates the register day-to-day.
// ───────────────────────────────────────────────────────────────────────
model Commerce {
  id             String       @id @default(cuid())
  slug           String       @unique
  name           String
  organizationId String       @unique
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  currency       String       @default("CDF") // ISO 4217 — Congolese Franc, rendered "FC" in the UI
  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt

  employees PosEmployee[]
  products  Product[]
  sales     Sale[]

  @@index([organizationId])
}

// PIN is bcrypt-hashed at cost 12 via the existing lib/server/auth/pin.ts
// hashPin/verifyPin helper (same cost as auth.ts:137 hashPassword — CD-01
// timing-consistency reasoning applies here too). Lockout state lives on
// the row itself (see lib/server/pos/pin-lockout.ts) rather than Redis,
// since POS teams are small (a handful of employees per commerce) and the
// login route already re-reads employees from the DB per attempt.
model PosEmployee {
  id             String    @id @default(cuid())
  commerceId     String
  commerce       Commerce  @relation(fields: [commerceId], references: [id], onDelete: Cascade)
  name           String
  role           String    @default("VENDEUR") // PATRON | VENDEUR — PATRON rank > VENDEUR
  pinHash        String
  active         Boolean   @default(true)
  pinAttempts    Int       @default(0)
  pinLockedUntil DateTime?
  createdAt      DateTime  @default(now())
  updatedAt      DateTime  @updatedAt

  sales Sale[]

  @@index([commerceId])
  @@index([commerceId, active])
}

model Product {
  id                String   @id @default(cuid())
  commerceId        String
  commerce          Commerce @relation(fields: [commerceId], references: [id], onDelete: Cascade)
  name              String
  price             Int // smallest currency unit — never a decimal (CLAUDE.md invariant)
  trackStock        Boolean  @default(false)
  stock             Int      @default(0)
  lowStockThreshold Int      @default(10)
  active            Boolean  @default(true)
  createdAt         DateTime @default(now())
  updatedAt         DateTime @updatedAt

  saleItems SaleItem[]

  @@index([commerceId])
  @@index([commerceId, active])
}

// totalAmount is the server-computed sum of SaleItem.subtotal — never
// trust a client-sent total (mirrors the Order/Withdrawal integer-amount
// invariant). employeeId uses onDelete: Restrict so a sale's audit trail
// survives even if the employee row is later deactivated/removed.
model Sale {
  id          String      @id @default(cuid())
  commerceId  String
  commerce    Commerce    @relation(fields: [commerceId], references: [id], onDelete: Cascade)
  employeeId  String
  employee    PosEmployee @relation(fields: [employeeId], references: [id], onDelete: Restrict)
  totalAmount Int
  currency    String      @default("CDF")
  createdAt   DateTime    @default(now())

  items SaleItem[]

  @@index([commerceId, createdAt])
  @@index([employeeId, createdAt])
}

// productName/unitPrice are snapshots taken at sale time — a later price
// change or product rename must never rewrite historical sales.
model SaleItem {
  id          String   @id @default(cuid())
  saleId      String
  sale        Sale     @relation(fields: [saleId], references: [id], onDelete: Cascade)
  productId   String
  product     Product  @relation(fields: [productId], references: [id], onDelete: Restrict)
  productName String
  unitPrice   Int
  quantity    Int
  subtotal    Int

  @@index([saleId])
  @@index([productId])
}
```

- [ ] **Step 3: Regenerate the Prisma client and confirm the schema is valid**

Run: `pnpm --filter frontend exec prisma validate`
Expected: `The schema at prisma\schema.prisma is valid 🚀`

Run: `pnpm --filter frontend exec prisma generate`
Expected: `✔ Generated Prisma Client`

- [ ] **Step 4: Commit**

```bash
git add frontend/prisma/schema.prisma
git commit -m "feat(pos): add Commerce/PosEmployee/Product/Sale/SaleItem models"
```

---

### Task 2: Versioned migration

**Files:**
- Create (generated by Prisma): `frontend/prisma/migrations/<timestamp>_pos_commerce_product_sale/migration.sql`

**Interfaces:**
- Consumes: the schema from Task 1.
- Produces: the actual Postgres tables. Every later task that runs against a real DB (seed script, manual testing) depends on this migration having been applied.

- [ ] **Step 1: Generate and apply the migration against your dev database**

Run: `pnpm db:migrate:dev --name pos_commerce_product_sale`
Expected: Prisma prints the new migration folder name and `Your database is now in sync with your schema.`

- [ ] **Step 2: Verify migration status is clean**

Run: `pnpm db:migrate:status`
Expected: `Database schema is up to date!`

- [ ] **Step 3: Commit the generated migration folder**

```bash
git add frontend/prisma/migrations
git commit -m "feat(pos): migration for Commerce/PosEmployee/Product/Sale/SaleItem"
```

---

### Task 3: Dev seed script for a sample commerce

**Files:**
- Create: `frontend/scripts/seed-pos-dev.ts`
- Modify: `frontend/package.json:11-27` (add `"seed:pos-dev"` script next to the existing `"seed:dev"` entry)

**Interfaces:**
- Consumes: Prisma models from Task 1 (`Organization`, `Commerce`, `PosEmployee`, `Product`), `hashPin` from `@/lib/server/auth/pin`.
- Produces: a runnable dev fixture — Organization `depot-mbote` owned by a fresh `patron@recette243.test` User, Commerce `depot-mbote`, two `PosEmployee` rows (PATRON pin `1234`, VENDEUR pin `5678`), 5 `Product` rows matching the Banani mock data. Task 20 (login wiring) and every manual QA pass in Étape 5 depends on this fixture existing.

- [ ] **Step 1: Write the seed script**

```typescript
// frontend/scripts/seed-pos-dev.ts
//
// Idempotent dev fixture for the Recette243 POS backend — upserts so
// re-running it never duplicates rows. Mirrors the existing
// scripts/seed-dev.ts pattern (bcrypt-hash before upsert, never plaintext).
//
// Run with: pnpm --filter frontend run seed:pos-dev
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { hashPin } from '../src/lib/server/auth/pin';

const prisma = new PrismaClient();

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
```

- [ ] **Step 2: Add the package.json script**

In `frontend/package.json`, add a line next to the existing `"seed:dev"` entry (around line 20):

```json
    "seed:pos-dev": "tsx --env-file-if-exists=.env --env-file-if-exists=.env.local scripts/seed-pos-dev.ts",
```

- [ ] **Step 3: Run it against your dev database**

Run: `pnpm --filter frontend run seed:pos-dev`
Expected: `Seeded commerce "depot-mbote" — PATRON pin 1234, VENDEUR pin 5678`

- [ ] **Step 4: Verify in Prisma Studio (optional but recommended)**

Run: `pnpm db:studio`
Expected: `Commerce`, `PosEmployee` (2 rows), `Product` (5 rows) tables are populated.

- [ ] **Step 5: Commit**

```bash
git add frontend/scripts/seed-pos-dev.ts frontend/package.json
git commit -m "feat(pos): dev seed script for a sample commerce"
```

---

## Étape 1 — Auth PIN dédiée

### Task 4: POS session primitives (cookies + JWT)

**Files:**
- Create: `frontend/src/lib/server/pos/session.ts`
- Test: `frontend/src/lib/server/pos/session.test.ts`

**Interfaces:**
- Consumes: `JWT_SECRET_BYTES` (exported from the protected `@/lib/server/auth` — read-only import, never modify that file).
- Produces (consumed by Tasks 6, 7, 8, 9, 10):
  - `POS_ACCESS_COOKIE: string`, `POS_REFRESH_COOKIE: string`, `POS_CSRF_COOKIE: string`
  - `interface PosAccessPayload { sub: string; commerceId: string; role: 'PATRON' | 'VENDEUR' }`
  - `createPosAccessToken(payload: PosAccessPayload): Promise<string>`
  - `createPosRefreshToken(employeeId: string, commerceId: string): Promise<string>`
  - `verifyPosAccessToken(token: string): Promise<PosAccessPayload | null>`
  - `verifyPosRefreshToken(token: string): Promise<{ sub: string; commerceId: string } | null>`
  - `setPosAuthCookies(access: string, refresh: string): Promise<void>`
  - `clearPosAuthCookies(): Promise<void>`
  - `setPosCsrfCookie(): Promise<string>`
  - `clearPosCsrfCookie(): Promise<void>`
  - `verifyPosCsrf(req: NextRequest): NextResponse | null`

- [ ] **Step 1: Write the failing tests**

```typescript
// frontend/src/lib/server/pos/session.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockNextCookies, __cookieStore } from '@/test-utils/mock-cookies';

mockNextCookies();

vi.stubEnv('JWT_SECRET', 'a'.repeat(48));

import {
  createPosAccessToken,
  createPosRefreshToken,
  verifyPosAccessToken,
  verifyPosRefreshToken,
  setPosAuthCookies,
  clearPosAuthCookies,
  POS_ACCESS_COOKIE,
  POS_REFRESH_COOKIE,
  verifyPosCsrf,
  POS_CSRF_COOKIE,
} from './session';
import { NextRequest } from 'next/server';

beforeEach(() => {
  __cookieStore.clear();
});

describe('POS access/refresh tokens', () => {
  it('round-trips an access token payload', async () => {
    const token = await createPosAccessToken({
      sub: 'emp_1',
      commerceId: 'com_1',
      role: 'VENDEUR',
    });
    const payload = await verifyPosAccessToken(token);
    expect(payload).toEqual({ sub: 'emp_1', commerceId: 'com_1', role: 'VENDEUR' });
  });

  it('rejects a refresh token passed to verifyPosAccessToken (type confusion guard)', async () => {
    const refresh = await createPosRefreshToken('emp_1', 'com_1');
    const payload = await verifyPosAccessToken(refresh);
    expect(payload).toBeNull();
  });

  it('round-trips a refresh token', async () => {
    const token = await createPosRefreshToken('emp_1', 'com_1');
    const payload = await verifyPosRefreshToken(token);
    expect(payload).toEqual({ sub: 'emp_1', commerceId: 'com_1' });
  });

  it('rejects garbage tokens', async () => {
    expect(await verifyPosAccessToken('not-a-jwt')).toBeNull();
    expect(await verifyPosRefreshToken('not-a-jwt')).toBeNull();
  });
});

describe('POS auth cookies', () => {
  it('sets access+refresh cookies with distinct names from the main app auth cookies', async () => {
    await setPosAuthCookies('access-tok', 'refresh-tok');
    expect(__cookieStore.get(POS_ACCESS_COOKIE)?.value).toBe('access-tok');
    expect(__cookieStore.get(POS_REFRESH_COOKIE)?.value).toBe('refresh-tok');
    expect(POS_ACCESS_COOKIE).not.toBe('app-token');
    expect(POS_REFRESH_COOKIE).not.toBe('app-refresh');
  });

  it('clears both cookies', async () => {
    await setPosAuthCookies('a', 'b');
    await clearPosAuthCookies();
    expect(__cookieStore.get(POS_ACCESS_COOKIE)?.value).toBe('');
    expect(__cookieStore.get(POS_REFRESH_COOKIE)?.value).toBe('');
  });
});

describe('verifyPosCsrf', () => {
  it('allows GET without a CSRF header', () => {
    const req = new NextRequest('http://localhost/api/pos/depot-mbote/products', {
      method: 'GET',
    });
    expect(verifyPosCsrf(req)).toBeNull();
  });

  it('rejects POST with no x-csrf-token header', () => {
    const req = new NextRequest('http://localhost/api/pos/depot-mbote/sales', {
      method: 'POST',
    });
    const res = verifyPosCsrf(req);
    expect(res).not.toBeNull();
    expect(res!.status).toBe(403);
  });

  it('rejects POST when header does not match the cookie', () => {
    const req = new NextRequest('http://localhost/api/pos/depot-mbote/sales', {
      method: 'POST',
      headers: { 'x-csrf-token': 'wrong', cookie: `${POS_CSRF_COOKIE}=right` },
    });
    const res = verifyPosCsrf(req);
    expect(res!.status).toBe(403);
  });

  it('allows POST when header matches the cookie', () => {
    const req = new NextRequest('http://localhost/api/pos/depot-mbote/sales', {
      method: 'POST',
      headers: { 'x-csrf-token': 'right', cookie: `${POS_CSRF_COOKIE}=right` },
    });
    expect(verifyPosCsrf(req)).toBeNull();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter frontend exec vitest run src/lib/server/pos/session.test.ts`
Expected: FAIL — `Cannot find module './session'`

- [ ] **Step 3: Implement `session.ts`**

```typescript
// frontend/src/lib/server/pos/session.ts
//
// POS-scoped auth session — deliberately separate from the protected
// frontend/src/lib/server/auth.ts (own cookie namespace, own JWT `type`
// discriminator) so a PosEmployee session and a User email/OAuth session
// can coexist in the same browser (e.g. the patron logged into /admin AND
// operating the register on the same device) without cookie collisions.
//
// Reuses JWT_SECRET_BYTES from the protected auth.ts (already validated
// for length/placeholder at module load there) instead of re-validating
// the secret here — DRY, and auth.ts is imported transitively by nearly
// every route anyway.
import 'server-only';
import crypto from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';
import { JWT_SECRET_BYTES } from '@/lib/server/auth';

const COOKIE_PREFIX = process.env.COOKIE_PREFIX || 'app';
export const POS_ACCESS_COOKIE = `${COOKIE_PREFIX}-pos-access`;
export const POS_REFRESH_COOKIE = `${COOKIE_PREFIX}-pos-refresh`;
export const POS_CSRF_COOKIE = `${COOKIE_PREFIX}-pos-csrf`;
const POS_CSRF_HEADER = 'x-csrf-token';

// Access token is deliberately shift-length, not the 15m used by the
// protected auth.ts. A vendeur must never be forced to re-enter their PIN
// between two customers mid-service (explicit user requirement). The
// refresh token exists as a safety net beyond one shift (device left
// logged in overnight, etc.) — it is NOT the primary re-auth mechanism
// here the way it is for the main app's short-lived web sessions.
const ACCESS_TOKEN_EXPIRY = '12h';
const REFRESH_TOKEN_EXPIRY = '7d';
const ACCESS_COOKIE_MAX_AGE = 12 * 60 * 60;
const REFRESH_COOKIE_MAX_AGE = 7 * 24 * 60 * 60;
const CSRF_COOKIE_MAX_AGE = REFRESH_COOKIE_MAX_AGE;

function isProd(): boolean {
  return process.env.NODE_ENV === 'production';
}

export type PosRole = 'PATRON' | 'VENDEUR';

export interface PosAccessPayload {
  sub: string;
  commerceId: string;
  role: PosRole;
}

export async function createPosAccessToken(payload: PosAccessPayload): Promise<string> {
  return new SignJWT({ ...payload, type: 'pos_access' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(ACCESS_TOKEN_EXPIRY)
    .sign(JWT_SECRET_BYTES);
}

export async function createPosRefreshToken(
  employeeId: string,
  commerceId: string,
): Promise<string> {
  return new SignJWT({ sub: employeeId, commerceId, type: 'pos_refresh' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(REFRESH_TOKEN_EXPIRY)
    .sign(JWT_SECRET_BYTES);
}

export async function verifyPosAccessToken(token: string): Promise<PosAccessPayload | null> {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET_BYTES);
    if (payload.type !== 'pos_access') return null;
    const sub = payload.sub as string | undefined;
    const commerceId = payload.commerceId as string | undefined;
    const role = payload.role as PosRole | undefined;
    if (!sub || !commerceId || !role) return null;
    return { sub, commerceId, role };
  } catch {
    return null;
  }
}

export async function verifyPosRefreshToken(
  token: string,
): Promise<{ sub: string; commerceId: string } | null> {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET_BYTES);
    if (payload.type !== 'pos_refresh') return null;
    const sub = payload.sub as string | undefined;
    const commerceId = payload.commerceId as string | undefined;
    if (!sub || !commerceId) return null;
    return { sub, commerceId };
  } catch {
    return null;
  }
}

export async function setPosAuthCookies(accessToken: string, refreshToken: string): Promise<void> {
  const store = await cookies();
  store.set(POS_ACCESS_COOKIE, accessToken, {
    httpOnly: true,
    secure: isProd(),
    sameSite: 'lax',
    maxAge: ACCESS_COOKIE_MAX_AGE,
    path: '/',
  });
  // Scoped to /api/pos — path-prefix cookie matching covers every
  // /api/pos/<slug>/... route, same technique as auth.ts's REFRESH_COOKIE
  // being scoped to /api/auth.
  store.set(POS_REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    secure: isProd(),
    sameSite: 'lax',
    maxAge: REFRESH_COOKIE_MAX_AGE,
    path: '/api/pos',
  });
}

export async function clearPosAuthCookies(): Promise<void> {
  const store = await cookies();
  store.set(POS_ACCESS_COOKIE, '', {
    httpOnly: true,
    secure: isProd(),
    sameSite: 'lax',
    maxAge: 0,
    path: '/',
  });
  store.set(POS_REFRESH_COOKIE, '', {
    httpOnly: true,
    secure: isProd(),
    sameSite: 'lax',
    maxAge: 0,
    path: '/api/pos',
  });
}

export async function setPosCsrfCookie(): Promise<string> {
  const store = await cookies();
  const token = crypto.randomBytes(32).toString('hex');
  store.set(POS_CSRF_COOKIE, token, {
    httpOnly: false,
    secure: isProd(),
    sameSite: 'lax',
    maxAge: CSRF_COOKIE_MAX_AGE,
    path: '/',
  });
  return token;
}

export async function clearPosCsrfCookie(): Promise<void> {
  const store = await cookies();
  store.set(POS_CSRF_COOKIE, '', {
    httpOnly: false,
    secure: isProd(),
    sameSite: 'lax',
    maxAge: 0,
    path: '/',
  });
}

export function verifyPosCsrf(req: NextRequest): NextResponse | null {
  const safeMethods = ['GET', 'HEAD', 'OPTIONS'];
  if (safeMethods.includes(req.method)) return null;

  const headerToken = req.headers.get(POS_CSRF_HEADER);
  if (!headerToken) {
    return NextResponse.json({ error: 'Invalid CSRF token' }, { status: 403 });
  }
  const cookieToken = req.cookies.get(POS_CSRF_COOKIE)?.value;
  if (cookieToken) {
    const cookieBuf = Buffer.from(cookieToken);
    const headerBuf = Buffer.from(headerToken);
    if (cookieBuf.length !== headerBuf.length || !crypto.timingSafeEqual(cookieBuf, headerBuf)) {
      return NextResponse.json({ error: 'Invalid CSRF token' }, { status: 403 });
    }
  }
  return null;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter frontend exec vitest run src/lib/server/pos/session.test.ts`
Expected: PASS (all tests green)

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/server/pos/session.ts frontend/src/lib/server/pos/session.test.ts
git commit -m "feat(pos): dedicated PIN-session cookie/JWT primitives"
```

---

### Task 5: PIN lockout state machine

**Files:**
- Create: `frontend/src/lib/server/pos/pin-lockout.ts`
- Test: `frontend/src/lib/server/pos/pin-lockout.test.ts`

**Interfaces:**
- Consumes: nothing (pure functions, no DB/Date.now() side effects — `now` is always passed in).
- Produces (consumed by Task 7's login route): `PIN_LOCKOUT_THRESHOLD`, `PIN_LOCKOUT_DURATION_MS`, `interface PinLockoutState { pinAttempts: number; pinLockedUntil: Date | null }`, `isLockedOut(state, now?): boolean`, `nextFailureState(state, now?): PinLockoutState`, `successState(): PinLockoutState`.

- [ ] **Step 1: Write the failing tests**

```typescript
// frontend/src/lib/server/pos/pin-lockout.test.ts
import { describe, it, expect } from 'vitest';
import {
  isLockedOut,
  nextFailureState,
  successState,
  PIN_LOCKOUT_THRESHOLD,
} from './pin-lockout';

describe('isLockedOut', () => {
  it('is false with no lock set', () => {
    expect(isLockedOut({ pinAttempts: 0, pinLockedUntil: null })).toBe(false);
  });

  it('is true while pinLockedUntil is in the future', () => {
    const future = new Date(Date.now() + 60_000);
    expect(isLockedOut({ pinAttempts: 5, pinLockedUntil: future })).toBe(true);
  });

  it('is false once pinLockedUntil has passed', () => {
    const past = new Date(Date.now() - 1000);
    expect(isLockedOut({ pinAttempts: 5, pinLockedUntil: past })).toBe(false);
  });
});

describe('nextFailureState', () => {
  it('increments attempts without locking below threshold', () => {
    const state = nextFailureState({ pinAttempts: 0, pinLockedUntil: null });
    expect(state.pinAttempts).toBe(1);
    expect(state.pinLockedUntil).toBeNull();
  });

  it('locks on the threshold-breach attempt', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    const state = nextFailureState(
      { pinAttempts: PIN_LOCKOUT_THRESHOLD - 1, pinLockedUntil: null },
      now,
    );
    expect(state.pinAttempts).toBe(PIN_LOCKOUT_THRESHOLD);
    expect(state.pinLockedUntil).not.toBeNull();
    expect(state.pinLockedUntil!.getTime()).toBeGreaterThan(now.getTime());
  });
});

describe('successState', () => {
  it('resets attempts and clears the lock', () => {
    expect(successState()).toEqual({ pinAttempts: 0, pinLockedUntil: null });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter frontend exec vitest run src/lib/server/pos/pin-lockout.test.ts`
Expected: FAIL — `Cannot find module './pin-lockout'`

- [ ] **Step 3: Implement `pin-lockout.ts`**

```typescript
// frontend/src/lib/server/pos/pin-lockout.ts
//
// Pure PIN-lockout state machine for PosEmployee rows. Deliberately DB-
// column-based (pinAttempts/pinLockedUntil on the row itself) rather than
// the Redis-backed auth/lockout.ts pattern used for User email/password:
// POS teams are small, the login route already re-reads every active
// employee row per attempt, and this avoids a hard Redis dependency for a
// register that must still work if Upstash is briefly unavailable.
//
// Kept pure (no Date.now(), no DB) so it's fully unit-testable — the login
// route (Task 7) is the only caller that persists the returned state via
// `tx.posEmployee.update`.
import 'server-only';

export const PIN_LOCKOUT_THRESHOLD = 5;
export const PIN_LOCKOUT_DURATION_MS = 15 * 60 * 1000;

export interface PinLockoutState {
  pinAttempts: number;
  pinLockedUntil: Date | null;
}

export function isLockedOut(state: PinLockoutState, now: Date = new Date()): boolean {
  return state.pinLockedUntil !== null && state.pinLockedUntil.getTime() > now.getTime();
}

/**
 * Returns the state to persist after a failed PIN attempt. Locks on the
 * attempt that reaches PIN_LOCKOUT_THRESHOLD (not one past it).
 */
export function nextFailureState(
  state: PinLockoutState,
  now: Date = new Date(),
): PinLockoutState {
  const pinAttempts = state.pinAttempts + 1;
  if (pinAttempts >= PIN_LOCKOUT_THRESHOLD) {
    return { pinAttempts, pinLockedUntil: new Date(now.getTime() + PIN_LOCKOUT_DURATION_MS) };
  }
  return { pinAttempts, pinLockedUntil: state.pinLockedUntil };
}

export function successState(): PinLockoutState {
  return { pinAttempts: 0, pinLockedUntil: null };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter frontend exec vitest run src/lib/server/pos/pin-lockout.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/server/pos/pin-lockout.ts frontend/src/lib/server/pos/pin-lockout.test.ts
git commit -m "feat(pos): per-employee PIN lockout state machine"
```

---

### Task 6: Per-commerce login rate limit

**Files:**
- Create: `frontend/src/lib/server/pos/rate-limit.ts`

**Interfaces:**
- Consumes: `redis` from the protected `@/lib/server/redis` (read-only import), `RedisRateLimitStore` from the protected `@/lib/server/rate-limit-store` (read-only import, same reuse pattern as the existing `rate-limit-by-userid.ts`).
- Produces (consumed by Task 7): `enforcePosLoginRateLimit(commerceSlug: string): Promise<NextResponse | null>`.

- [ ] **Step 1: Implement directly (thin wrapper around an already-tested store — mirrors `rate-limit-by-userid.ts` line for line, no new logic to unit-test beyond what that file's own tests already cover)**

```typescript
// frontend/src/lib/server/pos/rate-limit.ts
//
// Per-commerce PIN-login rate limit. A 4-digit PIN is a small keyspace
// (10,000 combinations) — this is the first line of defense against
// brute-forcing an entire commerce's employee PINs; the per-employee
// PIN_LOCKOUT in pin-lockout.ts is the second line, defending a single
// targeted employee. Keyed by commerceSlug (not IP — proxies make IP
// unreliable, and this still bounds the blast radius per depot).
//
// Mirrors middleware/rate-limit-by-userid.ts's WR-03 fail-closed-in-
// production semantics: if Upstash is unset, dev/CI fail open, prod fails
// closed with 503 rather than silently disabling the limiter.
import 'server-only';
import { NextResponse } from 'next/server';
import { redis } from '@/lib/server/redis';
import { RedisRateLimitStore } from '@/lib/server/rate-limit-store';

const PREFIX = 'rl:pos:login:';
const WINDOW_MS = 60_000;
const MAX_HITS = 20;

export async function enforcePosLoginRateLimit(commerceSlug: string): Promise<NextResponse | null> {
  if (!redis) {
    if (process.env.NODE_ENV === 'production') {
      return NextResponse.json(
        { error: 'RATE_LIMIT_BACKEND_UNAVAILABLE', message: 'Rate-limit backend unavailable.' },
        { status: 503 },
      );
    }
    return null;
  }
  const store = new RedisRateLimitStore({ redis, prefix: '', windowMs: WINDOW_MS });
  const { totalHits, resetTime } = await store.increment(`${PREFIX}${commerceSlug}`);
  if (totalHits > MAX_HITS) {
    const retryAfter = Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000));
    return NextResponse.json(
      { error: 'TOO_MANY_LOGIN_ATTEMPTS', message: 'Too many login attempts. Try again later.' },
      {
        status: 429,
        headers: {
          'Retry-After': String(retryAfter),
          'X-RateLimit-Limit': String(MAX_HITS),
          'X-RateLimit-Remaining': '0',
        },
      },
    );
  }
  return null;
}
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter frontend exec tsc --noEmit`
Expected: no new errors

- [ ] **Step 3: Commit**

```bash
git add frontend/src/lib/server/pos/rate-limit.ts
git commit -m "feat(pos): per-commerce PIN-login rate limit"
```

---

### Task 7: `requirePosAuth` / `requirePosRole` middleware

**Files:**
- Create: `frontend/src/lib/server/middleware/require-pos-auth.ts`
- Test: `frontend/src/lib/server/middleware/require-pos-auth.test.ts`

**Interfaces:**
- Consumes: `verifyPosAccessToken`, `POS_ACCESS_COOKIE` (Task 4); `prisma` from `@/lib/server/prisma`.
- Produces (consumed by every `/api/pos/[commerceSlug]/*` route from Task 9 onward): `interface PosAuthContext { employee: { id: string; name: string; role: 'PATRON' | 'VENDEUR'; commerceId: string } }`, `POS_ROLE_RANK: Record<'VENDEUR' | 'PATRON', number>`, `requirePosAuth(authHeader?: string | null): Promise<PosAuthContext | NextResponse>`, `requirePosRole(minRole: 'VENDEUR' | 'PATRON', authHeader?: string | null): Promise<PosAuthContext | NextResponse>`.

- [ ] **Step 1: Write the failing tests**

```typescript
// frontend/src/lib/server/middleware/require-pos-auth.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockNextCookies, __cookieStore } from '@/test-utils/mock-cookies';
import '@/test-utils/prisma-mock';

mockNextCookies();
vi.stubEnv('JWT_SECRET', 'a'.repeat(48));

import { prismaMock } from '@/test-utils/prisma-mock';
import { createPosAccessToken, POS_ACCESS_COOKIE } from '@/lib/server/pos/session';
import { requirePosAuth, requirePosRole } from './require-pos-auth';
import { NextResponse } from 'next/server';

beforeEach(() => {
  __cookieStore.clear();
});

describe('requirePosAuth', () => {
  it('returns 401 when no cookie is present', async () => {
    const result = await requirePosAuth();
    expect(result).toBeInstanceOf(NextResponse);
    expect((result as NextResponse).status).toBe(401);
  });

  it('returns the employee context for a valid token + active employee row', async () => {
    const token = await createPosAccessToken({ sub: 'emp_1', commerceId: 'com_1', role: 'VENDEUR' });
    __cookieStore.entries(); // no-op to keep store referenced
    (await import('next/headers')).cookies().then((s) => s.set(POS_ACCESS_COOKIE, token));

    prismaMock.posEmployee.findUnique.mockResolvedValue({
      id: 'emp_1',
      name: 'Vendeur',
      role: 'VENDEUR',
      commerceId: 'com_1',
      active: true,
    } as never);

    const result = await requirePosAuth();
    expect(result).toEqual({
      employee: { id: 'emp_1', name: 'Vendeur', role: 'VENDEUR', commerceId: 'com_1' },
    });
  });

  it('returns 401 when the employee has been deactivated (revocation-on-deactivate)', async () => {
    const token = await createPosAccessToken({ sub: 'emp_1', commerceId: 'com_1', role: 'VENDEUR' });
    (await import('next/headers')).cookies().then((s) => s.set(POS_ACCESS_COOKIE, token));

    prismaMock.posEmployee.findUnique.mockResolvedValue({
      id: 'emp_1',
      name: 'Vendeur',
      role: 'VENDEUR',
      commerceId: 'com_1',
      active: false,
    } as never);

    const result = await requirePosAuth();
    expect(result).toBeInstanceOf(NextResponse);
    expect((result as NextResponse).status).toBe(401);
  });

  it('returns 401 when the employee row no longer exists', async () => {
    const token = await createPosAccessToken({ sub: 'emp_gone', commerceId: 'com_1', role: 'VENDEUR' });
    (await import('next/headers')).cookies().then((s) => s.set(POS_ACCESS_COOKIE, token));
    prismaMock.posEmployee.findUnique.mockResolvedValue(null);

    const result = await requirePosAuth();
    expect(result).toBeInstanceOf(NextResponse);
    expect((result as NextResponse).status).toBe(401);
  });
});

describe('requirePosRole', () => {
  it('allows a PATRON to satisfy a VENDEUR-minimum route', async () => {
    const token = await createPosAccessToken({ sub: 'emp_2', commerceId: 'com_1', role: 'PATRON' });
    (await import('next/headers')).cookies().then((s) => s.set(POS_ACCESS_COOKIE, token));
    prismaMock.posEmployee.findUnique.mockResolvedValue({
      id: 'emp_2',
      name: 'Patron',
      role: 'PATRON',
      commerceId: 'com_1',
      active: true,
    } as never);

    const result = await requirePosRole('VENDEUR');
    expect(result).toEqual({
      employee: { id: 'emp_2', name: 'Patron', role: 'PATRON', commerceId: 'com_1' },
    });
  });

  it('rejects a VENDEUR on a PATRON-minimum route with 403', async () => {
    const token = await createPosAccessToken({ sub: 'emp_1', commerceId: 'com_1', role: 'VENDEUR' });
    (await import('next/headers')).cookies().then((s) => s.set(POS_ACCESS_COOKIE, token));
    prismaMock.posEmployee.findUnique.mockResolvedValue({
      id: 'emp_1',
      name: 'Vendeur',
      role: 'VENDEUR',
      commerceId: 'com_1',
      active: true,
    } as never);

    const result = await requirePosRole('PATRON');
    expect(result).toBeInstanceOf(NextResponse);
    expect((result as NextResponse).status).toBe(403);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter frontend exec vitest run src/lib/server/middleware/require-pos-auth.test.ts`
Expected: FAIL — `Cannot find module './require-pos-auth'`

- [ ] **Step 3: Implement `require-pos-auth.ts`**

```typescript
// frontend/src/lib/server/middleware/require-pos-auth.ts
//
// POS counterpart to the protected middleware/index.ts requireAuth — kept
// as a SEPARATE file (never edit middleware/index.ts) since PosEmployee is
// a different identity type from User. Same shape/contract as requireAuth
// so route handlers read identically: `if (auth instanceof NextResponse)
// return auth;`.
//
// Re-reads the employee row from the DB on every call (not just trusting
// the JWT) so deactivating an employee (active=false) or deleting the row
// revokes their session on the very next request — no tokenVersion bump
// needed, matching the "re-query blocks stale-JWT bypass" reasoning in
// requireAuth's own docstring.
import 'server-only';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { verifyPosAccessToken, POS_ACCESS_COOKIE, type PosRole } from '@/lib/server/pos/session';
import { prisma } from '@/lib/server/prisma';

export const POS_ROLE_RANK: Record<PosRole, number> = { VENDEUR: 1, PATRON: 2 };

export interface PosAuthContext {
  employee: { id: string; name: string; role: PosRole; commerceId: string };
}

export async function requirePosAuth(
  authHeader?: string | null,
): Promise<PosAuthContext | NextResponse> {
  const store = await cookies();
  let token = store.get(POS_ACCESS_COOKIE)?.value;
  if (!token && authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice('Bearer '.length);
  }
  if (!token) {
    return NextResponse.json({ error: 'Missing token' }, { status: 401 });
  }

  const payload = await verifyPosAccessToken(token);
  if (!payload) {
    return NextResponse.json({ error: 'Invalid or expired token' }, { status: 401 });
  }

  const employee = await prisma.posEmployee.findUnique({
    where: { id: payload.sub },
    select: { id: true, name: true, role: true, commerceId: true, active: true },
  });
  if (!employee || !employee.active) {
    return NextResponse.json({ error: 'Session revoked' }, { status: 401 });
  }

  return {
    employee: {
      id: employee.id,
      name: employee.name,
      role: employee.role as PosRole,
      commerceId: employee.commerceId,
    },
  };
}

export async function requirePosRole(
  minRole: PosRole,
  authHeader?: string | null,
): Promise<PosAuthContext | NextResponse> {
  const auth = await requirePosAuth(authHeader);
  if (auth instanceof NextResponse) return auth;

  if (POS_ROLE_RANK[auth.employee.role] < POS_ROLE_RANK[minRole]) {
    return NextResponse.json(
      { error: 'POS_ROLE_INSUFFICIENT', message: 'Insufficient POS role' },
      { status: 403 },
    );
  }
  return auth;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter frontend exec vitest run src/lib/server/middleware/require-pos-auth.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/server/middleware/require-pos-auth.ts frontend/src/lib/server/middleware/require-pos-auth.test.ts
git commit -m "feat(pos): requirePosAuth/requirePosRole middleware"
```

---

### Task 8: Commerce tenant-isolation resolver

**Files:**
- Create: `frontend/src/lib/server/pos/resolve-commerce.ts`
- Test: `frontend/src/lib/server/pos/resolve-commerce.test.ts`

**Interfaces:**
- Consumes: `PosAuthContext` (Task 7), `prisma`.
- Produces (consumed by every route in Étapes 2–4): `interface ResolvedCommerce { id: string; slug: string; name: string; currency: string }`, `resolveCommerce(slug: string, auth: PosAuthContext): Promise<ResolvedCommerce | NextResponse>`.

- [ ] **Step 1: Write the failing tests**

```typescript
// frontend/src/lib/server/pos/resolve-commerce.test.ts
import { describe, it, expect } from 'vitest';
import '@/test-utils/prisma-mock';
import { prismaMock } from '@/test-utils/prisma-mock';
import { resolveCommerce } from './resolve-commerce';
import { NextResponse } from 'next/server';

const auth = { employee: { id: 'emp_1', name: 'V', role: 'VENDEUR' as const, commerceId: 'com_1' } };

describe('resolveCommerce', () => {
  it('returns the commerce when the slug exists and matches the auth context', async () => {
    prismaMock.commerce.findUnique.mockResolvedValue({
      id: 'com_1',
      slug: 'depot-mbote',
      name: 'Dépôt Mbote',
      currency: 'CDF',
    } as never);

    const result = await resolveCommerce('depot-mbote', auth);
    expect(result).toEqual({ id: 'com_1', slug: 'depot-mbote', name: 'Dépôt Mbote', currency: 'CDF' });
  });

  it('returns 404 (not 403) when the slug does not exist', async () => {
    prismaMock.commerce.findUnique.mockResolvedValue(null);
    const result = await resolveCommerce('unknown-slug', auth);
    expect(result).toBeInstanceOf(NextResponse);
    expect((result as NextResponse).status).toBe(404);
  });

  it('returns 404 (not 403) when the slug resolves to a DIFFERENT commerce than the employee belongs to (tenant isolation)', async () => {
    prismaMock.commerce.findUnique.mockResolvedValue({
      id: 'com_OTHER',
      slug: 'other-depot',
      name: 'Autre Dépôt',
      currency: 'CDF',
    } as never);

    const result = await resolveCommerce('other-depot', auth);
    expect(result).toBeInstanceOf(NextResponse);
    expect((result as NextResponse).status).toBe(404);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter frontend exec vitest run src/lib/server/pos/resolve-commerce.test.ts`
Expected: FAIL — `Cannot find module './resolve-commerce'`

- [ ] **Step 3: Implement `resolve-commerce.ts`**

```typescript
// frontend/src/lib/server/pos/resolve-commerce.ts
//
// Every /api/pos/[commerceSlug]/* route calls this immediately after
// requirePosAuth/requirePosRole. It re-derives the Commerce from the URL
// slug and cross-checks it against the AUTHENTICATED employee's
// commerceId — never trust the slug alone. A mismatch returns 404 (not
// 403) so a logged-in employee at commerce A can't even learn that slug
// "commerce-b" exists, mirroring requireOrgRole's non-member 404 pattern
// documented in CLAUDE.md.
import 'server-only';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import type { PosAuthContext } from '@/lib/server/middleware/require-pos-auth';

export interface ResolvedCommerce {
  id: string;
  slug: string;
  name: string;
  currency: string;
}

export async function resolveCommerce(
  slug: string,
  auth: PosAuthContext,
): Promise<ResolvedCommerce | NextResponse> {
  const commerce = await prisma.commerce.findUnique({
    where: { slug },
    select: { id: true, slug: true, name: true, currency: true },
  });
  if (!commerce || commerce.id !== auth.employee.commerceId) {
    return NextResponse.json({ error: 'COMMERCE_NOT_FOUND' }, { status: 404 });
  }
  return commerce;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter frontend exec vitest run src/lib/server/pos/resolve-commerce.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/server/pos/resolve-commerce.ts frontend/src/lib/server/pos/resolve-commerce.test.ts
git commit -m "feat(pos): tenant-isolating commerce resolver"
```

---

### Task 9: `POST /api/pos/[commerceSlug]/auth/login`

**Files:**
- Create: `frontend/src/app/api/pos/[commerceSlug]/auth/login/route.ts`
- Test: `frontend/src/app/api/pos/[commerceSlug]/auth/login/route.test.ts`

**Interfaces:**
- Consumes: `enforcePosLoginRateLimit` (Task 6), `isLockedOut`/`nextFailureState`/`successState` (Task 5), `verifyPin`/`hashPin` from `@/lib/server/auth/pin`, `createPosAccessToken`/`createPosRefreshToken`/`setPosAuthCookies`/`setPosCsrfCookie` (Task 4).
- Produces: `POST` handler returning `201 { employee: { id, name, role }, commerceName: string }` on success, or `{ error: 'INVALID_PIN' | 'LOCKED_OUT' | 'COMMERCE_NOT_FOUND' }`.

- [ ] **Step 1: Write the failing tests**

```typescript
// frontend/src/app/api/pos/[commerceSlug]/auth/login/route.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockNextCookies, __cookieStore } from '@/test-utils/mock-cookies';
import '@/test-utils/prisma-mock';

mockNextCookies();
vi.stubEnv('JWT_SECRET', 'a'.repeat(48));
vi.mock('@/lib/server/pos/rate-limit', () => ({ enforcePosLoginRateLimit: vi.fn(async () => null) }));

import { prismaMock } from '@/test-utils/prisma-mock';
import { hashPin } from '@/lib/server/auth/pin';
import { POST } from './route';
import { NextRequest } from 'next/server';

beforeEach(() => {
  __cookieStore.clear();
});

function req(body: unknown) {
  return new NextRequest('http://localhost/api/pos/depot-mbote/auth/login', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });
}

const ctx = { params: Promise.resolve({ commerceSlug: 'depot-mbote' }) };

describe('POST /api/pos/[commerceSlug]/auth/login', () => {
  it('404s when the commerce slug does not exist', async () => {
    prismaMock.commerce.findUnique.mockResolvedValue(null);
    const res = await POST(req({ pin: '1234' }), {
      params: Promise.resolve({ commerceSlug: 'nope' }),
    });
    expect(res.status).toBe(404);
  });

  it('issues POS cookies and 200s on a matching PIN', async () => {
    const pinHash = await hashPin('1234');
    prismaMock.commerce.findUnique.mockResolvedValue({
      id: 'com_1',
      slug: 'depot-mbote',
      name: 'Dépôt Mbote',
    } as never);
    prismaMock.posEmployee.findMany.mockResolvedValue([
      { id: 'emp_1', name: 'Vendeur', role: 'VENDEUR', pinHash, pinAttempts: 0, pinLockedUntil: null },
    ] as never);
    prismaMock.posEmployee.update.mockResolvedValue({} as never);

    const res = await POST(req({ pin: '1234' }), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.employee).toEqual({ id: 'emp_1', name: 'Vendeur', role: 'VENDEUR' });
  });

  it('returns INVALID_PIN when no employee hash matches', async () => {
    const pinHash = await hashPin('1234');
    prismaMock.commerce.findUnique.mockResolvedValue({ id: 'com_1', slug: 'depot-mbote', name: 'Dépôt Mbote' } as never);
    prismaMock.posEmployee.findMany.mockResolvedValue([
      { id: 'emp_1', name: 'Vendeur', role: 'VENDEUR', pinHash, pinAttempts: 0, pinLockedUntil: null },
    ] as never);
    prismaMock.posEmployee.update.mockResolvedValue({} as never);

    const res = await POST(req({ pin: '9999' }), ctx);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe('INVALID_PIN');
  });

  it('skips employees currently locked out and still returns INVALID_PIN rather than crashing', async () => {
    const pinHash = await hashPin('1234');
    prismaMock.commerce.findUnique.mockResolvedValue({ id: 'com_1', slug: 'depot-mbote', name: 'Dépôt Mbote' } as never);
    prismaMock.posEmployee.findMany.mockResolvedValue([
      {
        id: 'emp_1',
        name: 'Vendeur',
        role: 'VENDEUR',
        pinHash,
        pinAttempts: 5,
        pinLockedUntil: new Date(Date.now() + 60_000),
      },
    ] as never);

    const res = await POST(req({ pin: '1234' }), ctx);
    expect(res.status).toBe(401);
  });

  it('rejects a malformed PIN with 400 before touching the DB', async () => {
    const res = await POST(req({ pin: 'abcd' }), ctx);
    expect(res.status).toBe(400);
    expect(prismaMock.commerce.findUnique).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter frontend exec vitest run "src/app/api/pos/\[commerceSlug\]/auth/login/route.test.ts"`
Expected: FAIL — `Cannot find module './route'`

- [ ] **Step 3: Implement the route**

```typescript
// frontend/src/app/api/pos/[commerceSlug]/auth/login/route.ts
//
// No verifyPosCsrf here — same reasoning as the protected /api/auth/login
// route: there is no prior session yet to protect against CSRF.
//
// Sequential bcrypt-compare against every active, non-locked-out employee
// of the commerce: PIN-only login has no separate "username" field, so we
// can't look an employee up directly. Accepted v1 tradeoff — bcrypt cost
// 12 is ~150-300ms per compare, so this scales to small teams (a handful
// of employees per depot, matching the Banani "Dépôt Mbote" scenario) but
// would need a different design for a commerce with dozens of staff.
export const runtime = 'nodejs';

import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/server/prisma';
import { verifyPin } from '@/lib/server/auth/pin';
import { isLockedOut, nextFailureState, successState } from '@/lib/server/pos/pin-lockout';
import { enforcePosLoginRateLimit } from '@/lib/server/pos/rate-limit';
import {
  createPosAccessToken,
  createPosRefreshToken,
  setPosAuthCookies,
  setPosCsrfCookie,
  type PosRole,
} from '@/lib/server/pos/session';
import { makeRequestContext, withRequestContext } from '@/lib/server/observability/request-context';

const Body = z.object({ pin: z.string().regex(/^\d{4}$/, 'pin must be 4 digits') });

export async function POST(
  req: NextRequest,
  routeCtx: { params: Promise<{ commerceSlug: string }> },
): Promise<NextResponse> {
  const ctx = makeRequestContext(req.headers);
  return withRequestContext(ctx, async () => {
    const json = await req.json().catch(() => null);
    const parsed = Body.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'VALIDATION_FAILED' },
        { status: 400, headers: { 'x-request-id': ctx.requestId } },
      );
    }
    const { pin } = parsed.data;
    const { commerceSlug } = await routeCtx.params;

    const limited = await enforcePosLoginRateLimit(commerceSlug);
    if (limited) return limited;

    const commerce = await prisma.commerce.findUnique({
      where: { slug: commerceSlug },
      select: { id: true, name: true },
    });
    if (!commerce) {
      return NextResponse.json(
        { error: 'COMMERCE_NOT_FOUND' },
        { status: 404, headers: { 'x-request-id': ctx.requestId } },
      );
    }

    const employees = await prisma.posEmployee.findMany({
      where: { commerceId: commerce.id, active: true },
      select: {
        id: true,
        name: true,
        role: true,
        pinHash: true,
        pinAttempts: true,
        pinLockedUntil: true,
      },
    });

    for (const employee of employees) {
      if (isLockedOut({ pinAttempts: employee.pinAttempts, pinLockedUntil: employee.pinLockedUntil })) {
        continue;
      }
      const matches = await verifyPin(pin, employee.pinHash);
      if (!matches) continue;

      await prisma.posEmployee.update({
        where: { id: employee.id },
        data: successState(),
      });

      const accessToken = await createPosAccessToken({
        sub: employee.id,
        commerceId: commerce.id,
        role: employee.role as PosRole,
      });
      const refreshToken = await createPosRefreshToken(employee.id, commerce.id);
      await setPosAuthCookies(accessToken, refreshToken);
      await setPosCsrfCookie();

      return NextResponse.json(
        {
          employee: { id: employee.id, name: employee.name, role: employee.role },
          commerceName: commerce.name,
        },
        { status: 200, headers: { 'x-request-id': ctx.requestId } },
      );
    }

    // No match — record a failure against every non-locked candidate so a
    // brute-force sweep can't dodge lockout by never guessing any single
    // employee's PIN correctly-adjacent enough to trigger it individually.
    await Promise.all(
      employees
        .filter(
          (e) => !isLockedOut({ pinAttempts: e.pinAttempts, pinLockedUntil: e.pinLockedUntil }),
        )
        .map((e) =>
          prisma.posEmployee.update({
            where: { id: e.id },
            data: nextFailureState({ pinAttempts: e.pinAttempts, pinLockedUntil: e.pinLockedUntil }),
          }),
        ),
    );

    return NextResponse.json(
      { error: 'INVALID_PIN', message: 'Code incorrect.' },
      { status: 401, headers: { 'x-request-id': ctx.requestId } },
    );
  });
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter frontend exec vitest run "src/app/api/pos/\[commerceSlug\]/auth/login/route.test.ts"`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add "frontend/src/app/api/pos/[commerceSlug]/auth/login"
git commit -m "feat(pos): POST /api/pos/[commerceSlug]/auth/login"
```

---

### Task 10: `POST .../auth/logout`, `POST .../auth/refresh`, `GET .../auth/me`

**Files:**
- Create: `frontend/src/app/api/pos/[commerceSlug]/auth/logout/route.ts`
- Create: `frontend/src/app/api/pos/[commerceSlug]/auth/refresh/route.ts`
- Create: `frontend/src/app/api/pos/[commerceSlug]/auth/me/route.ts`
- Test: `frontend/src/app/api/pos/[commerceSlug]/auth/refresh/route.test.ts`

**Interfaces:**
- Consumes: everything from Tasks 4, 7, 8.
- Produces: `logout` → clears cookies, 200. `refresh` → rotates access token from the refresh cookie, 200 `{ csrfToken }`. `me` → `200 { employee, commerce }` using `requirePosAuth` + `resolveCommerce`.

- [ ] **Step 1: Write the failing test for refresh (the one with real branching logic)**

```typescript
// frontend/src/app/api/pos/[commerceSlug]/auth/refresh/route.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockNextCookies, __cookieStore } from '@/test-utils/mock-cookies';
import '@/test-utils/prisma-mock';

mockNextCookies();
vi.stubEnv('JWT_SECRET', 'a'.repeat(48));

import { prismaMock } from '@/test-utils/prisma-mock';
import { createPosRefreshToken, POS_REFRESH_COOKIE } from '@/lib/server/pos/session';
import { POST } from './route';
import { NextRequest } from 'next/server';

beforeEach(() => {
  __cookieStore.clear();
});

describe('POST /api/pos/[commerceSlug]/auth/refresh', () => {
  it('401s with no refresh cookie', async () => {
    const res = await POST(new NextRequest('http://localhost/api/pos/depot-mbote/auth/refresh', { method: 'POST' }));
    expect(res.status).toBe(401);
  });

  it('issues a fresh access token + csrf token when the refresh cookie is valid and the employee is still active', async () => {
    const refresh = await createPosRefreshToken('emp_1', 'com_1');
    (await import('next/headers')).cookies().then((s) => s.set(POS_REFRESH_COOKIE, refresh));

    prismaMock.posEmployee.findUnique.mockResolvedValue({
      id: 'emp_1',
      role: 'VENDEUR',
      commerceId: 'com_1',
      active: true,
    } as never);

    const res = await POST(new NextRequest('http://localhost/api/pos/depot-mbote/auth/refresh', { method: 'POST' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(typeof body.csrfToken).toBe('string');
  });

  it('401s when the employee has been deactivated since the refresh token was issued', async () => {
    const refresh = await createPosRefreshToken('emp_1', 'com_1');
    (await import('next/headers')).cookies().then((s) => s.set(POS_REFRESH_COOKIE, refresh));
    prismaMock.posEmployee.findUnique.mockResolvedValue({
      id: 'emp_1',
      role: 'VENDEUR',
      commerceId: 'com_1',
      active: false,
    } as never);

    const res = await POST(new NextRequest('http://localhost/api/pos/depot-mbote/auth/refresh', { method: 'POST' }));
    expect(res.status).toBe(401);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter frontend exec vitest run "src/app/api/pos/\[commerceSlug\]/auth/refresh/route.test.ts"`
Expected: FAIL — `Cannot find module './route'`

- [ ] **Step 3: Implement `refresh/route.ts`**

```typescript
// frontend/src/app/api/pos/[commerceSlug]/auth/refresh/route.ts
export const runtime = 'nodejs';

import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/server/prisma';
import {
  verifyPosRefreshToken,
  createPosAccessToken,
  setPosAuthCookies,
  setPosCsrfCookie,
  POS_REFRESH_COOKIE,
  type PosRole,
} from '@/lib/server/pos/session';
import { makeRequestContext, withRequestContext } from '@/lib/server/observability/request-context';

export async function POST(req: NextRequest): Promise<NextResponse> {
  const ctx = makeRequestContext(req.headers);
  return withRequestContext(ctx, async () => {
    const store = await cookies();
    const refreshToken = store.get(POS_REFRESH_COOKIE)?.value;
    if (!refreshToken) {
      return NextResponse.json(
        { error: 'Missing refresh token' },
        { status: 401, headers: { 'x-request-id': ctx.requestId } },
      );
    }
    const payload = await verifyPosRefreshToken(refreshToken);
    if (!payload) {
      return NextResponse.json(
        { error: 'Invalid or expired refresh token' },
        { status: 401, headers: { 'x-request-id': ctx.requestId } },
      );
    }

    const employee = await prisma.posEmployee.findUnique({
      where: { id: payload.sub },
      select: { id: true, role: true, commerceId: true, active: true },
    });
    if (!employee || !employee.active || employee.commerceId !== payload.commerceId) {
      return NextResponse.json(
        { error: 'Session revoked' },
        { status: 401, headers: { 'x-request-id': ctx.requestId } },
      );
    }

    const accessToken = await createPosAccessToken({
      sub: employee.id,
      commerceId: employee.commerceId,
      role: employee.role as PosRole,
    });
    await setPosAuthCookies(accessToken, refreshToken);
    const csrfToken = await setPosCsrfCookie();

    return NextResponse.json(
      { csrfToken },
      { status: 200, headers: { 'x-request-id': ctx.requestId } },
    );
  });
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter frontend exec vitest run "src/app/api/pos/\[commerceSlug\]/auth/refresh/route.test.ts"`
Expected: PASS

- [ ] **Step 5: Implement `logout/route.ts` (no test file — pure cookie-clear, covered by the frontend E2E check in Étape 5)**

```typescript
// frontend/src/app/api/pos/[commerceSlug]/auth/logout/route.ts
export const runtime = 'nodejs';

import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { clearPosAuthCookies, clearPosCsrfCookie, verifyPosCsrf } from '@/lib/server/pos/session';
import { makeRequestContext, withRequestContext } from '@/lib/server/observability/request-context';

export async function POST(req: NextRequest): Promise<NextResponse> {
  const ctx = makeRequestContext(req.headers);
  return withRequestContext(ctx, async () => {
    const csrfFail = verifyPosCsrf(req);
    if (csrfFail) return csrfFail;

    await clearPosAuthCookies();
    await clearPosCsrfCookie();
    return NextResponse.json({ ok: true }, { headers: { 'x-request-id': ctx.requestId } });
  });
}
```

- [ ] **Step 6: Implement `me/route.ts`**

```typescript
// frontend/src/app/api/pos/[commerceSlug]/auth/me/route.ts
export const runtime = 'nodejs';

import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { requirePosAuth } from '@/lib/server/middleware/require-pos-auth';
import { resolveCommerce } from '@/lib/server/pos/resolve-commerce';
import { makeRequestContext, withRequestContext } from '@/lib/server/observability/request-context';

export async function GET(
  req: NextRequest,
  routeCtx: { params: Promise<{ commerceSlug: string }> },
): Promise<NextResponse> {
  const ctx = makeRequestContext(req.headers);
  return withRequestContext(ctx, async () => {
    const auth = await requirePosAuth();
    if (auth instanceof NextResponse) return auth;

    const { commerceSlug } = await routeCtx.params;
    const commerce = await resolveCommerce(commerceSlug, auth);
    if (commerce instanceof NextResponse) return commerce;

    return NextResponse.json(
      {
        employee: auth.employee,
        commerce: { slug: commerce.slug, name: commerce.name, currency: commerce.currency },
      },
      { headers: { 'x-request-id': ctx.requestId } },
    );
  });
}
```

- [ ] **Step 7: Typecheck + commit**

Run: `pnpm --filter frontend exec tsc --noEmit`
Expected: no new errors

```bash
git add "frontend/src/app/api/pos/[commerceSlug]/auth"
git commit -m "feat(pos): logout/refresh/me auth routes"
```

---

## Étape 2 — API Produits

### Task 11: `GET`/`POST /api/pos/[commerceSlug]/products`

**Files:**
- Create: `frontend/src/app/api/pos/[commerceSlug]/products/route.ts`
- Test: `frontend/src/app/api/pos/[commerceSlug]/products/route.test.ts`

**Interfaces:**
- Consumes: `requirePosAuth`/`requirePosRole` (Task 7), `resolveCommerce` (Task 8).
- Produces: `GET` → `200 { items: Product[] }` (all products for the commerce, any role). `POST` → `201 { product }` (PATRON only), body `{ name, price, trackStock, stock? }`.

- [ ] **Step 1: Write the failing tests**

```typescript
// frontend/src/app/api/pos/[commerceSlug]/products/route.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockNextCookies, __cookieStore } from '@/test-utils/mock-cookies';
import '@/test-utils/prisma-mock';

mockNextCookies();
vi.stubEnv('JWT_SECRET', 'a'.repeat(48));

import { prismaMock } from '@/test-utils/prisma-mock';
import { createPosAccessToken, POS_ACCESS_COOKIE, POS_CSRF_COOKIE } from '@/lib/server/pos/session';
import { GET, POST } from './route';
import { NextRequest } from 'next/server';

beforeEach(async () => {
  __cookieStore.clear();
});

async function authAs(role: 'PATRON' | 'VENDEUR', commerceId = 'com_1') {
  const token = await createPosAccessToken({ sub: 'emp_1', commerceId, role });
  (await import('next/headers')).cookies().then((s) => s.set(POS_ACCESS_COOKIE, token));
  prismaMock.posEmployee.findUnique.mockResolvedValue({
    id: 'emp_1',
    name: 'X',
    role,
    commerceId,
    active: true,
  } as never);
}

const ctx = { params: Promise.resolve({ commerceSlug: 'depot-mbote' }) };

describe('GET /api/pos/[commerceSlug]/products', () => {
  it('lists products scoped to the resolved commerce', async () => {
    await authAs('VENDEUR');
    prismaMock.commerce.findUnique.mockResolvedValue({
      id: 'com_1',
      slug: 'depot-mbote',
      name: 'Dépôt Mbote',
      currency: 'CDF',
    } as never);
    prismaMock.product.findMany.mockResolvedValue([
      { id: 'prod_1', name: 'Coca-Cola', price: 1500, trackStock: true, stock: 48, lowStockThreshold: 10, active: true },
    ] as never);

    const res = await GET(new NextRequest('http://localhost/api/pos/depot-mbote/products'), ctx);
    expect(res.status).toBe(200);
    expect(prismaMock.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { commerceId: 'com_1' } }),
    );
  });
});

describe('POST /api/pos/[commerceSlug]/products', () => {
  it('rejects a VENDEUR with 403', async () => {
    await authAs('VENDEUR');
    prismaMock.commerce.findUnique.mockResolvedValue({ id: 'com_1', slug: 'depot-mbote', name: 'D', currency: 'CDF' } as never);

    const res = await POST(
      new NextRequest('http://localhost/api/pos/depot-mbote/products', {
        method: 'POST',
        headers: { 'x-csrf-token': 'tok', cookie: `${POS_CSRF_COOKIE}=tok` },
        body: JSON.stringify({ name: 'Sprite', price: 1500, trackStock: false }),
      }),
      ctx,
    );
    expect(res.status).toBe(403);
  });

  it('creates a product for a PATRON', async () => {
    await authAs('PATRON');
    prismaMock.commerce.findUnique.mockResolvedValue({ id: 'com_1', slug: 'depot-mbote', name: 'D', currency: 'CDF' } as never);
    prismaMock.product.create.mockResolvedValue({
      id: 'prod_new',
      name: 'Sprite 50cl',
      price: 1500,
      trackStock: false,
      stock: 0,
      lowStockThreshold: 10,
      active: true,
    } as never);

    const res = await POST(
      new NextRequest('http://localhost/api/pos/depot-mbote/products', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-csrf-token': 'tok', cookie: `${POS_CSRF_COOKIE}=tok` },
        body: JSON.stringify({ name: 'Sprite 50cl', price: 1500, trackStock: false }),
      }),
      ctx,
    );
    expect(res.status).toBe(201);
    expect(prismaMock.product.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ commerceId: 'com_1', name: 'Sprite 50cl' }) }),
    );
  });

  it('rejects a negative price with 400', async () => {
    await authAs('PATRON');
    prismaMock.commerce.findUnique.mockResolvedValue({ id: 'com_1', slug: 'depot-mbote', name: 'D', currency: 'CDF' } as never);

    const res = await POST(
      new NextRequest('http://localhost/api/pos/depot-mbote/products', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-csrf-token': 'tok', cookie: `${POS_CSRF_COOKIE}=tok` },
        body: JSON.stringify({ name: 'X', price: -100, trackStock: false }),
      }),
      ctx,
    );
    expect(res.status).toBe(400);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter frontend exec vitest run "src/app/api/pos/\[commerceSlug\]/products/route.test.ts"`
Expected: FAIL — `Cannot find module './route'`

- [ ] **Step 3: Implement the route**

```typescript
// frontend/src/app/api/pos/[commerceSlug]/products/route.ts
export const runtime = 'nodejs';

import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requirePosAuth, requirePosRole } from '@/lib/server/middleware/require-pos-auth';
import { resolveCommerce } from '@/lib/server/pos/resolve-commerce';
import { verifyPosCsrf } from '@/lib/server/pos/session';
import { prisma } from '@/lib/server/prisma';
import { makeRequestContext, withRequestContext } from '@/lib/server/observability/request-context';

const PRODUCT_SELECT = {
  id: true,
  name: true,
  price: true,
  trackStock: true,
  stock: true,
  lowStockThreshold: true,
  active: true,
} as const;

const CreateBody = z.object({
  name: z.string().min(1).max(120),
  price: z.number().int().positive(),
  trackStock: z.boolean(),
  stock: z.number().int().min(0).optional(),
});

export async function GET(
  req: NextRequest,
  routeCtx: { params: Promise<{ commerceSlug: string }> },
): Promise<NextResponse> {
  const ctx = makeRequestContext(req.headers);
  return withRequestContext(ctx, async () => {
    const auth = await requirePosAuth();
    if (auth instanceof NextResponse) return auth;

    const { commerceSlug } = await routeCtx.params;
    const commerce = await resolveCommerce(commerceSlug, auth);
    if (commerce instanceof NextResponse) return commerce;

    const items = await prisma.product.findMany({
      where: { commerceId: commerce.id },
      orderBy: { name: 'asc' },
      select: PRODUCT_SELECT,
    });

    return NextResponse.json({ items }, { headers: { 'x-request-id': ctx.requestId } });
  });
}

export async function POST(
  req: NextRequest,
  routeCtx: { params: Promise<{ commerceSlug: string }> },
): Promise<NextResponse> {
  const ctx = makeRequestContext(req.headers);
  return withRequestContext(ctx, async () => {
    const csrfFail = verifyPosCsrf(req);
    if (csrfFail) return csrfFail;

    const auth = await requirePosRole('PATRON');
    if (auth instanceof NextResponse) return auth;

    const { commerceSlug } = await routeCtx.params;
    const commerce = await resolveCommerce(commerceSlug, auth);
    if (commerce instanceof NextResponse) return commerce;

    const json = await req.json().catch(() => null);
    const parsed = CreateBody.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'VALIDATION_FAILED', issues: parsed.error.issues },
        { status: 400, headers: { 'x-request-id': ctx.requestId } },
      );
    }
    const { name, price, trackStock, stock } = parsed.data;

    const product = await prisma.product.create({
      data: {
        commerceId: commerce.id,
        name,
        price,
        trackStock,
        stock: trackStock ? (stock ?? 0) : 0,
      },
      select: PRODUCT_SELECT,
    });

    return NextResponse.json(
      { product },
      { status: 201, headers: { 'x-request-id': ctx.requestId } },
    );
  });
}
```

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter frontend exec vitest run "src/app/api/pos/\[commerceSlug\]/products/route.test.ts"`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add "frontend/src/app/api/pos/[commerceSlug]/products/route.ts" "frontend/src/app/api/pos/[commerceSlug]/products/route.test.ts"
git commit -m "feat(pos): GET/POST /api/pos/[commerceSlug]/products"
```

---

### Task 12: `PATCH /api/pos/[commerceSlug]/products/[id]`

**Files:**
- Create: `frontend/src/app/api/pos/[commerceSlug]/products/[id]/route.ts`
- Test: `frontend/src/app/api/pos/[commerceSlug]/products/[id]/route.test.ts`

**Interfaces:**
- Consumes: same as Task 11.
- Produces: `PATCH` → `200 { product }` (PATRON only), body accepts any subset of `{ name, price, trackStock, stock, active }`; 404 `PRODUCT_NOT_FOUND` if the product doesn't belong to the resolved commerce.

- [ ] **Step 1: Write the failing tests**

```typescript
// frontend/src/app/api/pos/[commerceSlug]/products/[id]/route.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockNextCookies, __cookieStore } from '@/test-utils/mock-cookies';
import '@/test-utils/prisma-mock';

mockNextCookies();
vi.stubEnv('JWT_SECRET', 'a'.repeat(48));

import { prismaMock } from '@/test-utils/prisma-mock';
import { createPosAccessToken, POS_ACCESS_COOKIE, POS_CSRF_COOKIE } from '@/lib/server/pos/session';
import { PATCH } from './route';
import { NextRequest } from 'next/server';

beforeEach(() => {
  __cookieStore.clear();
});

async function authAsPatron() {
  const token = await createPosAccessToken({ sub: 'emp_1', commerceId: 'com_1', role: 'PATRON' });
  (await import('next/headers')).cookies().then((s) => s.set(POS_ACCESS_COOKIE, token));
  prismaMock.posEmployee.findUnique.mockResolvedValue({
    id: 'emp_1', name: 'P', role: 'PATRON', commerceId: 'com_1', active: true,
  } as never);
  prismaMock.commerce.findUnique.mockResolvedValue({ id: 'com_1', slug: 'depot-mbote', name: 'D', currency: 'CDF' } as never);
}

const ctx = { params: Promise.resolve({ commerceSlug: 'depot-mbote', id: 'prod_1' }) };

describe('PATCH /api/pos/[commerceSlug]/products/[id]', () => {
  it('404s when the product does not belong to the resolved commerce', async () => {
    await authAsPatron();
    prismaMock.product.findUnique.mockResolvedValue({ id: 'prod_1', commerceId: 'com_OTHER' } as never);

    const res = await PATCH(
      new NextRequest('http://localhost/api/pos/depot-mbote/products/prod_1', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', 'x-csrf-token': 'tok', cookie: `${POS_CSRF_COOKIE}=tok` },
        body: JSON.stringify({ active: false }),
      }),
      ctx,
    );
    expect(res.status).toBe(404);
  });

  it('updates the product when it belongs to the commerce', async () => {
    await authAsPatron();
    prismaMock.product.findUnique.mockResolvedValue({ id: 'prod_1', commerceId: 'com_1' } as never);
    prismaMock.product.update.mockResolvedValue({
      id: 'prod_1', name: 'Fanta Orange', price: 1500, trackStock: true, stock: 5, lowStockThreshold: 10, active: false,
    } as never);

    const res = await PATCH(
      new NextRequest('http://localhost/api/pos/depot-mbote/products/prod_1', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', 'x-csrf-token': 'tok', cookie: `${POS_CSRF_COOKIE}=tok` },
        body: JSON.stringify({ active: false }),
      }),
      ctx,
    );
    expect(res.status).toBe(200);
    expect(prismaMock.product.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'prod_1' }, data: { active: false } }),
    );
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter frontend exec vitest run "src/app/api/pos/\[commerceSlug\]/products/\[id\]/route.test.ts"`
Expected: FAIL — `Cannot find module './route'`

- [ ] **Step 3: Implement the route**

```typescript
// frontend/src/app/api/pos/[commerceSlug]/products/[id]/route.ts
export const runtime = 'nodejs';

import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requirePosRole } from '@/lib/server/middleware/require-pos-auth';
import { resolveCommerce } from '@/lib/server/pos/resolve-commerce';
import { verifyPosCsrf } from '@/lib/server/pos/session';
import { prisma } from '@/lib/server/prisma';
import { makeRequestContext, withRequestContext } from '@/lib/server/observability/request-context';

const PRODUCT_SELECT = {
  id: true,
  name: true,
  price: true,
  trackStock: true,
  stock: true,
  lowStockThreshold: true,
  active: true,
} as const;

const PatchBody = z
  .object({
    name: z.string().min(1).max(120),
    price: z.number().int().positive(),
    trackStock: z.boolean(),
    stock: z.number().int().min(0),
    active: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'at least one field required' });

export async function PATCH(
  req: NextRequest,
  routeCtx: { params: Promise<{ commerceSlug: string; id: string }> },
): Promise<NextResponse> {
  const ctx = makeRequestContext(req.headers);
  return withRequestContext(ctx, async () => {
    const csrfFail = verifyPosCsrf(req);
    if (csrfFail) return csrfFail;

    const auth = await requirePosRole('PATRON');
    if (auth instanceof NextResponse) return auth;

    const { commerceSlug, id } = await routeCtx.params;
    const commerce = await resolveCommerce(commerceSlug, auth);
    if (commerce instanceof NextResponse) return commerce;

    const json = await req.json().catch(() => null);
    const parsed = PatchBody.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'VALIDATION_FAILED', issues: parsed.error.issues },
        { status: 400, headers: { 'x-request-id': ctx.requestId } },
      );
    }

    const existing = await prisma.product.findUnique({ where: { id }, select: { id: true, commerceId: true } });
    if (!existing || existing.commerceId !== commerce.id) {
      return NextResponse.json(
        { error: 'PRODUCT_NOT_FOUND' },
        { status: 404, headers: { 'x-request-id': ctx.requestId } },
      );
    }

    const product = await prisma.product.update({
      where: { id },
      data: parsed.data,
      select: PRODUCT_SELECT,
    });

    return NextResponse.json({ product }, { headers: { 'x-request-id': ctx.requestId } });
  });
}
```

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter frontend exec vitest run "src/app/api/pos/\[commerceSlug\]/products/\[id\]/route.test.ts"`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add "frontend/src/app/api/pos/[commerceSlug]/products/[id]"
git commit -m "feat(pos): PATCH /api/pos/[commerceSlug]/products/[id]"
```

---

## Étape 3 — API Ventes (transaction stock-safe)

### Task 13: Multi-product advisory lock helper

**Files:**
- Create: `frontend/src/lib/server/pos/product-lock.ts`
- Test: `frontend/src/lib/server/pos/product-lock.test.ts`

**Interfaces:**
- Consumes: `type TxClient` (exported, read-only import from the protected `@/lib/server/withdrawals/lock`).
- Produces (consumed by Task 14): `lockProductsTx(tx: TxClient, productIds: string[]): Promise<void>`.

- [ ] **Step 1: Write the failing test**

```typescript
// frontend/src/lib/server/pos/product-lock.test.ts
// Mirrors withdrawals/lock.test.ts's assertion shape for the same SQL primitive.
import { describe, it, expect, vi } from 'vitest';
import { lockProductsTx } from './product-lock';
import type { TxClient } from '@/lib/server/withdrawals/lock';

describe('lockProductsTx', () => {
  it('locks each product id via pg_advisory_xact_lock(hashtext($1))', async () => {
    const executeRawUnsafe = vi.fn().mockResolvedValue(1);
    const tx = { $executeRawUnsafe: executeRawUnsafe } as unknown as TxClient;

    await lockProductsTx(tx, ['prod_b', 'prod_a']);

    expect(executeRawUnsafe).toHaveBeenCalledTimes(2);
    for (const call of executeRawUnsafe.mock.calls) {
      expect(String(call[0])).toMatch(/pg_advisory_xact_lock/);
      expect(String(call[0])).toMatch(/hashtext/);
    }
  });

  it('locks in a stable ascending sort order regardless of input order (deadlock avoidance)', async () => {
    const executeRawUnsafe = vi.fn().mockResolvedValue(1);
    const tx = { $executeRawUnsafe: executeRawUnsafe } as unknown as TxClient;

    await lockProductsTx(tx, ['prod_c', 'prod_a', 'prod_b']);

    expect(executeRawUnsafe.mock.calls[0]?.[1]).toBe('prod_a');
    expect(executeRawUnsafe.mock.calls[1]?.[1]).toBe('prod_b');
    expect(executeRawUnsafe.mock.calls[2]?.[1]).toBe('prod_c');
  });

  it('de-duplicates repeated product ids (a sale can list the same product twice)', async () => {
    const executeRawUnsafe = vi.fn().mockResolvedValue(1);
    const tx = { $executeRawUnsafe: executeRawUnsafe } as unknown as TxClient;

    await lockProductsTx(tx, ['prod_a', 'prod_a']);

    expect(executeRawUnsafe).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter frontend exec vitest run src/lib/server/pos/product-lock.test.ts`
Expected: FAIL — `Cannot find module './product-lock'`

- [ ] **Step 3: Implement**

```typescript
// frontend/src/lib/server/pos/product-lock.ts
//
// Multi-key sibling of the protected withdrawals/lock.ts's single-user
// advisory lock, for the sale-creation transaction (Task 14) where a
// single sale can touch several products at once. Locks are acquired in
// a STABLE ASCENDING sort order (not request order) — this is what
// prevents a classic deadlock where sale A locks [prod_1, prod_2] while
// concurrently sale B locks [prod_2, prod_1].
import type { TxClient } from '@/lib/server/withdrawals/lock';

export async function lockProductsTx(tx: TxClient, productIds: string[]): Promise<void> {
  const unique = [...new Set(productIds)].sort();
  for (const id of unique) {
    await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', id);
  }
}
```

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter frontend exec vitest run src/lib/server/pos/product-lock.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/server/pos/product-lock.ts frontend/src/lib/server/pos/product-lock.test.ts
git commit -m "feat(pos): multi-product advisory lock for stock-safe sales"
```

---

### Task 14: `POST`/`GET /api/pos/[commerceSlug]/sales`

**Files:**
- Create: `frontend/src/app/api/pos/[commerceSlug]/sales/route.ts`
- Test: `frontend/src/app/api/pos/[commerceSlug]/sales/route.test.ts`

**Interfaces:**
- Consumes: `lockProductsTx` (Task 13), `requirePosAuth` (Task 7), `resolveCommerce` (Task 8), `clampLimit`/`decodeCursor`/`buildPage` (`@/lib/server/pagination/paginate` — not protected).
- Produces: `POST` body `{ items: [{ productId: string; quantity: number }] }` → `201 { saleId, totalAmount }` or `409 { error: 'INSUFFICIENT_STOCK', productId }`. `GET` → cursor-paginated `{ items: Sale[], nextCursor }`.

- [ ] **Step 1: Write the failing tests**

```typescript
// frontend/src/app/api/pos/[commerceSlug]/sales/route.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockNextCookies, __cookieStore } from '@/test-utils/mock-cookies';
import '@/test-utils/prisma-mock';

mockNextCookies();
vi.stubEnv('JWT_SECRET', 'a'.repeat(48));

import { prismaMock } from '@/test-utils/prisma-mock';
import { createPosAccessToken, POS_ACCESS_COOKIE, POS_CSRF_COOKIE } from '@/lib/server/pos/session';
import { POST } from './route';
import { NextRequest } from 'next/server';

beforeEach(() => {
  __cookieStore.clear();
});

async function authAsVendeur() {
  const token = await createPosAccessToken({ sub: 'emp_1', commerceId: 'com_1', role: 'VENDEUR' });
  (await import('next/headers')).cookies().then((s) => s.set(POS_ACCESS_COOKIE, token));
  prismaMock.posEmployee.findUnique.mockResolvedValue({
    id: 'emp_1', name: 'V', role: 'VENDEUR', commerceId: 'com_1', active: true,
  } as never);
  prismaMock.commerce.findUnique.mockResolvedValue({ id: 'com_1', slug: 'depot-mbote', name: 'D', currency: 'CDF' } as never);
}

function saleReq(body: unknown) {
  return new NextRequest('http://localhost/api/pos/depot-mbote/sales', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-csrf-token': 'tok', cookie: `${POS_CSRF_COOKIE}=tok` },
    body: JSON.stringify(body),
  });
}

const ctx = { params: Promise.resolve({ commerceSlug: 'depot-mbote' }) };

describe('POST /api/pos/[commerceSlug]/sales', () => {
  it('rejects an empty items array with 400', async () => {
    await authAsVendeur();
    const res = await POST(saleReq({ items: [] }), ctx);
    expect(res.status).toBe(400);
  });

  it('computes totalAmount server-side from current product prices, never from the client', async () => {
    await authAsVendeur();
    prismaMock.$transaction.mockImplementation(async (fn: unknown) => {
      const tx = {
        $executeRawUnsafe: vi.fn().mockResolvedValue(1),
        product: {
          findMany: vi.fn().mockResolvedValue([
            { id: 'prod_1', name: 'Coca-Cola 50cl', price: 1500, trackStock: true, stock: 48, active: true, commerceId: 'com_1' },
          ]),
          update: vi.fn().mockResolvedValue({}),
        },
        sale: { create: vi.fn().mockResolvedValue({ id: 'sale_1', totalAmount: 4500 }) },
      };
      return (fn as (tx: unknown) => Promise<unknown>)(tx);
    });

    // Client sends an attacker-controlled price of 1 — must be ignored.
    const res = await POST(
      saleReq({ items: [{ productId: 'prod_1', quantity: 3, price: 1 }] }),
      ctx,
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.totalAmount).toBe(4500); // 1500 * 3, NOT 1 * 3
  });

  it('returns 409 INSUFFICIENT_STOCK when a tracked product does not have enough stock', async () => {
    await authAsVendeur();
    prismaMock.$transaction.mockImplementation(async (fn: unknown) => {
      const tx = {
        $executeRawUnsafe: vi.fn().mockResolvedValue(1),
        product: {
          findMany: vi.fn().mockResolvedValue([
            { id: 'prod_1', name: 'Fanta Orange', price: 1500, trackStock: true, stock: 2, active: true, commerceId: 'com_1' },
          ]),
        },
      };
      return (fn as (tx: unknown) => Promise<unknown>)(tx);
    });

    const res = await POST(saleReq({ items: [{ productId: 'prod_1', quantity: 5 }] }), ctx);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe('INSUFFICIENT_STOCK');
    expect(body.productId).toBe('prod_1');
  });

  it('404s a product that does not belong to the resolved commerce (cross-tenant guard)', async () => {
    await authAsVendeur();
    prismaMock.$transaction.mockImplementation(async (fn: unknown) => {
      const tx = {
        $executeRawUnsafe: vi.fn().mockResolvedValue(1),
        product: { findMany: vi.fn().mockResolvedValue([]) }, // nothing matches commerceId filter
      };
      return (fn as (tx: unknown) => Promise<unknown>)(tx);
    });

    const res = await POST(saleReq({ items: [{ productId: 'prod_other_commerce', quantity: 1 }] }), ctx);
    expect(res.status).toBe(404);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter frontend exec vitest run "src/app/api/pos/\[commerceSlug\]/sales/route.test.ts"`
Expected: FAIL — `Cannot find module './route'`

- [ ] **Step 3: Implement the route**

```typescript
// frontend/src/app/api/pos/[commerceSlug]/sales/route.ts
//
// POST is the financially-critical path — mirrors the withdrawals route's
// lock-first-in-tx pattern (CLAUDE.md invariant), generalized to N
// products via lockProductsTx. Price is ALWAYS read from the current
// Product row inside the tx, never trusted from the request body — a
// client-sent `price` field (if present) is ignored entirely.
export const runtime = 'nodejs';

import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { requirePosAuth } from '@/lib/server/middleware/require-pos-auth';
import { resolveCommerce } from '@/lib/server/pos/resolve-commerce';
import { verifyPosCsrf } from '@/lib/server/pos/session';
import { lockProductsTx } from '@/lib/server/pos/product-lock';
import { prisma } from '@/lib/server/prisma';
import { clampLimit, decodeCursor, buildPage } from '@/lib/server/pagination/paginate';
import { makeRequestContext, withRequestContext } from '@/lib/server/observability/request-context';

const CreateBody = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().int().positive(),
      }),
    )
    .min(1),
});

export async function POST(
  req: NextRequest,
  routeCtx: { params: Promise<{ commerceSlug: string }> },
): Promise<NextResponse> {
  const ctx = makeRequestContext(req.headers);
  return withRequestContext(ctx, async () => {
    const csrfFail = verifyPosCsrf(req);
    if (csrfFail) return csrfFail;

    const auth = await requirePosAuth();
    if (auth instanceof NextResponse) return auth;

    const { commerceSlug } = await routeCtx.params;
    const commerce = await resolveCommerce(commerceSlug, auth);
    if (commerce instanceof NextResponse) return commerce;

    const json = await req.json().catch(() => null);
    const parsed = CreateBody.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'VALIDATION_FAILED', issues: parsed.error.issues },
        { status: 400, headers: { 'x-request-id': ctx.requestId } },
      );
    }
    const { items } = parsed.data;

    try {
      const result = await prisma.$transaction(
        async (tx) => {
          await lockProductsTx(tx, items.map((i) => i.productId));

          const products = await tx.product.findMany({
            where: { commerceId: commerce.id, id: { in: items.map((i) => i.productId) }, active: true },
          });
          const byId = new Map(products.map((p) => [p.id, p]));

          for (const item of items) {
            const product = byId.get(item.productId);
            if (!product) {
              return { ok: false as const, status: 404, code: 'PRODUCT_NOT_FOUND', productId: item.productId };
            }
            if (product.trackStock && product.stock < item.quantity) {
              return { ok: false as const, status: 409, code: 'INSUFFICIENT_STOCK', productId: item.productId };
            }
          }

          let totalAmount = 0;
          const saleItemsData = items.map((item) => {
            const product = byId.get(item.productId)!;
            const subtotal = product.price * item.quantity;
            totalAmount += subtotal;
            return {
              productId: product.id,
              productName: product.name,
              unitPrice: product.price,
              quantity: item.quantity,
              subtotal,
            };
          });

          for (const item of items) {
            const product = byId.get(item.productId)!;
            if (product.trackStock) {
              await tx.product.update({
                where: { id: product.id },
                data: { stock: { decrement: item.quantity } },
              });
            }
          }

          const sale = await tx.sale.create({
            data: {
              commerceId: commerce.id,
              employeeId: auth.employee.id,
              totalAmount,
              currency: commerce.currency,
              items: { create: saleItemsData },
            },
            select: { id: true, totalAmount: true },
          });

          return { ok: true as const, sale };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );

      if (!result.ok) {
        return NextResponse.json(
          { error: result.code, productId: result.productId },
          { status: result.status, headers: { 'x-request-id': ctx.requestId } },
        );
      }

      return NextResponse.json(
        { saleId: result.sale.id, totalAmount: result.sale.totalAmount },
        { status: 201, headers: { 'x-request-id': ctx.requestId } },
      );
    } catch (err) {
      if (
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (err as { code: unknown }).code === 'P2034'
      ) {
        return NextResponse.json(
          { error: 'TRANSIENT_CONFLICT', message: 'Please retry' },
          { status: 409, headers: { 'x-request-id': ctx.requestId } },
        );
      }
      throw err;
    }
  });
}

export async function GET(
  req: NextRequest,
  routeCtx: { params: Promise<{ commerceSlug: string }> },
): Promise<NextResponse> {
  const ctx = makeRequestContext(req.headers);
  return withRequestContext(ctx, async () => {
    const auth = await requirePosAuth();
    if (auth instanceof NextResponse) return auth;

    const { commerceSlug } = await routeCtx.params;
    const commerce = await resolveCommerce(commerceSlug, auth);
    if (commerce instanceof NextResponse) return commerce;

    const url = req.nextUrl;
    const limit = clampLimit(url.searchParams.get('limit'));
    const cursor = decodeCursor(url.searchParams.get('cursor'));

    const where: Prisma.SaleWhereInput = {
      commerceId: commerce.id,
      ...(cursor
        ? {
            OR: [
              { createdAt: { lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, id: { lt: cursor.id } },
            ],
          }
        : {}),
    };

    const rows = await prisma.sale.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      select: {
        id: true,
        totalAmount: true,
        currency: true,
        createdAt: true,
        employee: { select: { name: true } },
      },
    });

    return NextResponse.json(buildPage(rows, limit), { headers: { 'x-request-id': ctx.requestId } });
  });
}
```

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter frontend exec vitest run "src/app/api/pos/\[commerceSlug\]/sales/route.test.ts"`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add "frontend/src/app/api/pos/[commerceSlug]/sales"
git commit -m "feat(pos): stock-safe POST + paginated GET /api/pos/[commerceSlug]/sales"
```

---

## Étape 4 — API Dashboard & Rapports

### Task 15: Pure report-aggregation helpers

**Files:**
- Create: `frontend/src/lib/server/pos/report-aggregate.ts`
- Test: `frontend/src/lib/server/pos/report-aggregate.test.ts`

**Interfaces:**
- Consumes: nothing (pure functions over already-fetched rows).
- Produces (consumed by Task 16): `interface SaleItemRow { productId: string; productName: string; quantity: number; subtotal: number }`, `computeTopProducts(items: SaleItemRow[], limit?: number): { productId: string; name: string; qty: number; revenue: number }[]`, `computeSummary(sales: { totalAmount: number }[]): { totalAmount: number; salesCount: number; avgBasket: number }`.

- [ ] **Step 1: Write the failing tests**

```typescript
// frontend/src/lib/server/pos/report-aggregate.test.ts
import { describe, it, expect } from 'vitest';
import { computeTopProducts, computeSummary } from './report-aggregate';

describe('computeTopProducts', () => {
  it('groups by productId, sums qty/revenue, sorts descending by qty, caps at limit', () => {
    const items = [
      { productId: 'p1', productName: 'Primus', quantity: 30, subtotal: 60000 },
      { productId: 'p1', productName: 'Primus', quantity: 17, subtotal: 34000 },
      { productId: 'p2', productName: 'Coca-Cola', quantity: 38, subtotal: 57000 },
      { productId: 'p3', productName: 'Fanta', quantity: 5, subtotal: 7500 },
    ];
    // p1 (Primus) totals 30+17=47 units, p2 (Coca-Cola) totals 38 — 47 > 38,
    // so Primus sorts first under "descending by qty". p3 (Fanta, 5) is
    // excluded by the limit of 2.
    const result = computeTopProducts(items, 2);
    expect(result).toEqual([
      { productId: 'p1', name: 'Primus', qty: 47, revenue: 94000 },
      { productId: 'p2', name: 'Coca-Cola', qty: 38, revenue: 57000 },
    ]);
  });

  it('returns an empty array for no sales', () => {
    expect(computeTopProducts([])).toEqual([]);
  });
});

describe('computeSummary', () => {
  it('sums totalAmount, counts sales, computes the rounded average basket', () => {
    const result = computeSummary([{ totalAmount: 4500 }, { totalAmount: 2000 }, { totalAmount: 1000 }]);
    expect(result).toEqual({ totalAmount: 7500, salesCount: 3, avgBasket: 2500 });
  });

  it('avgBasket is 0 (not NaN/Infinity) for zero sales', () => {
    expect(computeSummary([])).toEqual({ totalAmount: 0, salesCount: 0, avgBasket: 0 });
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter frontend exec vitest run src/lib/server/pos/report-aggregate.test.ts`
Expected: FAIL — `Cannot find module './report-aggregate'`

- [ ] **Step 3: Implement**

```typescript
// frontend/src/lib/server/pos/report-aggregate.ts
//
// Pure aggregation over already-fetched rows (route layer does the Prisma
// query; this file only does arithmetic) — keeps the Dashboard/Rapports
// math unit-testable without a DB, same separation as withdrawals/guards.ts.
import 'server-only';

export interface SaleItemRow {
  productId: string;
  productName: string;
  quantity: number;
  subtotal: number;
}

export interface TopProduct {
  productId: string;
  name: string;
  qty: number;
  revenue: number;
}

export function computeTopProducts(items: SaleItemRow[], limit = 5): TopProduct[] {
  const byProduct = new Map<string, TopProduct>();
  for (const item of items) {
    const existing = byProduct.get(item.productId);
    if (existing) {
      existing.qty += item.quantity;
      existing.revenue += item.subtotal;
    } else {
      byProduct.set(item.productId, {
        productId: item.productId,
        name: item.productName,
        qty: item.quantity,
        revenue: item.subtotal,
      });
    }
  }
  return [...byProduct.values()].sort((a, b) => b.qty - a.qty).slice(0, limit);
}

export interface SalesSummary {
  totalAmount: number;
  salesCount: number;
  avgBasket: number;
}

export function computeSummary(sales: { totalAmount: number }[]): SalesSummary {
  const totalAmount = sales.reduce((sum, s) => sum + s.totalAmount, 0);
  const salesCount = sales.length;
  const avgBasket = salesCount === 0 ? 0 : Math.round(totalAmount / salesCount);
  return { totalAmount, salesCount, avgBasket };
}
```

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter frontend exec vitest run src/lib/server/pos/report-aggregate.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/server/pos/report-aggregate.ts frontend/src/lib/server/pos/report-aggregate.test.ts
git commit -m "feat(pos): pure top-products/summary aggregation helpers"
```

---

### Task 16: `GET /api/pos/[commerceSlug]/reports/summary`

**Files:**
- Create: `frontend/src/app/api/pos/[commerceSlug]/reports/summary/route.ts`
- Test: `frontend/src/app/api/pos/[commerceSlug]/reports/summary/route.test.ts`

**Interfaces:**
- Consumes: `computeTopProducts`/`computeSummary` (Task 15), `requirePosAuth` (Task 7), `resolveCommerce` (Task 8).
- Produces: `GET ?date=YYYY-MM-DD` (defaults to today, commerce-server-local date) → `200 { date, summary: SalesSummary, topProducts: TopProduct[], stockStatus: { productId, name, stock, low }[] }`. Powers both the Dashboard screen and the Rapports screen — same shape, so Task 20's frontend wiring hits one endpoint for both.

- [ ] **Step 1: Write the failing tests**

```typescript
// frontend/src/app/api/pos/[commerceSlug]/reports/summary/route.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockNextCookies, __cookieStore } from '@/test-utils/mock-cookies';
import '@/test-utils/prisma-mock';

mockNextCookies();
vi.stubEnv('JWT_SECRET', 'a'.repeat(48));

import { prismaMock } from '@/test-utils/prisma-mock';
import { createPosAccessToken, POS_ACCESS_COOKIE } from '@/lib/server/pos/session';
import { GET } from './route';
import { NextRequest } from 'next/server';

beforeEach(() => {
  __cookieStore.clear();
});

async function authAsVendeur() {
  const token = await createPosAccessToken({ sub: 'emp_1', commerceId: 'com_1', role: 'VENDEUR' });
  (await import('next/headers')).cookies().then((s) => s.set(POS_ACCESS_COOKIE, token));
  prismaMock.posEmployee.findUnique.mockResolvedValue({
    id: 'emp_1', name: 'V', role: 'VENDEUR', commerceId: 'com_1', active: true,
  } as never);
  prismaMock.commerce.findUnique.mockResolvedValue({ id: 'com_1', slug: 'depot-mbote', name: 'D', currency: 'CDF' } as never);
}

const ctx = { params: Promise.resolve({ commerceSlug: 'depot-mbote' }) };

describe('GET /api/pos/[commerceSlug]/reports/summary', () => {
  it('aggregates sales for the requested date into summary + topProducts + stockStatus', async () => {
    await authAsVendeur();
    prismaMock.sale.findMany.mockResolvedValue([
      {
        id: 'sale_1',
        totalAmount: 4500,
        items: [
          { productId: 'p1', productName: 'Coca-Cola 50cl', quantity: 3, subtotal: 4500 },
        ],
      },
    ] as never);
    prismaMock.product.findMany.mockResolvedValue([
      { id: 'p1', name: 'Coca-Cola 50cl', trackStock: true, stock: 48, lowStockThreshold: 10, active: true },
      { id: 'p2', name: 'Fanta Orange', trackStock: true, stock: 5, lowStockThreshold: 10, active: true },
    ] as never);

    const res = await GET(
      new NextRequest('http://localhost/api/pos/depot-mbote/reports/summary?date=2026-01-15'),
      ctx,
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.date).toBe('2026-01-15');
    expect(body.summary).toEqual({ totalAmount: 4500, salesCount: 1, avgBasket: 4500 });
    expect(body.topProducts[0]).toEqual({ productId: 'p1', name: 'Coca-Cola 50cl', qty: 3, revenue: 4500 });
    expect(body.stockStatus).toContainEqual({ productId: 'p2', name: 'Fanta Orange', stock: 5, low: true });
    expect(body.stockStatus).toContainEqual({ productId: 'p1', name: 'Coca-Cola 50cl', stock: 48, low: false });
  });

  it('rejects a malformed date with 400', async () => {
    await authAsVendeur();
    const res = await GET(
      new NextRequest('http://localhost/api/pos/depot-mbote/reports/summary?date=not-a-date'),
      ctx,
    );
    expect(res.status).toBe(400);
  });

  it('scopes the sale query to the resolved commerce id', async () => {
    await authAsVendeur();
    prismaMock.sale.findMany.mockResolvedValue([]);
    prismaMock.product.findMany.mockResolvedValue([]);

    await GET(new NextRequest('http://localhost/api/pos/depot-mbote/reports/summary'), ctx);
    expect(prismaMock.sale.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ commerceId: 'com_1' }) }),
    );
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter frontend exec vitest run "src/app/api/pos/\[commerceSlug\]/reports/summary/route.test.ts"`
Expected: FAIL — `Cannot find module './route'`

- [ ] **Step 3: Implement the route**

```typescript
// frontend/src/app/api/pos/[commerceSlug]/reports/summary/route.ts
export const runtime = 'nodejs';

import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requirePosAuth } from '@/lib/server/middleware/require-pos-auth';
import { resolveCommerce } from '@/lib/server/pos/resolve-commerce';
import { computeTopProducts, computeSummary } from '@/lib/server/pos/report-aggregate';
import { prisma } from '@/lib/server/prisma';
import { makeRequestContext, withRequestContext } from '@/lib/server/observability/request-context';

const DateQuery = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function GET(
  req: NextRequest,
  routeCtx: { params: Promise<{ commerceSlug: string }> },
): Promise<NextResponse> {
  const ctx = makeRequestContext(req.headers);
  return withRequestContext(ctx, async () => {
    const auth = await requirePosAuth();
    if (auth instanceof NextResponse) return auth;

    const { commerceSlug } = await routeCtx.params;
    const commerce = await resolveCommerce(commerceSlug, auth);
    if (commerce instanceof NextResponse) return commerce;

    const rawDate = req.nextUrl.searchParams.get('date') ?? todayIso();
    const parsedDate = DateQuery.safeParse(rawDate);
    if (!parsedDate.success) {
      return NextResponse.json(
        { error: 'VALIDATION_FAILED', message: 'date must be YYYY-MM-DD' },
        { status: 400, headers: { 'x-request-id': ctx.requestId } },
      );
    }
    const date = parsedDate.data;
    const dayStart = new Date(`${date}T00:00:00.000Z`);
    const dayEnd = new Date(`${date}T23:59:59.999Z`);

    const sales = await prisma.sale.findMany({
      where: { commerceId: commerce.id, createdAt: { gte: dayStart, lte: dayEnd } },
      select: {
        id: true,
        totalAmount: true,
        items: { select: { productId: true, productName: true, quantity: true, subtotal: true } },
      },
    });

    const allItems = sales.flatMap((s) => s.items);
    const summary = computeSummary(sales);
    const topProducts = computeTopProducts(allItems, 5);

    const products = await prisma.product.findMany({
      where: { commerceId: commerce.id, active: true, trackStock: true },
      select: { id: true, name: true, stock: true, lowStockThreshold: true },
    });
    const stockStatus = products.map((p) => ({
      productId: p.id,
      name: p.name,
      stock: p.stock,
      low: p.stock <= p.lowStockThreshold,
    }));

    return NextResponse.json(
      { date, summary, topProducts, stockStatus },
      { headers: { 'x-request-id': ctx.requestId } },
    );
  });
}
```

- [ ] **Step 4: Run to verify pass**

Run: `pnpm --filter frontend exec vitest run "src/app/api/pos/\[commerceSlug\]/reports/summary/route.test.ts"`
Expected: PASS

- [ ] **Step 5: Run the full backend test suite + build before moving to frontend wiring**

Run: `pnpm --filter frontend run typecheck && pnpm --filter frontend run lint && pnpm test && pnpm build`
Expected: all green

- [ ] **Step 6: Commit**

```bash
git add "frontend/src/app/api/pos/[commerceSlug]/reports"
git commit -m "feat(pos): GET /api/pos/[commerceSlug]/reports/summary"
```

---

## Étape 5 — Câblage frontend

### Task 17: Restructure routes under `[commerceSlug]`

**Files:**
- Move: `frontend/src/app/pos/login/page.tsx` → `frontend/src/app/pos/[commerceSlug]/login/page.tsx`
- Move: `frontend/src/app/pos/vente/page.tsx` → `frontend/src/app/pos/[commerceSlug]/vente/page.tsx`
- Move: `frontend/src/app/pos/produits/page.tsx` → `frontend/src/app/pos/[commerceSlug]/produits/page.tsx`
- Move: `frontend/src/app/pos/dashboard/page.tsx` → `frontend/src/app/pos/[commerceSlug]/dashboard/page.tsx`
- Move: `frontend/src/app/pos/rapports/page.tsx` → `frontend/src/app/pos/[commerceSlug]/rapports/page.tsx`
- Modify: `frontend/src/components/pos/nav-items.ts`, `frontend/src/components/pos/MobileBottomNav.tsx`, `frontend/src/components/pos/DesktopSideNav.tsx`, `frontend/src/components/pos/PosShell.tsx`
- Modify: `frontend/src/app/pos/page.tsx` (was a static redirect to `/pos/login`)

**Interfaces:**
- Consumes: nothing new — pure restructuring of Session 1's UI-only work.
- Produces: every `/pos/[commerceSlug]/*` page now reads `commerceSlug` via `useParams()` and threads it into nav links and API calls (consumed by Tasks 19–22).

- [ ] **Step 1: Move the 5 page files**

```bash
mkdir -p "frontend/src/app/pos/[commerceSlug]"
git mv frontend/src/app/pos/login "frontend/src/app/pos/[commerceSlug]/login"
git mv frontend/src/app/pos/vente "frontend/src/app/pos/[commerceSlug]/vente"
git mv frontend/src/app/pos/produits "frontend/src/app/pos/[commerceSlug]/produits"
git mv frontend/src/app/pos/dashboard "frontend/src/app/pos/[commerceSlug]/dashboard"
git mv frontend/src/app/pos/rapports "frontend/src/app/pos/[commerceSlug]/rapports"
```

- [ ] **Step 2: Make nav items slug-aware**

Replace `frontend/src/components/pos/nav-items.ts` entirely:

```typescript
import type { IconName } from '@/components/ui/Icon';

export interface PosNavItem {
  segment: string;
  icon: IconName;
  label: string;
}

export const POS_NAV_ITEMS: PosNavItem[] = [
  { segment: 'vente', icon: 'shopping-cart', label: 'Vente' },
  { segment: 'produits', icon: 'package', label: 'Produits' },
  { segment: 'dashboard', icon: 'bar-chart-2', label: 'Dashboard' },
  { segment: 'rapports', icon: 'file-text', label: 'Rapports' },
];

export function posHref(commerceSlug: string, segment: string): string {
  return `/pos/${commerceSlug}/${segment}`;
}
```

- [ ] **Step 3: Update `MobileBottomNav.tsx` to build hrefs from the URL's commerceSlug**

In `frontend/src/components/pos/MobileBottomNav.tsx`, replace the body with:

```typescript
'use client';

import Link from 'next/link';
import { usePathname, useParams } from 'next/navigation';
import { cn } from '@/lib/utils';
import { Icon } from '@/components/ui/Icon';
import { POS_NAV_ITEMS, posHref } from './nav-items';

export function MobileBottomNav() {
  const pathname = usePathname();
  const params = useParams<{ commerceSlug: string }>();
  const commerceSlug = params.commerceSlug;

  return (
    <div className="bg-surface border-border fixed bottom-0 left-0 right-0 flex border-t md:hidden">
      {POS_NAV_ITEMS.map((item) => {
        const href = posHref(commerceSlug, item.segment);
        const active = pathname.startsWith(href);
        return (
          <Link
            key={item.segment}
            href={href}
            className={cn(
              'flex min-h-[48px] flex-1 flex-col items-center gap-0.5 py-2',
              active ? 'text-primary' : 'text-muted-foreground',
            )}
          >
            <Icon i={item.icon} size={20} />
            <span className="text-xs">{item.label}</span>
            {active && <div className="bg-primary mt-0.5 h-1 w-1 rounded-full" />}
          </Link>
        );
      })}
    </div>
  );
}
```

- [ ] **Step 4: Apply the identical pattern to `DesktopSideNav.tsx`**

Same transformation as Step 3 — replace `POS_NAV_ITEMS.map((item) => item.href/item.label)` usage with `posHref(commerceSlug, item.segment)`, reading `commerceSlug` via `useParams<{ commerceSlug: string }>()`.

- [ ] **Step 5: Update `frontend/src/app/pos/page.tsx` — no default commerce yet, this becomes a placeholder until Task 21 wires real "last used commerce" resolution**

```typescript
import { redirect } from 'next/navigation';

// TODO(Task 21): resolve the caller's last-used commerce slug from a
// cookie instead of hardcoding the dev seed's slug.
export default function PosIndexPage() {
  redirect('/pos/depot-mbote/login');
}
```

- [ ] **Step 6: Build to verify the route tree resolves**

Run: `pnpm build`
Expected: route table lists `○ /pos/[commerceSlug]/login`, `/vente`, `/produits`, `/dashboard`, `/rapports` (dynamic — will show as `ƒ` since they now depend on a route param) with no errors.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/app/pos frontend/src/components/pos
git commit -m "refactor(pos): move pages under /pos/[commerceSlug] for multi-tenant routing"
```

---

### Task 18: `posApi` fetch client

**Files:**
- Create: `frontend/src/lib/posApi.ts`

**Interfaces:**
- Consumes: `ApiError` (exported, read-only import from the protected `@/lib/api` — reused for a consistent `.code`-based error contract, never modifies that file).
- Produces (consumed by Tasks 19–22): `posApi<T>(commerceSlug: string, path: string, options?): Promise<T>` — same idempotent-GET-retry + CSRF + `credentials:'include'` contract as the main app's `api()`, but pointed at `/api/pos/[commerceSlug]/auth/refresh` on a 401 instead of `/api/auth/refresh`, and reading/writing the `${COOKIE_PREFIX}-pos-csrf` cookie instead of the main app's CSRF cookie.

- [ ] **Step 1: Implement directly (structural fetch-wrapper — parity-tested by the E2E manual pass in Task 22, not unit tests, exactly like the protected sibling `lib/api.ts` it mirrors)**

```typescript
// frontend/src/lib/posApi.ts
//
// POS counterpart to the protected lib/api.ts — same contract (CSRF
// header on mutations, single-flight refresh-on-401, retry only GET/HEAD)
// but pointed at the POS-scoped auth endpoints and cookie namespace so a
// POS employee session never collides with a main-app User session in the
// same browser. Reuses the exported `ApiError` class from lib/api.ts so
// frontend code can switch on `.code` identically in both surfaces.
import { ApiError } from '@/lib/api';
import { COOKIE_PREFIX } from '@/lib/constants';

const POS_CSRF_COOKIE_NAME = `${COOKIE_PREFIX}-pos-csrf`;
const POS_CSRF_STORAGE_KEY = `${COOKIE_PREFIX}-pos-csrf`;

function getPosCsrfToken(): string | null {
  if (typeof window === 'undefined') return null;
  const fromStorage = localStorage.getItem(POS_CSRF_STORAGE_KEY);
  if (fromStorage) return fromStorage;
  const escaped = POS_CSRF_COOKIE_NAME.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]*)`));
  return match && match[1] ? decodeURIComponent(match[1]) : null;
}

export function storePosCsrfToken(token: string): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(POS_CSRF_STORAGE_KEY, token);
}

export function clearPosCsrfToken(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(POS_CSRF_STORAGE_KEY);
}

let refreshPromise: Promise<boolean> | null = null;

async function refreshPosAccessToken(commerceSlug: string): Promise<boolean> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const res = await fetch(`/api/pos/${commerceSlug}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      if (res.ok) {
        const data = (await res.json()) as { csrfToken?: string };
        if (data.csrfToken) storePosCsrfToken(data.csrfToken);
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

interface PosApiOptions {
  method?: string;
  body?: unknown;
  _isRetryAfterRefresh?: boolean;
}

export async function posApi<T = unknown>(
  commerceSlug: string,
  path: string,
  options: PosApiOptions = {},
): Promise<T> {
  const { method = 'GET', body, _isRetryAfterRefresh = false } = options;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };

  const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase());
  if (isMutation) {
    const csrf = getPosCsrfToken();
    if (csrf) headers['x-csrf-token'] = csrf;
  }

  const res = await fetch(`/api/pos/${commerceSlug}${path}`, {
    method,
    headers,
    credentials: 'include',
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  if (!res.ok) {
    if (res.status === 401 && !_isRetryAfterRefresh && !path.startsWith('/auth/refresh')) {
      const refreshed = await refreshPosAccessToken(commerceSlug);
      if (refreshed) {
        return posApi<T>(commerceSlug, path, { ...options, _isRetryAfterRefresh: true });
      }
    }
    let errorBody: Record<string, unknown> = {};
    try {
      errorBody = await res.json();
    } catch {
      // no JSON body
    }
    throw new ApiError(res.status, (errorBody.error as string) ?? `Error ${res.status}`, errorBody);
  }

  return res.json() as Promise<T>;
}
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter frontend exec tsc --noEmit`
Expected: no new errors

- [ ] **Step 3: Commit**

```bash
git add frontend/src/lib/posApi.ts
git commit -m "feat(pos): posApi fetch client (CSRF + refresh-on-401, own cookie namespace)"
```

---

### Task 19: Wire the Login page to real auth

**Files:**
- Modify: `frontend/src/app/pos/[commerceSlug]/login/page.tsx`

**Interfaces:**
- Consumes: `posApi` (Task 18), `POST /api/pos/[commerceSlug]/auth/login` (Task 9).

- [ ] **Step 1: Replace the mock `handleConnexion` with a real API call**

In `frontend/src/app/pos/[commerceSlug]/login/page.tsx`, replace the component body's imports and `handleConnexion`:

```typescript
'use client';

import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { posApi, storePosCsrfToken } from '@/lib/posApi';
import { ApiError } from '@/lib/api';

const PIN_LENGTH = 4;
const NUMPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];

export default function LoginPage() {
  const router = useRouter();
  const { commerceSlug } = useParams<{ commerceSlug: string }>();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function pressKey(key: string) {
    if (key === '' || submitting) return;
    setError(null);
    if (key === '⌫') {
      setPin((p) => p.slice(0, -1));
      return;
    }
    setPin((p) => (p.length < PIN_LENGTH ? p + key : p));
  }

  async function handleConnexion() {
    if (pin.length !== PIN_LENGTH || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await posApi<{ employee: { id: string; name: string; role: string } }>(
        commerceSlug,
        '/auth/login',
        { method: 'POST', body: { pin } },
      );
      const meRes = await fetch(`/api/pos/${commerceSlug}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      const meJson = (await meRes.json()) as { csrfToken?: string };
      if (meJson.csrfToken) storePosCsrfToken(meJson.csrfToken);
      router.push(`/pos/${commerceSlug}/vente`);
    } catch (err) {
      setPin('');
      if (err instanceof ApiError && err.code === 'LOCKED_OUT') {
        setError('Compte temporairement verrouillé. Contactez votre patron.');
      } else {
        setError('Code incorrect.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  // ...JSX unchanged below this line, except:
  //  - render `error` under the PIN dots when non-null
  //  - the "Connexion" Button gets `disabled={pin.length !== PIN_LENGTH || submitting}`
}
```

Note: the login POST itself doesn't return a `csrfToken` (Task 9's response body is `{ employee, commerceName }`) — the snippet above calls `refresh` right after `login` specifically to obtain one, since `setPosCsrfCookie()` sets an `httpOnly: false` cookie but the *value* still needs to reach `localStorage` for `posApi`'s CSRF header to work without a page reload. Keep this two-call sequence.

- [ ] **Step 2: Manual verification (dev server)**

Run: `pnpm dev`, then in a browser visit `http://localhost:3000/pos/depot-mbote/login`, enter PIN `1234` on the numpad, tap Connexion.
Expected: redirected to `/pos/depot-mbote/vente`; `document.cookie` contains `app-pos-access` and `app-pos-csrf`.

- [ ] **Step 3: Commit**

```bash
git add "frontend/src/app/pos/[commerceSlug]/login/page.tsx"
git commit -m "feat(pos): wire Login page to POST /api/pos/[commerceSlug]/auth/login"
```

---

### Task 20: Wire the Produits page to real CRUD

**Files:**
- Modify: `frontend/src/app/pos/[commerceSlug]/produits/page.tsx`
- Modify: `frontend/src/components/pos/ProductEditForm.tsx`
- Delete: `frontend/src/components/pos/pos-data.ts` usages in this page (the mock `POS_PRODUCTS` array — keep the file for now since Tasks 21/22 dashboard/rapports mock arrays get replaced in Task 22, delete the whole file at the end of Task 22)

**Interfaces:**
- Consumes: `posApi` (Task 18), `GET`/`POST /api/pos/[commerceSlug]/products` (Task 11), `PATCH /api/pos/[commerceSlug]/products/[id]` (Task 12).

- [ ] **Step 1: Replace the page's data source with a fetch + loading/error state**

```typescript
'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import { PosShell } from '@/components/pos/PosShell';
import { ProductListItem } from '@/components/pos/ProductListItem';
import { ProductEditForm } from '@/components/pos/ProductEditForm';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { posApi } from '@/lib/posApi';
import type { PosProduct } from '@/components/pos/pos-data';

export default function ProduitsPage() {
  const { commerceSlug } = useParams<{ commerceSlug: string }>();
  const [products, setProducts] = useState<PosProduct[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await posApi<{ items: (PosProduct & { id: string })[] }>(
        commerceSlug,
        '/products',
      );
      setProducts(data.items);
    } catch {
      setError('Impossible de charger les produits.');
    }
  }, [commerceSlug]);

  useEffect(() => {
    load();
  }, [load]);

  const editingProduct = products?.find((p) => (p as { id: string }).id === editingId) ?? null;

  if (error) {
    return (
      <PosShell title="Produits">
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">{error}</p>
      </PosShell>
    );
  }

  if (!products) {
    return (
      <PosShell title="Produits">
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">Chargement…</p>
      </PosShell>
    );
  }

  return (
    <PosShell title="Produits">
      <div className="pb-4 pt-4 md:px-6 md:pt-6">
        <div className="px-4 pb-3 md:px-4">
          <Button>
            <Icon i="plus" size={18} />
            Ajouter un produit
          </Button>
        </div>

        <div className="flex flex-col gap-2 px-4 md:px-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {products.length} produits
          </p>
          <div className="grid gap-2 md:grid-cols-2">
            {products.map((p) => (
              <ProductListItem
                key={(p as { id: string }).id}
                product={p}
                onEdit={() => setEditingId((p as { id: string }).id)}
              />
            ))}
          </div>
        </div>

        {editingProduct && (
          <ProductEditForm
            product={editingProduct as PosProduct & { id: string }}
            onClose={() => setEditingId(null)}
            onSaved={async () => {
              setEditingId(null);
              await load();
            }}
            commerceSlug={commerceSlug}
          />
        )}
      </div>
    </PosShell>
  );
}
```

- [ ] **Step 2: Update `ProductEditForm.tsx` to actually PATCH on save**

In `frontend/src/components/pos/ProductEditForm.tsx`, change the props and the "Enregistrer" button:

```typescript
'use client';

import { useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { Toggle } from '@/components/ui/Toggle';
import { Button } from '@/components/ui/Button';
import { posApi } from '@/lib/posApi';
import { formatPrice } from '@/lib/utils';
import type { PosProduct } from './pos-data';

export function ProductEditForm({
  product,
  onClose,
  onSaved,
  commerceSlug,
}: {
  product: PosProduct & { id: string };
  onClose: () => void;
  onSaved: () => void;
  commerceSlug: string;
}) {
  const [trackStock, setTrackStock] = useState(product.stock !== null);
  const [active, setActive] = useState(product.active);
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    try {
      await posApi(commerceSlug, `/products/${product.id}`, {
        method: 'PATCH',
        body: { trackStock, active },
      });
      onSaved();
    } finally {
      setSaving(false);
    }
  }

  // ...JSX unchanged, except the Button at the bottom becomes:
  // <Button onClick={handleSave} disabled={saving}>
  //   {saving ? 'Enregistrement…' : 'Enregistrer les modifications'}
  // </Button>
}
```

- [ ] **Step 3: Manual verification**

With the dev server running and logged in as PATRON (PIN `1234`) at `/pos/depot-mbote/produits`: toggle "Produit actif" off on a product, click Enregistrer.
Expected: the list re-fetches and shows the product at reduced opacity (inactive state); `pnpm db:studio` confirms `Product.active = false` in the DB.

- [ ] **Step 4: Commit**

```bash
git add "frontend/src/app/pos/[commerceSlug]/produits/page.tsx" frontend/src/components/pos/ProductEditForm.tsx
git commit -m "feat(pos): wire Produits page to real product CRUD"
```

---

### Task 21: Wire the Vente page to real products + sale creation

**Files:**
- Modify: `frontend/src/app/pos/[commerceSlug]/vente/page.tsx`

**Interfaces:**
- Consumes: `posApi` (Task 18), `GET /api/pos/[commerceSlug]/products` (Task 11), `POST /api/pos/[commerceSlug]/sales` (Task 14).

- [ ] **Step 1: Replace the static `PRODUCTS` array with a fetch, and `handleValider` with a real POST**

```typescript
'use client';

import { useEffect, useMemo, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import { PosShell } from '@/components/pos/PosShell';
import { SaleProductCard } from '@/components/pos/SaleProductCard';
import { CartItemRow } from '@/components/pos/CartItemRow';
import { Button } from '@/components/ui/Button';
import { posApi } from '@/lib/posApi';
import { formatPrice } from '@/lib/utils';

interface ApiProduct {
  id: string;
  name: string;
  price: number;
  active: boolean;
}

export default function VentePage() {
  const { commerceSlug } = useParams<{ commerceSlug: string }>();
  const [products, setProducts] = useState<ApiProduct[] | null>(null);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const data = await posApi<{ items: ApiProduct[] }>(commerceSlug, '/products');
    setProducts(data.items.filter((p) => p.active));
  }, [commerceSlug]);

  useEffect(() => {
    load();
  }, [load]);

  const cartEntries = useMemo(
    () =>
      (products ?? [])
        .filter((p) => (cart[p.id] ?? 0) > 0)
        .map((p) => ({ ...p, qty: cart[p.id] ?? 0 })),
    [products, cart],
  );
  const total = cartEntries.reduce((sum, item) => sum + item.price * item.qty, 0);

  function addToCart(id: string) {
    setCart((c) => ({ ...c, [id]: (c[id] ?? 0) + 1 }));
  }
  function increment(id: string) {
    setCart((c) => ({ ...c, [id]: (c[id] ?? 0) + 1 }));
  }
  function decrement(id: string) {
    setCart((c) => {
      const next = (c[id] ?? 0) - 1;
      if (next > 0) return { ...c, [id]: next };
      const rest = { ...c };
      delete rest[id];
      return rest;
    });
  }
  function remove(id: string) {
    setCart((c) => {
      const rest = { ...c };
      delete rest[id];
      return rest;
    });
  }

  async function handleValider() {
    if (cartEntries.length === 0 || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await posApi(commerceSlug, '/sales', {
        method: 'POST',
        body: { items: cartEntries.map((item) => ({ productId: item.id, quantity: item.qty })) },
      });
      setCart({});
      await load(); // refresh stock-derived active/prices
    } catch {
      setError('Vente impossible — vérifiez le stock et réessayez.');
    } finally {
      setSubmitting(false);
    }
  }

  if (!products) {
    return (
      <PosShell title="Vente">
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">Chargement…</p>
      </PosShell>
    );
  }

  return (
    <PosShell title="Vente">
      <div className="flex flex-col gap-4 px-3 pb-4 pt-3 md:px-10 md:pt-6">
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Produits
          </p>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {products.map((p) => (
              <SaleProductCard
                key={p.id}
                name={p.name}
                price={p.price}
                inCart={(cart[p.id] ?? 0) > 0}
                onClick={() => addToCart(p.id)}
              />
            ))}
          </div>
        </div>

        <div className="bg-surface border-border overflow-hidden rounded-lg border md:max-w-md">
          <div className="border-border flex items-center justify-between border-b px-3 pb-1 pt-3">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Panier
            </p>
            <span className="bg-primary text-primary-foreground rounded-full px-2 py-0.5 text-xs font-bold">
              {cartEntries.length}
            </span>
          </div>

          {cartEntries.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">
              Aucun produit sélectionné.
            </p>
          ) : (
            <div className="px-3">
              {cartEntries.map((item) => (
                <CartItemRow
                  key={item.id}
                  name={item.name}
                  price={item.price}
                  qty={item.qty}
                  onIncrement={() => increment(item.id)}
                  onDecrement={() => decrement(item.id)}
                  onRemove={() => remove(item.id)}
                />
              ))}
            </div>
          )}

          {error && <p className="px-3 pb-2 text-xs text-accent">{error}</p>}

          <div className="flex items-center justify-between px-3 pb-2 pt-3">
            <span className="text-sm font-medium text-muted-foreground">Total à payer</span>
            <div className="flex items-baseline gap-1">
              <span className="font-headings text-3xl font-bold text-foreground">
                {formatPrice(total)}
              </span>
              <span className="text-sm font-medium text-muted-foreground">FC</span>
            </div>
          </div>

          <div className="px-3 pb-3">
            <Button size="lg" disabled={cartEntries.length === 0 || submitting} onClick={handleValider}>
              {submitting ? 'Enregistrement…' : `Valider la vente — ${formatPrice(total)} FC`}
            </Button>
          </div>
        </div>
      </div>
    </PosShell>
  );
}
```

- [ ] **Step 2: Manual verification — the core financial-integrity check**

With the dev server running, log in as VENDEUR (PIN `5678`) at `/pos/depot-mbote/vente`, add 3× "Fanta Orange" (seeded stock = 5) to the cart, validate.
Expected: sale succeeds, `pnpm db:studio` shows `Product.stock` for Fanta Orange now `2`. Add 3× more Fanta Orange and validate again.
Expected: **rejected** — the error banner shows "Vente impossible…" (409 INSUFFICIENT_STOCK, since only 2 remain), and `Product.stock` stays at `2` (no partial decrement).

- [ ] **Step 3: Commit**

```bash
git add "frontend/src/app/pos/[commerceSlug]/vente/page.tsx"
git commit -m "feat(pos): wire Vente page to real products + stock-safe sale creation"
```

---

### Task 22: Wire the Dashboard + Rapports pages to `reports/summary`

**Files:**
- Modify: `frontend/src/app/pos/[commerceSlug]/dashboard/page.tsx`
- Modify: `frontend/src/app/pos/[commerceSlug]/rapports/page.tsx`
- Delete: `frontend/src/components/pos/pos-data.ts` (no longer referenced anywhere once this task lands)

**Interfaces:**
- Consumes: `posApi` (Task 18), `GET /api/pos/[commerceSlug]/reports/summary` (Task 16).

- [ ] **Step 1: Replace Dashboard's static `POS_TOP_PRODUCTS`/`POS_STOCK_ITEMS` with a fetch**

In `frontend/src/app/pos/[commerceSlug]/dashboard/page.tsx`, replace the imports and add data-fetching:

```typescript
'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { PosShell } from '@/components/pos/PosShell';
import { Icon } from '@/components/ui/Icon';
import { StatTile } from '@/components/pos/StatTile';
import { RankedProductRow } from '@/components/pos/RankedProductRow';
import { StockStatusRow } from '@/components/pos/StockStatusRow';
import { posApi } from '@/lib/posApi';
import { formatPrice } from '@/lib/utils';

interface ReportSummary {
  date: string;
  summary: { totalAmount: number; salesCount: number; avgBasket: number };
  topProducts: { productId: string; name: string; qty: number; revenue: number }[];
  stockStatus: { productId: string; name: string; stock: number; low: boolean }[];
}

export default function DashboardPage() {
  const { commerceSlug } = useParams<{ commerceSlug: string }>();
  const [report, setReport] = useState<ReportSummary | null>(null);

  useEffect(() => {
    posApi<ReportSummary>(commerceSlug, '/reports/summary').then(setReport);
  }, [commerceSlug]);

  if (!report) {
    return (
      <PosShell title="Dashboard">
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">Chargement…</p>
      </PosShell>
    );
  }

  const maxQty = Math.max(1, ...report.topProducts.map((p) => p.qty));
  const lowStockCount = report.stockStatus.filter((s) => s.low).length;

  return (
    <PosShell title="Dashboard">
      <div className="flex flex-col gap-4 pb-4 md:gap-8 md:px-10 md:py-6">
        <div className="bg-primary px-5 pb-7 pt-6 md:rounded-xl md:p-8">
          <p className="text-sm text-primary-foreground opacity-80">Recette du jour</p>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-headings text-5xl font-bold leading-none text-primary-foreground md:text-6xl">
              {formatPrice(report.summary.totalAmount)}
            </span>
            <span className="font-headings text-xl font-medium text-primary-foreground opacity-70">
              FC
            </span>
          </div>

          <div className="mt-5 grid grid-cols-3 gap-2 md:mt-6 md:gap-3">
            <StatTile value={String(report.summary.salesCount)} label="Ventes" />
            <StatTile value={formatPrice(report.summary.avgBasket)} label="Panier moy." />
            <StatTile
              value={String(lowStockCount)}
              label="Stock bas"
              tone="accent"
              href={`/pos/${commerceSlug}/produits`}
            />
          </div>
        </div>

        <div className="grid gap-4 px-4 md:grid-cols-2 md:gap-8 md:px-0">
          <div>
            <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Produits les plus vendus
            </p>
            <div className="bg-surface border-border overflow-hidden rounded-lg border">
              {report.topProducts.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-muted-foreground">
                  Aucune vente aujourd&rsquo;hui.
                </p>
              ) : (
                report.topProducts.map((p, i) => (
                  <RankedProductRow
                    key={p.productId}
                    rank={i + 1}
                    name={p.name}
                    qty={p.qty}
                    revenue={p.revenue}
                    maxQty={maxQty}
                    isLast={i === report.topProducts.length - 1}
                  />
                ))
              )}
            </div>
          </div>

          <div>
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                État du stock
              </p>
              <Link href={`/pos/${commerceSlug}/produits`} className="text-primary text-xs font-medium md:text-sm">
                Gérer →
              </Link>
            </div>
            <div className="bg-surface border-border overflow-hidden rounded-lg border">
              {report.stockStatus.map((s, i) => (
                <StockStatusRow
                  key={s.productId}
                  name={s.name}
                  qty={s.stock}
                  low={s.low}
                  isLast={i === report.stockStatus.length - 1}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 px-4 md:flex md:gap-4 md:px-0">
          <Link
            href={`/pos/${commerceSlug}/produits`}
            className="bg-surface border-border flex items-center gap-2 rounded-lg border px-3 py-3 md:flex-1 md:px-6 md:py-4"
          >
            <Icon i="package" size={18} />
            <span className="text-sm font-medium text-foreground md:text-base">Produits</span>
          </Link>
          <Link
            href={`/pos/${commerceSlug}/rapports`}
            className="bg-surface border-border flex items-center gap-2 rounded-lg border px-3 py-3 md:flex-1 md:px-6 md:py-4"
          >
            <Icon i="file-text" size={18} />
            <span className="text-sm font-medium text-foreground md:text-base">Rapports</span>
          </Link>
        </div>
      </div>
    </PosShell>
  );
}
```

Note: the period tabs (Jour/Semaine/Mois) from Session 1's mock UI are dropped from this wiring pass — `reports/summary` only accepts a single `date`, not a range. Flagged as an open question below; Jour-only is shipped now so the screen is real end-to-end.

- [ ] **Step 2: Replace Rapports' static data with a fetch, keep the local `generated` toggle**

In `frontend/src/app/pos/[commerceSlug]/rapports/page.tsx`, replace the `POS_REPORT_ROWS` import and constants with a fetch, and replace the two `ReportTable` call sites' data source:

```typescript
'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { PosShell } from '@/components/pos/PosShell';
import { Icon } from '@/components/ui/Icon';
import { Button } from '@/components/ui/Button';
import { ReportTable } from '@/components/pos/ReportTable';
import { posApi } from '@/lib/posApi';
import { formatPrice } from '@/lib/utils';

interface ReportSummary {
  date: string;
  summary: { totalAmount: number; salesCount: number; avgBasket: number };
  topProducts: { productId: string; name: string; qty: number; revenue: number }[];
}

export default function RapportsPage() {
  const { commerceSlug } = useParams<{ commerceSlug: string }>();
  const [report, setReport] = useState<ReportSummary | null>(null);
  const [generated, setGenerated] = useState(false);

  useEffect(() => {
    posApi<ReportSummary>(commerceSlug, '/reports/summary').then(setReport);
  }, [commerceSlug]);

  if (!report) {
    return (
      <PosShell title="Rapports">
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">Chargement…</p>
      </PosShell>
    );
  }

  const rows = report.topProducts.map((p) => ({ name: p.name, qty: p.qty, total: p.revenue }));
  const reportDateLabel = new Date(`${report.date}T00:00:00`).toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  // ...JSX unchanged from the Session 1 version EXCEPT:
  //  - every `POS_REPORT_ROWS` reference becomes `rows`
  //  - every `TOTAL_QTY`/`TOTAL_AMOUNT` becomes `report.summary.salesCount`/`report.summary.totalAmount`
  //  - every hardcoded "Lundi 14 juillet 2025" / "63" / "3 254 FC" becomes
  //    `reportDateLabel` / `report.summary.salesCount` / `${formatPrice(report.summary.avgBasket)} FC`
  //  - onClick={() => window.print()} stays as-is (already wired last session)
}
```

- [ ] **Step 3: Delete the now-unreferenced mock data file**

```bash
git rm frontend/src/components/pos/pos-data.ts
```

Run: `pnpm --filter frontend exec tsc --noEmit`
Expected: no "Cannot find module './pos-data'" errors (confirms every consumer was updated in Tasks 20–22).

- [ ] **Step 4: Manual verification**

At `/pos/depot-mbote/dashboard`, after completing the two sales from Task 21's manual check: "Recette du jour" shows the sum of those sales; "Fanta Orange" appears in "État du stock" flagged "Stock bas" (stock 2 ≤ threshold 10... note the seed's `lowStockThreshold` default is 10, so Fanta Orange shows low at stock 5 and still at stock 2).
At `/pos/depot-mbote/rapports`, click "Générer le rapport PDF": the generated view shows the same totals; click "Imprimer": the browser print dialog opens.

- [ ] **Step 5: Full regression pass**

Run: `pnpm format && pnpm lint && pnpm typecheck && pnpm test && pnpm build`
Expected: all green.

- [ ] **Step 6: Commit**

```bash
git add "frontend/src/app/pos/[commerceSlug]/dashboard/page.tsx" "frontend/src/app/pos/[commerceSlug]/rapports/page.tsx"
git rm frontend/src/components/pos/pos-data.ts
git commit -m "feat(pos): wire Dashboard + Rapports to reports/summary; retire mock data"
```

---

## Self-Review Notes (completed during authoring, kept for the executor)

**Spec coverage:** "modèles Prisma (Organization/Commerce, Product, Sale, SaleItem)" → Task 1. "auth PIN dédiée" → Tasks 4–10. "isolation multi-tenant par Organization" → Task 8's `resolveCommerce` (404-not-403 cross-tenant guard) applied in every route from Task 11 onward, plus Task 17's slug-scoped routing. Every one of the 5 previously-mocked UI screens gets a real data source (Tasks 19–22).

**Placeholder scan:** no TBD/TODO left except the one explicitly-labeled `TODO(Task 21)` in Task 17 Step 5, which is intentional — it names exactly which later task removes it (Task 22's "last used commerce" note is an **open question**, not a hidden gap — see below).

**Type consistency check:** `PosAuthContext.employee.role` (Task 7) is `PosRole = 'PATRON' | 'VENDEUR'` throughout — same union used in `session.ts`'s `PosAccessPayload.role`, `require-pos-auth.ts`'s `POS_ROLE_RANK`, and every route handler's `requirePosRole()` call. `ResolvedCommerce` (Task 8) fields (`id, slug, name, currency`) match exactly what Tasks 11–16 destructure. `SaleItemRow`/`TopProduct`/`SalesSummary` (Task 15) field names match Task 16's route assembly and Task 22's frontend `ReportSummary` interface.

## Open questions surfaced during planning (not blockers — flagged for after this plan ships)

1. **Default/"last used" commerce resolution** — Task 17 Step 5 hardcodes the redirect to the seeded `depot-mbote` slug. A real multi-commerce deployment needs either a commerce picker screen or a "remember last commerce" cookie set on successful login. Not built here (out of scope for "Prisma models + PIN auth + multi-tenant isolation").
2. **Dashboard/Rapports period tabs (Jour/Semaine/Mois)** — `reports/summary` only supports a single `date`. Wiring "Semaine"/"Mois" needs either a date-range variant of the endpoint or client-side aggregation across multiple day-calls. Task 22 ships "Jour" only.
3. **Low-stock notifications** — the existing `createNotification`/outbox machinery could fire a notification to the Organization owner's `User` account when a product crosses its `lowStockThreshold`, but this wasn't asked for — flagging as a natural follow-up, not building it now.
