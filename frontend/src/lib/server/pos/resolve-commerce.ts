// Every /api/pos/[commerceSlug]/* route calls this immediately after
// requirePosAuth/requirePosRole. It re-derives the Commerce from the URL
// slug and cross-checks it against the AUTHENTICATED employee's
// commerceId — never trust the slug alone. A mismatch returns 404 (not
// 403) so a logged-in employee at commerce A can't even learn that slug
// "commerce-b" exists, mirroring requireOrgRole's non-member 404 pattern
// documented in CLAUDE.md.
import 'server-only';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import type { PosAuthContext } from '@/lib/server/middleware/require-pos-auth';

export interface ResolvedCommerce {
  id: string;
  slug: string;
  name: string;
  currency: string;
}

export async function resolveCommerce(
  slug: string,
  auth: PosAuthContext,
): Promise<ResolvedCommerce | NextResponse> {
  const commerce = await prisma.commerce.findUnique({
    where: { slug },
    select: { id: true, slug: true, name: true, currency: true },
  });
  if (!commerce || commerce.id !== auth.employee.commerceId) {
    return NextResponse.json({ error: 'COMMERCE_NOT_FOUND' }, { status: 404 });
  }
  return commerce;
}
