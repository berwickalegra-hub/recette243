export const runtime = 'nodejs';

import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requirePosAuth, requirePosRole } from '@/lib/server/middleware/require-pos-auth';
import { resolveCommerce } from '@/lib/server/pos/resolve-commerce';
import { verifyPosCsrf } from '@/lib/server/pos/session';
import { prisma } from '@/lib/server/prisma';
import { makeRequestContext, withRequestContext } from '@/lib/server/observability/request-context';

const PRODUCT_SELECT = {
  id: true,
  name: true,
  price: true,
  trackStock: true,
  stock: true,
  lowStockThreshold: true,
  active: true,
} as const;

const CreateBody = z.object({
  name: z.string().min(1).max(120),
  price: z.number().int().positive(),
  trackStock: z.boolean(),
  stock: z.number().int().min(0).optional(),
});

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

    const items = await prisma.product.findMany({
      where: { commerceId: commerce.id },
      orderBy: { name: 'asc' },
      select: PRODUCT_SELECT,
    });

    return NextResponse.json({ items }, { headers: { 'x-request-id': ctx.requestId } });
  });
}

export async function POST(
  req: NextRequest,
  routeCtx: { params: Promise<{ commerceSlug: string }> },
): Promise<NextResponse> {
  const ctx = makeRequestContext(req.headers);
  return withRequestContext(ctx, async () => {
    const csrfFail = verifyPosCsrf(req);
    if (csrfFail) return csrfFail;

    const auth = await requirePosRole('PATRON');
    if (auth instanceof NextResponse) return auth;

    const { commerceSlug } = await routeCtx.params;
    const commerce = await resolveCommerce(commerceSlug, auth);
    if (commerce instanceof NextResponse) return commerce;

    const json = await req.json().catch(() => null);
    const parsed = CreateBody.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'VALIDATION_FAILED', issues: parsed.error.issues },
        { status: 400, headers: { 'x-request-id': ctx.requestId } },
      );
    }
    const { name, price, trackStock, stock } = parsed.data;

    const product = await prisma.product.create({
      data: {
        commerceId: commerce.id,
        name,
        price,
        trackStock,
        stock: trackStock ? (stock ?? 0) : 0,
      },
      select: PRODUCT_SELECT,
    });

    return NextResponse.json(
      { product },
      { status: 201, headers: { 'x-request-id': ctx.requestId } },
    );
  });
}
