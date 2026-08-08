export const runtime = 'nodejs';

import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { requirePosAuth } from '@/lib/server/middleware/require-pos-auth';
import { resolveCommerce } from '@/lib/server/pos/resolve-commerce';
import { makeRequestContext, withRequestContext } from '@/lib/server/observability/request-context';

export async function GET(
  req: NextRequest,
  routeCtx: { params: Promise<{ commerceSlug: string }> },
): Promise<NextResponse> {
  const ctx = makeRequestContext(req.headers);
  return withRequestContext(ctx, async () => {
    const auth = await requirePosAuth();
    if (auth instanceof NextResponse) return auth;

    const { commerceSlug } = await routeCtx.params;
    const commerce = await resolveCommerce(commerceSlug, auth);
    if (commerce instanceof NextResponse) return commerce;

    return NextResponse.json(
      {
        employee: auth.employee,
        commerce: { slug: commerce.slug, name: commerce.name, currency: commerce.currency },
      },
      { headers: { 'x-request-id': ctx.requestId } },
    );
  });
}
