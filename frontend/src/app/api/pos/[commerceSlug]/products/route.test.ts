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
      {
        id: 'prod_1',
        name: 'Coca-Cola',
        price: 1500,
        trackStock: true,
        stock: 48,
        lowStockThreshold: 10,
        active: true,
      },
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
    prismaMock.commerce.findUnique.mockResolvedValue({
      id: 'com_1',
      slug: 'depot-mbote',
      name: 'D',
      currency: 'CDF',
    } as never);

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
    prismaMock.commerce.findUnique.mockResolvedValue({
      id: 'com_1',
      slug: 'depot-mbote',
      name: 'D',
      currency: 'CDF',
    } as never);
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
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': 'tok',
          cookie: `${POS_CSRF_COOKIE}=tok`,
        },
        body: JSON.stringify({ name: 'Sprite 50cl', price: 1500, trackStock: false }),
      }),
      ctx,
    );
    expect(res.status).toBe(201);
    expect(prismaMock.product.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ commerceId: 'com_1', name: 'Sprite 50cl' }),
      }),
    );
  });

  it('rejects a negative price with 400', async () => {
    await authAs('PATRON');
    prismaMock.commerce.findUnique.mockResolvedValue({
      id: 'com_1',
      slug: 'depot-mbote',
      name: 'D',
      currency: 'CDF',
    } as never);

    const res = await POST(
      new NextRequest('http://localhost/api/pos/depot-mbote/products', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': 'tok',
          cookie: `${POS_CSRF_COOKIE}=tok`,
        },
        body: JSON.stringify({ name: 'X', price: -100, trackStock: false }),
      }),
      ctx,
    );
    expect(res.status).toBe(400);
  });
});
