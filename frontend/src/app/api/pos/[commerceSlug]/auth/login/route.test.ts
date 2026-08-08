import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockNextCookies, __cookieStore } from '@/test-utils/mock-cookies';
import '@/test-utils/prisma-mock';

mockNextCookies();
vi.stubEnv('JWT_SECRET', 'a'.repeat(48));
vi.mock('@/lib/server/pos/rate-limit', () => ({
  enforcePosLoginRateLimit: vi.fn(async () => null),
}));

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
      {
        id: 'emp_1',
        name: 'Vendeur',
        role: 'VENDEUR',
        pinHash,
        pinAttempts: 0,
        pinLockedUntil: null,
      },
    ] as never);
    prismaMock.posEmployee.update.mockResolvedValue({} as never);

    const res = await POST(req({ pin: '1234' }), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.employee).toEqual({ id: 'emp_1', name: 'Vendeur', role: 'VENDEUR' });
  });

  it('returns INVALID_PIN when no employee hash matches', async () => {
    const pinHash = await hashPin('1234');
    prismaMock.commerce.findUnique.mockResolvedValue({
      id: 'com_1',
      slug: 'depot-mbote',
      name: 'Dépôt Mbote',
    } as never);
    prismaMock.posEmployee.findMany.mockResolvedValue([
      {
        id: 'emp_1',
        name: 'Vendeur',
        role: 'VENDEUR',
        pinHash,
        pinAttempts: 0,
        pinLockedUntil: null,
      },
    ] as never);
    prismaMock.posEmployee.update.mockResolvedValue({} as never);

    const res = await POST(req({ pin: '9999' }), ctx);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe('INVALID_PIN');
  });

  it('skips employees currently locked out and still returns INVALID_PIN rather than crashing', async () => {
    const pinHash = await hashPin('1234');
    prismaMock.commerce.findUnique.mockResolvedValue({
      id: 'com_1',
      slug: 'depot-mbote',
      name: 'Dépôt Mbote',
    } as never);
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
