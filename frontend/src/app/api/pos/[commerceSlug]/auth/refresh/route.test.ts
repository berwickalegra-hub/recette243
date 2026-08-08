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
    const res = await POST(
      new NextRequest('http://localhost/api/pos/depot-mbote/auth/refresh', { method: 'POST' }),
    );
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

    const res = await POST(
      new NextRequest('http://localhost/api/pos/depot-mbote/auth/refresh', { method: 'POST' }),
    );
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

    const res = await POST(
      new NextRequest('http://localhost/api/pos/depot-mbote/auth/refresh', { method: 'POST' }),
    );
    expect(res.status).toBe(401);
  });
});
