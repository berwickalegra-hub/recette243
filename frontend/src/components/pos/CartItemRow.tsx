import { Icon } from '@/components/ui/Icon';
import { formatPrice } from '@/lib/utils';

export function CartItemRow({
  name,
  price,
  qty,
  onIncrement,
  onDecrement,
  onRemove,
}: {
  name: string;
  price: number;
  qty: number;
  onIncrement: () => void;
  onDecrement: () => void;
  onRemove: () => void;
}) {
  const subtotal = price * qty;

  return (
    <div className="border-border flex items-center gap-2 border-b py-2 last:border-b-0">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-foreground">{name}</p>
        <p className="text-xs text-muted-foreground">{formatPrice(price)} FC / u</p>
      </div>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onDecrement}
          aria-label={`Retirer une unité de ${name}`}
          className="bg-muted flex h-8 w-8 min-w-[32px] items-center justify-center rounded-md text-base font-bold text-foreground"
        >
          −
        </button>
        <span className="w-6 text-center text-sm font-bold text-foreground">{qty}</span>
        <button
          type="button"
          onClick={onIncrement}
          aria-label={`Ajouter une unité de ${name}`}
          className="bg-muted flex h-8 w-8 min-w-[32px] items-center justify-center rounded-md text-base font-bold text-foreground"
        >
          +
        </button>
      </div>
      <div className="w-16 text-right">
        <span className="font-headings text-sm font-bold text-foreground">
          {formatPrice(subtotal)}
        </span>
        <span className="text-xs text-muted-foreground"> FC</span>
      </div>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Retirer ${name} du panier`}
        className="ml-1 flex h-8 w-8 min-w-[32px] items-center justify-center text-muted-foreground"
      >
        <Icon i="x" size={16} />
      </button>
    </div>
  );
}
