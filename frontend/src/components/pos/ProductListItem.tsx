import { cn } from '@/lib/utils';
import { Icon } from '@/components/ui/Icon';
import { formatPrice } from '@/lib/utils';
import type { PosProduct } from './product-types';

export function ProductListItem({ product, onEdit }: { product: PosProduct; onEdit: () => void }) {
  const { name, price, stock, active, lowStock } = product;

  return (
    <div
      className={cn(
        'bg-surface flex items-center gap-3 rounded-lg border px-3 py-3',
        active ? 'border-border' : 'border-border opacity-50',
      )}
    >
      <div
        className={cn('h-2 w-2 flex-shrink-0 rounded-full', active ? 'bg-primary' : 'bg-muted')}
      />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">{name}</p>
        <div className="mt-0.5 flex items-center gap-2">
          <span className="font-headings text-sm font-bold text-foreground">
            {formatPrice(price)} FC
          </span>
          {stock !== null ? (
            <span
              className={cn(
                'rounded px-1.5 py-0.5 text-xs font-medium',
                lowStock ? 'bg-amber-100 text-accent' : 'bg-secondary text-secondary-foreground',
              )}
            >
              {lowStock ? '⚠ ' : ''}
              {stock} en stock
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">Stock non suivi</span>
          )}
        </div>
      </div>
      <button
        type="button"
        onClick={onEdit}
        aria-label={`Modifier ${name}`}
        className="flex h-11 w-11 items-center justify-center text-muted-foreground"
      >
        <Icon i="pencil" size={16} />
      </button>
    </div>
  );
}
