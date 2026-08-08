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
    id: 'emp_1',
    name: 'P',
    role: 'PATRON',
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

const ctx = { params: Promise.resolve({ commerceSlug: 'depot-mbote', id: 'prod_1' }) };

describe('PATCH /api/pos/[commerceSlug]/products/[id]', () => {
  it('404s when the product does not belong to the resolved commerce', async () => {
    await authAsPatron();
    prismaMock.product.findUnique.mockResolvedValue({
      id: 'prod_1',
      commerceId: 'com_OTHER',
    } as never);

    const res = await PATCH(
      new NextRequest('http://localhost/api/pos/depot-mbote/products/prod_1', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': 'tok',
          cookie: `${POS_CSRF_COOKIE}=tok`,
        },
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
      id: 'prod_1',
      name: 'Fanta Orange',
      price: 1500,
      trackStock: true,
      stock: 5,
      lowStockThreshold: 10,
      active: false,
    } as never);

    const res = await PATCH(
      new NextRequest('http://localhost/api/pos/depot-mbote/products/prod_1', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': 'tok',
          cookie: `${POS_CSRF_COOKIE}=tok`,
        },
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
