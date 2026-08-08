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
