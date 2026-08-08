// No verifyPosCsrf here — same reasoning as the protected /api/auth/login
// route: there is no prior session yet to protect against CSRF.
//
// Sequential bcrypt-compare against every active, non-locked-out employee
// of the commerce: PIN-only login has no separate "username" field, so we
// can't look an employee up directly. Accepted v1 tradeoff — bcrypt cost
// 12 is ~150-300ms per compare, so this scales to small teams (a handful
// of employees per depot, matching the Banani "Dépôt Mbote" scenario) but
// would need a different design for a commerce with dozens of staff.
export const runtime = 'nodejs';

import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/server/prisma';
import { verifyPin } from '@/lib/server/auth/pin';
import { isLockedOut, nextFailureState, successState } from '@/lib/server/pos/pin-lockout';
import { enforcePosLoginRateLimit } from '@/lib/server/pos/rate-limit';
import {
  createPosAccessToken,
  createPosRefreshToken,
  setPosAuthCookies,
  setPosCsrfCookie,
  type PosRole,
} from '@/lib/server/pos/session';
import { makeRequestContext, withRequestContext } from '@/lib/server/observability/request-context';

const Body = z.object({ pin: z.string().regex(/^\d{4}$/, 'pin must be 4 digits') });

export async function POST(
  req: NextRequest,
  routeCtx: { params: Promise<{ commerceSlug: string }> },
): Promise<NextResponse> {
  const ctx = makeRequestContext(req.headers);
  return withRequestContext(ctx, async () => {
    const json = await req.json().catch(() => null);
    const parsed = Body.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'VALIDATION_FAILED' },
        { status: 400, headers: { 'x-request-id': ctx.requestId } },
      );
    }
    const { pin } = parsed.data;
    const { commerceSlug } = await routeCtx.params;

    const limited = await enforcePosLoginRateLimit(commerceSlug);
    if (limited) return limited;

    const commerce = await prisma.commerce.findUnique({
      where: { slug: commerceSlug },
      select: { id: true, name: true },
    });
    if (!commerce) {
      return NextResponse.json(
        { error: 'COMMERCE_NOT_FOUND' },
        { status: 404, headers: { 'x-request-id': ctx.requestId } },
      );
    }

    const employees = await prisma.posEmployee.findMany({
      where: { commerceId: commerce.id, active: true },
      select: {
        id: true,
        name: true,
        role: true,
        pinHash: true,
        pinAttempts: true,
        pinLockedUntil: true,
      },
    });

    for (const employee of employees) {
      if (
        isLockedOut({ pinAttempts: employee.pinAttempts, pinLockedUntil: employee.pinLockedUntil })
      ) {
        continue;
      }
      const matches = await verifyPin(pin, employee.pinHash);
      if (!matches) continue;

      await prisma.posEmployee.update({
        where: { id: employee.id },
        data: successState(),
      });

      const accessToken = await createPosAccessToken({
        sub: employee.id,
        commerceId: commerce.id,
        role: employee.role as PosRole,
      });
      const refreshToken = await createPosRefreshToken(employee.id, commerce.id);
      await setPosAuthCookies(accessToken, refreshToken);
      await setPosCsrfCookie();

      return NextResponse.json(
        {
          employee: { id: employee.id, name: employee.name, role: employee.role },
          commerceName: commerce.name,
        },
        { status: 200, headers: { 'x-request-id': ctx.requestId } },
      );
    }

    // No match — record a failure against every non-locked candidate so a
    // brute-force sweep can't dodge lockout by never guessing any single
    // employee's PIN correctly-adjacent enough to trigger it individually.
    await Promise.all(
      employees
        .filter(
          (e) => !isLockedOut({ pinAttempts: e.pinAttempts, pinLockedUntil: e.pinLockedUntil }),
        )
        .map((e) =>
          prisma.posEmployee.update({
            where: { id: e.id },
            data: nextFailureState({
              pinAttempts: e.pinAttempts,
              pinLockedUntil: e.pinLockedUntil,
            }),
          }),
        ),
    );

    return NextResponse.json(
      { error: 'INVALID_PIN', message: 'Code incorrect.' },
      { status: 401, headers: { 'x-request-id': ctx.requestId } },
    );
  });
}
