import { cn } from '@/lib/utils';
import { formatPrice } from '@/lib/utils';

export function RankedProductRow({
  rank,
  name,
  qty,
  revenue,
  maxQty,
  isLast,
}: {
  rank: number;
  name: string;
  qty: number;
  revenue: number;
  maxQty: number;
  isLast: boolean;
}) {
  return (
    <div
      className={cn(
        'flex items-center gap-3 px-3 py-2.5 md:gap-4 md:px-5 md:py-4',
        !isLast && 'border-border border-b',
      )}
    >
      <span className="font-headings w-4 text-xs font-bold text-muted-foreground md:w-5 md:text-sm">
        {rank}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">{name}</p>
        <div className="bg-muted mt-1 h-1.5 overflow-hidden rounded-full md:mt-2 md:h-2">
          <div
            className="bg-primary h-full rounded-full"
            style={{ width: `${Math.round((qty / maxQty) * 100)}%` }}
          />
        </div>
      </div>
      <div className="flex-shrink-0 text-right">
        <p className="font-headings text-sm font-bold text-foreground">{formatPrice(revenue)} FC</p>
        <p className="text-xs text-muted-foreground">{qty} u.</p>
      </div>
    </div>
  );
}
