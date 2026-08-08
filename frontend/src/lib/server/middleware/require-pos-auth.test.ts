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
    const token = await createPosAccessToken({
      sub: 'emp_1',
      commerceId: 'com_1',
      role: 'VENDEUR',
    });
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
    const token = await createPosAccessToken({
      sub: 'emp_1',
      commerceId: 'com_1',
      role: 'VENDEUR',
    });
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
    const token = await createPosAccessToken({
      sub: 'emp_gone',
      commerceId: 'com_1',
      role: 'VENDEUR',
    });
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
    const token = await createPosAccessToken({
      sub: 'emp_1',
      commerceId: 'com_1',
      role: 'VENDEUR',
    });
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
