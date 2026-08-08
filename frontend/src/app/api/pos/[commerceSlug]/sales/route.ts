// POST is the financially-critical path — mirrors the withdrawals route's
// lock-first-in-tx pattern (CLAUDE.md invariant), generalized to N
// products via lockProductsTx. Price is ALWAYS read from the current
// Product row inside the tx, never trusted from the request body — a
// client-sent `price` field (if present) is ignored entirely.
export const runtime = 'nodejs';

import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { requirePosAuth } from '@/lib/server/middleware/require-pos-auth';
import { resolveCommerce } from '@/lib/server/pos/resolve-commerce';
import { verifyPosCsrf } from '@/lib/server/pos/session';
import { lockProductsTx } from '@/lib/server/pos/product-lock';
import { prisma } from '@/lib/server/prisma';
import { clampLimit, decodeCursor, buildPage } from '@/lib/server/pagination/paginate';
import { makeRequestContext, withRequestContext } from '@/lib/server/observability/request-context';

const CreateBody = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().int().positive(),
      }),
    )
    .min(1),
});

export async function POST(
  req: NextRequest,
  routeCtx: { params: Promise<{ commerceSlug: string }> },
): Promise<NextResponse> {
  const ctx = makeRequestContext(req.headers);
  return withRequestContext(ctx, async () => {
    const csrfFail = verifyPosCsrf(req);
    if (csrfFail) return csrfFail;

    const auth = await requirePosAuth();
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
    const { items } = parsed.data;

    try {
      const result = await prisma.$transaction(
        async (tx) => {
          await lockProductsTx(
            tx,
            items.map((i) => i.productId),
          );

          const products = await tx.product.findMany({
            where: {
              commerceId: commerce.id,
              id: { in: items.map((i) => i.productId) },
              active: true,
            },
          });
          const byId = new Map(products.map((p) => [p.id, p]));

          for (const item of items) {
            const product = byId.get(item.productId);
            if (!product) {
              return {
                ok: false as const,
                status: 404,
                code: 'PRODUCT_NOT_FOUND',
                productId: item.productId,
              };
            }
            if (product.trackStock && product.stock < item.quantity) {
              return {
                ok: false as const,
                status: 409,
                code: 'INSUFFICIENT_STOCK',
                productId: item.productId,
              };
            }
          }

          let totalAmount = 0;
          const saleItemsData = items.map((item) => {
            const product = byId.get(item.productId)!;
            const subtotal = product.price * item.quantity;
            totalAmount += subtotal;
            return {
              productId: product.id,
              productName: product.name,
              unitPrice: product.price,
              quantity: item.quantity,
              subtotal,
            };
          });

          for (const item of items) {
            const product = byId.get(item.productId)!;
            if (product.trackStock) {
              await tx.product.update({
                where: { id: product.id },
                data: { stock: { decrement: item.quantity } },
              });
            }
          }

          const sale = await tx.sale.create({
            data: {
              commerceId: commerce.id,
              employeeId: auth.employee.id,
              totalAmount,
              currency: commerce.currency,
              items: { create: saleItemsData },
            },
            select: { id: true, totalAmount: true },
          });

          return { ok: true as const, sale };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );

      if (!result.ok) {
        return NextResponse.json(
          { error: result.code, productId: result.productId },
          { status: result.status, headers: { 'x-request-id': ctx.requestId } },
        );
      }

      return NextResponse.json(
        { saleId: result.sale.id, totalAmount: result.sale.totalAmount },
        { status: 201, headers: { 'x-request-id': ctx.requestId } },
      );
    } catch (err) {
      if (
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (err as { code: unknown }).code === 'P2034'
      ) {
        return NextResponse.json(
          { error: 'TRANSIENT_CONFLICT', message: 'Please retry' },
          { status: 409, headers: { 'x-request-id': ctx.requestId } },
        );
      }
      throw err;
    }
  });
}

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

    const url = req.nextUrl;
    const limit = clampLimit(url.searchParams.get('limit'));
    const cursor = decodeCursor(url.searchParams.get('cursor'));

    const where: Prisma.SaleWhereInput = {
      commerceId: commerce.id,
      ...(cursor
        ? {
            OR: [
              { createdAt: { lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, id: { lt: cursor.id } },
            ],
          }
        : {}),
    };

    const rows = await prisma.sale.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      select: {
        id: true,
        totalAmount: true,
        currency: true,
        createdAt: true,
        employee: { select: { name: true } },
      },
    });

    return NextResponse.json(buildPage(rows, limit), {
      headers: { 'x-request-id': ctx.requestId },
    });
  });
}
