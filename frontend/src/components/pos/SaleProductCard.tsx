import { cn } from '@/lib/utils';
import { formatPrice } from '@/lib/utils';

export function SaleProductCard({
  name,
  price,
  inCart,
  onClick,
}: {
  name: string;
  price: number;
  inCart: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex min-h-[72px] flex-col gap-1 rounded-lg border p-3 text-left',
        inCart ? 'bg-secondary border-primary' : 'bg-surface border-border',
      )}
    >
      <span
        className={cn(
          'text-sm font-medium leading-tight',
          inCart ? 'text-primary' : 'text-foreground',
        )}
      >
        {name}
      </span>
      <span
        className={cn(
          'font-headings text-base font-bold',
          inCart ? 'text-primary' : 'text-foreground',
        )}
      >
        {formatPrice(price)} FC
      </span>
    </button>
  );
}
