export const runtime = 'nodejs';

import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { clearPosAuthCookies, clearPosCsrfCookie, verifyPosCsrf } from '@/lib/server/pos/session';
import { makeRequestContext, withRequestContext } from '@/lib/server/observability/request-context';

export async function POST(req: NextRequest): Promise<NextResponse> {
  const ctx = makeRequestContext(req.headers);
  return withRequestContext(ctx, async () => {
    const csrfFail = verifyPosCsrf(req);
    if (csrfFail) return csrfFail;

    await clearPosAuthCookies();
    await clearPosCsrfCookie();
    return NextResponse.json({ ok: true }, { headers: { 'x-request-id': ctx.requestId } });
  });
}
