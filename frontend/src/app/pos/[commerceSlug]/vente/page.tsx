'use client';

import { useMemo, useState } from 'react';
import { PosShell } from '@/components/pos/PosShell';
import { SaleProductCard } from '@/components/pos/SaleProductCard';
import { CartItemRow } from '@/components/pos/CartItemRow';
import { Button } from '@/components/ui/Button';
import { formatPrice } from '@/lib/utils';

const PRODUCTS = [
  { name: 'Coca-Cola 50cl', price: 1500 },
  { name: 'Primus 65cl', price: 2000 },
  { name: 'Fanta Orange', price: 1500 },
  { name: 'Eau Minérale', price: 500 },
  { name: 'Skol 33cl', price: 1200 },
  { name: 'Maltina 33cl', price: 1800 },
  { name: 'Sprite 50cl', price: 1500 },
  { name: 'Ndeko 65cl', price: 1800 },
];

export default function VentePage() {
  const [cart, setCart] = useState<Record<string, number>>({
    'Coca-Cola 50cl': 3,
    'Primus 65cl': 1,
  });

  const cartEntries = useMemo(
    () =>
      PRODUCTS.filter((p) => (cart[p.name] ?? 0) > 0).map((p) => ({
        ...p,
        qty: cart[p.name] ?? 0,
      })),
    [cart],
  );
  const total = cartEntries.reduce((sum, item) => sum + item.price * item.qty, 0);
  const cartCount = cartEntries.length;

  function addToCart(name: string) {
    setCart((c) => ({ ...c, [name]: (c[name] ?? 0) + 1 }));
  }

  function increment(name: string) {
    setCart((c) => ({ ...c, [name]: (c[name] ?? 0) + 1 }));
  }

  function decrement(name: string) {
    setCart((c) => {
      const next = (c[name] ?? 0) - 1;
      if (next > 0) return { ...c, [name]: next };
      const rest = { ...c };
      delete rest[name];
      return rest;
    });
  }

  function remove(name: string) {
    setCart((c) => {
      const rest = { ...c };
      delete rest[name];
      return rest;
    });
  }

  return (
    <PosShell title="Vente">
      <div className="flex flex-col gap-4 px-3 pb-4 pt-3 md:px-10 md:pt-6">
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Produits
          </p>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {PRODUCTS.map((p) => (
              <SaleProductCard
                key={p.name}
                name={p.name}
                price={p.price}
                inCart={(cart[p.name] ?? 0) > 0}
                onClick={() => addToCart(p.name)}
              />
            ))}
          </div>
        </div>

        <div className="bg-surface border-border overflow-hidden rounded-lg border md:max-w-md">
          <div className="border-border flex items-center justify-between border-b px-3 pb-1 pt-3">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Panier
            </p>
            <span className="bg-primary text-primary-foreground rounded-full px-2 py-0.5 text-xs font-bold">
              {cartCount}
            </span>
          </div>

          {cartEntries.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">
              Aucun produit sélectionné.
            </p>
          ) : (
            <div className="px-3">
              {cartEntries.map((item) => (
                <CartItemRow
                  key={item.name}
                  name={item.name}
                  price={item.price}
                  qty={item.qty}
                  onIncrement={() => increment(item.name)}
                  onDecrement={() => decrement(item.name)}
                  onRemove={() => remove(item.name)}
                />
              ))}
            </div>
          )}

          <div className="flex items-center justify-between px-3 pb-2 pt-3">
            <span className="text-sm font-medium text-muted-foreground">Total à payer</span>
            <div className="flex items-baseline gap-1">
              <span className="font-headings text-3xl font-bold text-foreground">
                {formatPrice(total)}
              </span>
              <span className="text-sm font-medium text-muted-foreground">FC</span>
            </div>
          </div>

          <div className="px-3 pb-3">
            <Button size="lg" disabled={cartCount === 0}>
              Valider la vente — {formatPrice(total)} FC
            </Button>
          </div>
        </div>
      </div>
    </PosShell>
  );
}
