'use client';

import { useState } from 'react';
import { PosShell } from '@/components/pos/PosShell';
import { ProductListItem } from '@/components/pos/ProductListItem';
import { ProductEditForm } from '@/components/pos/ProductEditForm';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { POS_PRODUCTS } from '@/components/pos/pos-data';

export default function ProduitsPage() {
  const [editingName, setEditingName] = useState<string | null>(null);
  const editingProduct = POS_PRODUCTS.find((p) => p.name === editingName) ?? null;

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
            {POS_PRODUCTS.length} produits
          </p>
          <div className="grid gap-2 md:grid-cols-2">
            {POS_PRODUCTS.map((p) => (
              <ProductListItem key={p.name} product={p} onEdit={() => setEditingName(p.name)} />
            ))}
          </div>
        </div>

        {editingProduct && (
          <ProductEditForm product={editingProduct} onClose={() => setEditingName(null)} />
        )}
      </div>
    </PosShell>
  );
}
