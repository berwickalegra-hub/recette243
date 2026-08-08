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
