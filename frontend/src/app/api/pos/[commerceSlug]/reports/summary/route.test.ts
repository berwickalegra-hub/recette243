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

const ctx = { params: Promise.resolve({ commerceSlug: 'depot-mbote' }) };

describe('GET /api/pos/[commerceSlug]/reports/summary', () => {
  it('aggregates sales for the requested date into summary + topProducts + stockStatus', async () => {
    await authAsVendeur();
    prismaMock.sale.findMany.mockResolvedValue([
      {
        id: 'sale_1',
        totalAmount: 4500,
        items: [{ productId: 'p1', productName: 'Coca-Cola 50cl', quantity: 3, subtotal: 4500 }],
      },
    ] as never);
    prismaMock.product.findMany.mockResolvedValue([
      {
        id: 'p1',
        name: 'Coca-Cola 50cl',
        trackStock: true,
        stock: 48,
        lowStockThreshold: 10,
        active: true,
      },
      {
        id: 'p2',
        name: 'Fanta Orange',
        trackStock: true,
        stock: 5,
        lowStockThreshold: 10,
        active: true,
      },
    ] as never);

    const res = await GET(
      new NextRequest('http://localhost/api/pos/depot-mbote/reports/summary?date=2026-01-15'),
      ctx,
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.date).toBe('2026-01-15');
    expect(body.summary).toEqual({ totalAmount: 4500, salesCount: 1, avgBasket: 4500 });
    expect(body.topProducts[0]).toEqual({
      productId: 'p1',
      name: 'Coca-Cola 50cl',
      qty: 3,
      revenue: 4500,
    });
    expect(body.stockStatus).toContainEqual({
      productId: 'p2',
      name: 'Fanta Orange',
      stock: 5,
      low: true,
    });
    expect(body.stockStatus).toContainEqual({
      productId: 'p1',
      name: 'Coca-Cola 50cl',
      stock: 48,
      low: false,
    });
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
