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
