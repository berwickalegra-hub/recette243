'use client';

import { useEffect, useMemo, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import { PosShell } from '@/components/pos/PosShell';
import { SaleProductCard } from '@/components/pos/SaleProductCard';
import { CartItemRow } from '@/components/pos/CartItemRow';
import { Button } from '@/components/ui/Button';
import { posApi } from '@/lib/posApi';
import { formatPrice } from '@/lib/utils';

interface ApiProduct {
  id: string;
  name: string;
  price: number;
  active: boolean;
}

export default function VentePage() {
  const { commerceSlug } = useParams<{ commerceSlug: string }>();
  const [products, setProducts] = useState<ApiProduct[] | null>(null);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const data = await posApi<{ items: ApiProduct[] }>(commerceSlug, '/products');
    setProducts(data.items.filter((p) => p.active));
  }, [commerceSlug]);

  useEffect(() => {
    load();
  }, [load]);

  const cartEntries = useMemo(
    () =>
      (products ?? [])
        .filter((p) => (cart[p.id] ?? 0) > 0)
        .map((p) => ({ ...p, qty: cart[p.id] ?? 0 })),
    [products, cart],
  );
  const total = cartEntries.reduce((sum, item) => sum + item.price * item.qty, 0);

  function addToCart(id: string) {
    setCart((c) => ({ ...c, [id]: (c[id] ?? 0) + 1 }));
  }
  function increment(id: string) {
    setCart((c) => ({ ...c, [id]: (c[id] ?? 0) + 1 }));
  }
  function decrement(id: string) {
    setCart((c) => {
      const next = (c[id] ?? 0) - 1;
      if (next > 0) return { ...c, [id]: next };
      const rest = { ...c };
      delete rest[id];
      return rest;
    });
  }
  function remove(id: string) {
    setCart((c) => {
      const rest = { ...c };
      delete rest[id];
      return rest;
    });
  }

  async function handleValider() {
    if (cartEntries.length === 0 || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await posApi(commerceSlug, '/sales', {
        method: 'POST',
        body: { items: cartEntries.map((item) => ({ productId: item.id, quantity: item.qty })) },
      });
      setCart({});
      await load(); // refresh stock-derived active/prices
    } catch {
      setError('Vente impossible — vérifiez le stock et réessayez.');
    } finally {
      setSubmitting(false);
    }
  }

  if (!products) {
    return (
      <PosShell title="Vente">
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">Chargement…</p>
      </PosShell>
    );
  }

  return (
    <PosShell title="Vente">
      <div className="flex flex-col gap-4 px-3 pb-4 pt-3 md:px-10 md:pt-6">
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Produits
          </p>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {products.map((p) => (
              <SaleProductCard
                key={p.id}
                name={p.name}
                price={p.price}
                inCart={(cart[p.id] ?? 0) > 0}
                onClick={() => addToCart(p.id)}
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
              {cartEntries.length}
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
                  key={item.id}
                  name={item.name}
                  price={item.price}
                  qty={item.qty}
                  onIncrement={() => increment(item.id)}
                  onDecrement={() => decrement(item.id)}
                  onRemove={() => remove(item.id)}
                />
              ))}
            </div>
          )}

          {error && <p className="px-3 pb-2 text-xs text-accent">{error}</p>}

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
            <Button
              size="lg"
              disabled={cartEntries.length === 0 || submitting}
              onClick={handleValider}
            >
              {submitting ? 'Enregistrement…' : `Valider la vente — ${formatPrice(total)} FC`}
            </Button>
          </div>
        </div>
      </div>
    </PosShell>
  );
}
