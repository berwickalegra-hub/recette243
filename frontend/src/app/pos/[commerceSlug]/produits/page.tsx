'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import { PosShell } from '@/components/pos/PosShell';
import { ProductListItem } from '@/components/pos/ProductListItem';
import { ProductEditForm } from '@/components/pos/ProductEditForm';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { posApi } from '@/lib/posApi';
import type { PosProduct } from '@/components/pos/product-types';

interface ApiProduct {
  id: string;
  name: string;
  price: number;
  trackStock: boolean;
  stock: number;
  lowStockThreshold: number;
  active: boolean;
}

type LoadedProduct = PosProduct & { id: string };

function toPosProduct(p: ApiProduct): LoadedProduct {
  return {
    id: p.id,
    name: p.name,
    price: p.price,
    stock: p.trackStock ? p.stock : null,
    active: p.active,
    lowStock: p.trackStock && p.stock <= p.lowStockThreshold,
  };
}

export default function ProduitsPage() {
  const { commerceSlug } = useParams<{ commerceSlug: string }>();
  const [products, setProducts] = useState<LoadedProduct[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await posApi<{ items: ApiProduct[] }>(commerceSlug, '/products');
      setProducts(data.items.map(toPosProduct));
    } catch {
      setError('Impossible de charger les produits.');
    }
  }, [commerceSlug]);

  useEffect(() => {
    load();
  }, [load]);

  const editingProduct = products?.find((p) => p.id === editingId) ?? null;

  if (error) {
    return (
      <PosShell title="Produits">
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">{error}</p>
      </PosShell>
    );
  }

  if (!products) {
    return (
      <PosShell title="Produits">
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">Chargement…</p>
      </PosShell>
    );
  }

  return (
    <PosShell title="Produits">
      <div className="pb-4 pt-4 md:px-6 md:pt-6">
        <div className="px-4 pb-3 md:px-4">
          <Button>
            <Icon i="plus" size={18} />
            Ajouter un produit
          </Button>
        </div>

        <div className="flex flex-col gap-2 px-4 md:px-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {products.length} produits
          </p>
          <div className="grid gap-2 md:grid-cols-2">
            {products.map((p) => (
              <ProductListItem key={p.id} product={p} onEdit={() => setEditingId(p.id)} />
            ))}
          </div>
        </div>

        {editingProduct && (
          <ProductEditForm
            product={editingProduct}
            onClose={() => setEditingId(null)}
            onSaved={async () => {
              setEditingId(null);
              await load();
            }}
            commerceSlug={commerceSlug}
          />
        )}
      </div>
    </PosShell>
  );
}
