'use client';

import { useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { Toggle } from '@/components/ui/Toggle';
import { Button } from '@/components/ui/Button';
import { posApi } from '@/lib/posApi';
import { formatPrice } from '@/lib/utils';
import type { PosProduct } from './product-types';

export function ProductEditForm({
  product,
  onClose,
  onSaved,
  commerceSlug,
}: {
  product: PosProduct & { id: string };
  onClose: () => void;
  onSaved: () => void;
  commerceSlug: string;
}) {
  const [trackStock, setTrackStock] = useState(product.stock !== null);
  const [active, setActive] = useState(product.active);
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    try {
      await posApi(commerceSlug, `/products/${product.id}`, {
        method: 'PATCH',
        body: { trackStock, active },
      });
      onSaved();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="bg-surface border-border mx-4 mt-5 overflow-hidden rounded-lg border md:mx-10">
      <div className="border-border flex items-center justify-between border-b px-4 py-3">
        <p className="font-headings text-base font-bold text-foreground">
          Modifier — {product.name}
        </p>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer le formulaire"
          className="flex h-11 w-11 items-center justify-center text-muted-foreground"
        >
          <Icon i="x" size={18} />
        </button>
      </div>

      <div className="flex flex-col gap-4 px-4 py-4">
        <div>
          <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Nom du produit
          </label>
          <div className="bg-input border-border flex h-11 items-center rounded-md border px-3 text-sm text-foreground">
            {product.name}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Prix (FC)
          </label>
          <div className="bg-input border-border flex h-11 items-center gap-2 rounded-md border px-3">
            <span className="font-headings text-lg font-bold text-foreground">
              {formatPrice(product.price)}
            </span>
            <span className="text-sm text-muted-foreground">FC</span>
          </div>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-foreground">Suivre le stock</p>
            <p className="text-xs text-muted-foreground">Alerter si stock bas</p>
          </div>
          <Toggle
            checked={trackStock}
            onChange={() => setTrackStock((v) => !v)}
            label="Suivre le stock"
          />
        </div>

        {trackStock && (
          <div className="border-primary border-l-2 pl-3">
            <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Quantité en stock
            </label>
            <div className="border-primary bg-secondary flex h-11 items-center rounded-md border px-3">
              <span className="font-headings text-lg font-bold text-primary">
                {product.stock ?? 0}
              </span>
              <span className="ml-2 text-sm text-secondary-foreground">unités</span>
              {product.lowStock && (
                <span className="bg-accent text-accent-foreground ml-auto rounded px-2 py-0.5 text-xs font-medium">
                  Stock bas
                </span>
              )}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-foreground">Produit actif</p>
            <p className="text-xs text-muted-foreground">Visible dans l&rsquo;interface de vente</p>
          </div>
          <Toggle checked={active} onChange={() => setActive((v) => !v)} label="Produit actif" />
        </div>

        <div className="mt-1">
          <Button onClick={handleSave} disabled={saving}>
            {saving ? 'Enregistrement…' : 'Enregistrer les modifications'}
          </Button>
        </div>
      </div>
    </div>
  );
}
