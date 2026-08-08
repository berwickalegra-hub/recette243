'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { PosShell } from '@/components/pos/PosShell';
import { Icon } from '@/components/ui/Icon';
import { StatTile } from '@/components/pos/StatTile';
import { RankedProductRow } from '@/components/pos/RankedProductRow';
import { StockStatusRow } from '@/components/pos/StockStatusRow';
import { posApi } from '@/lib/posApi';
import { formatPrice } from '@/lib/utils';

interface ReportSummary {
  date: string;
  summary: { totalAmount: number; salesCount: number; avgBasket: number };
  topProducts: { productId: string; name: string; qty: number; revenue: number }[];
  stockStatus: { productId: string; name: string; stock: number; low: boolean }[];
}

export default function DashboardPage() {
  const { commerceSlug } = useParams<{ commerceSlug: string }>();
  const [report, setReport] = useState<ReportSummary | null>(null);

  useEffect(() => {
    posApi<ReportSummary>(commerceSlug, '/reports/summary').then(setReport);
  }, [commerceSlug]);

  if (!report) {
    return (
      <PosShell title="Dashboard">
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">Chargement…</p>
      </PosShell>
    );
  }

  const maxQty = Math.max(1, ...report.topProducts.map((p) => p.qty));
  const lowStockCount = report.stockStatus.filter((s) => s.low).length;

  return (
    <PosShell title="Dashboard">
      <div className="flex flex-col gap-4 pb-4 md:gap-8 md:px-10 md:py-6">
        <div className="bg-primary px-5 pb-7 pt-6 md:rounded-xl md:p-8">
          <p className="text-sm text-primary-foreground opacity-80">Recette du jour</p>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-headings text-5xl font-bold leading-none text-primary-foreground md:text-6xl">
              {formatPrice(report.summary.totalAmount)}
            </span>
            <span className="font-headings text-xl font-medium text-primary-foreground opacity-70">
              FC
            </span>
          </div>

          <div className="mt-5 grid grid-cols-3 gap-2 md:mt-6 md:gap-3">
            <StatTile value={String(report.summary.salesCount)} label="Ventes" />
            <StatTile value={formatPrice(report.summary.avgBasket)} label="Panier moy." />
            <StatTile
              value={String(lowStockCount)}
              label="Stock bas"
              tone="accent"
              href={`/pos/${commerceSlug}/produits`}
            />
          </div>
        </div>

        <div className="grid gap-4 px-4 md:grid-cols-2 md:gap-8 md:px-0">
          <div>
            <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Produits les plus vendus
            </p>
            <div className="bg-surface border-border overflow-hidden rounded-lg border">
              {report.topProducts.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-muted-foreground">
                  Aucune vente aujourd&rsquo;hui.
                </p>
              ) : (
                report.topProducts.map((p, i) => (
                  <RankedProductRow
                    key={p.productId}
                    rank={i + 1}
                    name={p.name}
                    qty={p.qty}
                    revenue={p.revenue}
                    maxQty={maxQty}
                    isLast={i === report.topProducts.length - 1}
                  />
                ))
              )}
            </div>
          </div>

          <div>
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                État du stock
              </p>
              <Link
                href={`/pos/${commerceSlug}/produits`}
                className="text-primary text-xs font-medium md:text-sm"
              >
                Gérer →
              </Link>
            </div>
            <div className="bg-surface border-border overflow-hidden rounded-lg border">
              {report.stockStatus.map((s, i) => (
                <StockStatusRow
                  key={s.productId}
                  name={s.name}
                  qty={s.stock}
                  low={s.low}
                  isLast={i === report.stockStatus.length - 1}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 px-4 md:flex md:gap-4 md:px-0">
          <Link
            href={`/pos/${commerceSlug}/produits`}
            className="bg-surface border-border flex items-center gap-2 rounded-lg border px-3 py-3 md:flex-1 md:px-6 md:py-4"
          >
            <Icon i="package" size={18} />
            <span className="text-sm font-medium text-foreground md:text-base">Produits</span>
          </Link>
          <Link
            href={`/pos/${commerceSlug}/rapports`}
            className="bg-surface border-border flex items-center gap-2 rounded-lg border px-3 py-3 md:flex-1 md:px-6 md:py-4"
          >
            <Icon i="file-text" size={18} />
            <span className="text-sm font-medium text-foreground md:text-base">Rapports</span>
          </Link>
        </div>
      </div>
    </PosShell>
  );
}
