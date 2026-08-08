// Pure aggregation over already-fetched rows (route layer does the Prisma
// query; this file only does arithmetic) — keeps the Dashboard/Rapports
// math unit-testable without a DB, same separation as withdrawals/guards.ts.
import 'server-only';

export interface SaleItemRow {
  productId: string;
  productName: string;
  quantity: number;
  subtotal: number;
}

export interface TopProduct {
  productId: string;
  name: string;
  qty: number;
  revenue: number;
}

export function computeTopProducts(items: SaleItemRow[], limit = 5): TopProduct[] {
  const byProduct = new Map<string, TopProduct>();
  for (const item of items) {
    const existing = byProduct.get(item.productId);
    if (existing) {
      existing.qty += item.quantity;
      existing.revenue += item.subtotal;
    } else {
      byProduct.set(item.productId, {
        productId: item.productId,
        name: item.productName,
        qty: item.quantity,
        revenue: item.subtotal,
      });
    }
  }
  return [...byProduct.values()].sort((a, b) => b.qty - a.qty).slice(0, limit);
}

export interface SalesSummary {
  totalAmount: number;
  salesCount: number;
  avgBasket: number;
}

export function computeSummary(sales: { totalAmount: number }[]): SalesSummary {
  const totalAmount = sales.reduce((sum, s) => sum + s.totalAmount, 0);
  const salesCount = sales.length;
  const avgBasket = salesCount === 0 ? 0 : Math.round(totalAmount / salesCount);
  return { totalAmount, salesCount, avgBasket };
}
