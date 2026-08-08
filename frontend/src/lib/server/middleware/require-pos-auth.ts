// POS counterpart to the protected middleware/index.ts requireAuth — kept
// as a SEPARATE file (never edit middleware/index.ts) since PosEmployee is
// a different identity type from User. Same shape/contract as requireAuth
// so route handlers read identically: `if (auth instanceof NextResponse)
// return auth;`.
//
// Re-reads the employee row from the DB on every call (not just trusting
// the JWT) so deactivating an employee (active=false) or deleting the row
// revokes their session on the very next request — no tokenVersion bump
// needed, matching the "re-query blocks stale-JWT bypass" reasoning in
// requireAuth's own docstring.
import 'server-only';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { verifyPosAccessToken, POS_ACCESS_COOKIE, type PosRole } from '@/lib/server/pos/session';
import { prisma } from '@/lib/server/prisma';

export const POS_ROLE_RANK: Record<PosRole, number> = { VENDEUR: 1, PATRON: 2 };

export interface PosAuthContext {
  employee: { id: string; name: string; role: PosRole; commerceId: string };
}

export async function requirePosAuth(
  authHeader?: string | null,
): Promise<PosAuthContext | NextResponse> {
  const store = await cookies();
  let token = store.get(POS_ACCESS_COOKIE)?.value;
  if (!token && authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice('Bearer '.length);
  }
  if (!token) {
    return NextResponse.json({ error: 'Missing token' }, { status: 401 });
  }

  const payload = await verifyPosAccessToken(token);
  if (!payload) {
    return NextResponse.json({ error: 'Invalid or expired token' }, { status: 401 });
  }

  const employee = await prisma.posEmployee.findUnique({
    where: { id: payload.sub },
    select: { id: true, name: true, role: true, commerceId: true, active: true },
  });
  if (!employee || !employee.active) {
    return NextResponse.json({ error: 'Session revoked' }, { status: 401 });
  }

  return {
    employee: {
      id: employee.id,
      name: employee.name,
      role: employee.role as PosRole,
      commerceId: employee.commerceId,
    },
  };
}

export async function requirePosRole(
  minRole: PosRole,
  authHeader?: string | null,
): Promise<PosAuthContext | NextResponse> {
  const auth = await requirePosAuth(authHeader);
  if (auth instanceof NextResponse) return auth;

  if (POS_ROLE_RANK[auth.employee.role] < POS_ROLE_RANK[minRole]) {
    return NextResponse.json(
      { error: 'POS_ROLE_INSUFFICIENT', message: 'Insufficient POS role' },
      { status: 403 },
    );
  }
  return auth;
}
