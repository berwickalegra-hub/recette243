export const runtime = 'nodejs';

import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requirePosAuth } from '@/lib/server/middleware/require-pos-auth';
import { resolveCommerce } from '@/lib/server/pos/resolve-commerce';
import { computeTopProducts, computeSummary } from '@/lib/server/pos/report-aggregate';
import { prisma } from '@/lib/server/prisma';
import { makeRequestContext, withRequestContext } from '@/lib/server/observability/request-context';

const DateQuery = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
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

    const rawDate = req.nextUrl.searchParams.get('date') ?? todayIso();
    const parsedDate = DateQuery.safeParse(rawDate);
    if (!parsedDate.success) {
      return NextResponse.json(
        { error: 'VALIDATION_FAILED', message: 'date must be YYYY-MM-DD' },
        { status: 400, headers: { 'x-request-id': ctx.requestId } },
      );
    }
    const date = parsedDate.data;
    const dayStart = new Date(`${date}T00:00:00.000Z`);
    const dayEnd = new Date(`${date}T23:59:59.999Z`);

    const sales = await prisma.sale.findMany({
      where: { commerceId: commerce.id, createdAt: { gte: dayStart, lte: dayEnd } },
      select: {
        id: true,
        totalAmount: true,
        items: { select: { productId: true, productName: true, quantity: true, subtotal: true } },
      },
    });

    const allItems = sales.flatMap((s) => s.items);
    const summary = computeSummary(sales);
    const topProducts = computeTopProducts(allItems, 5);

    const products = await prisma.product.findMany({
      where: { commerceId: commerce.id, active: true, trackStock: true },
      select: { id: true, name: true, stock: true, lowStockThreshold: true },
    });
    const stockStatus = products.map((p) => ({
      productId: p.id,
      name: p.name,
      stock: p.stock,
      low: p.stock <= p.lowStockThreshold,
    }));

    return NextResponse.json(
      { date, summary, topProducts, stockStatus },
      { headers: { 'x-request-id': ctx.requestId } },
    );
  });
}
