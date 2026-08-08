import { cn } from '@/lib/utils';

export function StockStatusRow({
  name,
  qty,
  low,
  isLast,
}: {
  name: string;
  qty: number;
  low: boolean;
  isLast: boolean;
}) {
  return (
    <div
      className={cn(
        'flex items-center gap-3 px-3 py-2.5 md:px-5 md:py-4',
        !isLast && 'border-border border-b',
        low && 'bg-amber-50',
      )}
    >
      <div
        className={cn(
          'h-2 w-2 flex-shrink-0 rounded-full md:h-2.5 md:w-2.5',
          low ? 'bg-accent' : 'bg-secondary-foreground',
        )}
      />
      <p className="flex-1 text-sm font-medium text-foreground">{name}</p>
      {low && (
        <span className="bg-accent/10 text-accent rounded px-2 py-1 text-xs font-medium">
          Stock bas
        </span>
      )}
      <span
        className={cn('font-headings text-sm font-bold', low ? 'text-accent' : 'text-foreground')}
      >
        {qty}
      </span>
    </div>
  );
}
