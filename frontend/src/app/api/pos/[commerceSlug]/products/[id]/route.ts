export const runtime = 'nodejs';

import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { requirePosRole } from '@/lib/server/middleware/require-pos-auth';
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

const PatchBody = z
  .object({
    name: z.string().min(1).max(120),
    price: z.number().int().positive(),
    trackStock: z.boolean(),
    stock: z.number().int().min(0),
    active: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'at least one field required' });

export async function PATCH(
  req: NextRequest,
  routeCtx: { params: Promise<{ commerceSlug: string; id: string }> },
): Promise<NextResponse> {
  const ctx = makeRequestContext(req.headers);
  return withRequestContext(ctx, async () => {
    const csrfFail = verifyPosCsrf(req);
    if (csrfFail) return csrfFail;

    const auth = await requirePosRole('PATRON');
    if (auth instanceof NextResponse) return auth;

    const { commerceSlug, id } = await routeCtx.params;
    const commerce = await resolveCommerce(commerceSlug, auth);
    if (commerce instanceof NextResponse) return commerce;

    const json = await req.json().catch(() => null);
    const parsed = PatchBody.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'VALIDATION_FAILED', issues: parsed.error.issues },
        { status: 400, headers: { 'x-request-id': ctx.requestId } },
      );
    }

    const existing = await prisma.product.findUnique({
      where: { id },
      select: { id: true, commerceId: true },
    });
    if (!existing || existing.commerceId !== commerce.id) {
      return NextResponse.json(
        { error: 'PRODUCT_NOT_FOUND' },
        { status: 404, headers: { 'x-request-id': ctx.requestId } },
      );
    }

    // Cast: Zod's .partial() types every field as `T | undefined`
    // (exactOptionalPropertyTypes), while Prisma's ProductUpdateInput
    // requires absent-not-undefined. Zod never populates a key with an
    // explicit `undefined` value at runtime (omitted fields are simply
    // absent from `parsed.data`), so the two shapes are runtime-identical
    // — same pattern as notifications/prefs/route.ts's NotificationPrefs cast.
    const product = await prisma.product.update({
      where: { id },
      data: parsed.data as Prisma.ProductUpdateInput,
      select: PRODUCT_SELECT,
    });

    return NextResponse.json({ product }, { headers: { 'x-request-id': ctx.requestId } });
  });
}
