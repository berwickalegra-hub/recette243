import { cn, formatPrice } from '@/lib/utils';

interface ReportRow {
  name: string;
  qty: number;
  total: number;
}

export function ReportTable({
  rows,
  totalQty,
  totalAmount,
  totalRowTone = 'secondary',
}: {
  rows: ReportRow[];
  totalQty: number;
  totalAmount: number;
  totalRowTone?: 'secondary' | 'primary';
}) {
  return (
    <>
      <div className="bg-muted border-border grid grid-cols-3 border-b px-4 py-2.5">
        <span className="text-xs font-bold text-muted-foreground">Produit</span>
        <span className="text-center text-xs font-bold text-muted-foreground">Qté</span>
        <span className="text-right text-xs font-bold text-muted-foreground">Total</span>
      </div>

      {rows.map((row, i) => (
        <div
          key={row.name}
          className={cn(
            'grid grid-cols-3 items-center px-4 py-2.5',
            i < rows.length - 1 && 'border-border border-b',
          )}
        >
          <span className="text-sm text-foreground">{row.name}</span>
          <span className="text-center text-sm font-medium text-foreground">{row.qty}</span>
          <span className="font-headings text-right text-sm font-bold text-foreground">
            {formatPrice(row.total)} FC
          </span>
        </div>
      ))}

      <div
        className={cn(
          'grid grid-cols-3 items-center px-4 py-3',
          totalRowTone === 'primary' ? 'bg-primary' : 'bg-secondary',
        )}
      >
        <span
          className={cn(
            'text-sm font-bold',
            totalRowTone === 'primary' ? 'text-primary-foreground' : 'text-foreground',
          )}
        >
          Total
        </span>
        <span
          className={cn(
            'text-center text-sm font-bold',
            totalRowTone === 'primary' ? 'text-primary-foreground' : 'text-foreground',
          )}
        >
          {totalQty}
        </span>
        <span
          className={cn(
            'font-headings text-right text-base font-bold',
            totalRowTone === 'primary' ? 'text-primary-foreground' : 'text-primary',
          )}
        >
          {formatPrice(totalAmount)} FC
        </span>
      </div>
    </>
  );
}
