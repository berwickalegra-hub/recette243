import { describe, it, expect } from 'vitest';
import { computeTopProducts, computeSummary } from './report-aggregate';

describe('computeTopProducts', () => {
  it('groups by productId, sums qty/revenue, sorts descending by qty, caps at limit', () => {
    const items = [
      { productId: 'p1', productName: 'Primus', quantity: 30, subtotal: 60000 },
      { productId: 'p1', productName: 'Primus', quantity: 17, subtotal: 34000 },
      { productId: 'p2', productName: 'Coca-Cola', quantity: 38, subtotal: 57000 },
      { productId: 'p3', productName: 'Fanta', quantity: 5, subtotal: 7500 },
    ];
    // p1 (Primus) totals 30+17=47 units, p2 (Coca-Cola) totals 38 — 47 > 38,
    // so Primus sorts first under "descending by qty". p3 (Fanta, 5) is
    // excluded by the limit of 2.
    const result = computeTopProducts(items, 2);
    expect(result).toEqual([
      { productId: 'p1', name: 'Primus', qty: 47, revenue: 94000 },
      { productId: 'p2', name: 'Coca-Cola', qty: 38, revenue: 57000 },
    ]);
  });

  it('returns an empty array for no sales', () => {
    expect(computeTopProducts([])).toEqual([]);
  });
});

describe('computeSummary', () => {
  it('sums totalAmount, counts sales, computes the rounded average basket', () => {
    const result = computeSummary([
      { totalAmount: 4500 },
      { totalAmount: 2000 },
      { totalAmount: 1000 },
    ]);
    expect(result).toEqual({ totalAmount: 7500, salesCount: 3, avgBasket: 2500 });
  });

  it('avgBasket is 0 (not NaN/Infinity) for zero sales', () => {
    expect(computeSummary([])).toEqual({ totalAmount: 0, salesCount: 0, avgBasket: 0 });
  });
});
