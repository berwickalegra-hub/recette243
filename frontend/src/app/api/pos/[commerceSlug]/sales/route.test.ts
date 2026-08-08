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
    id: 'emp_1',
    name: 'V',
    role: 'VENDEUR',
    commerceId: 'com_1',
    active: true,
  } as never);
  prismaMock.commerce.findUnique.mockResolvedValue({
    id: 'com_1',
    slug: 'depot-mbote',
    name: 'D',
    currency: 'CDF',
  } as never);
}

function saleReq(body: unknown) {
  return new NextRequest('http://localhost/api/pos/depot-mbote/sales', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': 'tok',
      cookie: `${POS_CSRF_COOKIE}=tok`,
    },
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
            {
              id: 'prod_1',
              name: 'Coca-Cola 50cl',
              price: 1500,
              trackStock: true,
              stock: 48,
              active: true,
              commerceId: 'com_1',
            },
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
            {
              id: 'prod_1',
              name: 'Fanta Orange',
              price: 1500,
              trackStock: true,
              stock: 2,
              active: true,
              commerceId: 'com_1',
            },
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

    const res = await POST(
      saleReq({ items: [{ productId: 'prod_other_commerce', quantity: 1 }] }),
      ctx,
    );
    expect(res.status).toBe(404);
  });
});
