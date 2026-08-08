'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { PosShell } from '@/components/pos/PosShell';
import { Icon } from '@/components/ui/Icon';
import { StatTile } from '@/components/pos/StatTile';
import { RankedProductRow } from '@/components/pos/RankedProductRow';
import { StockStatusRow } from '@/components/pos/StockStatusRow';
import { posHref } from '@/components/pos/nav-items';
import { cn, formatPrice } from '@/lib/utils';
import { POS_TOP_PRODUCTS, POS_STOCK_ITEMS } from '@/components/pos/pos-data';

const PERIODS = ['Jour', 'Semaine', 'Mois'];
const MAX_QTY = Math.max(...POS_TOP_PRODUCTS.map((p) => p.qty));

export default function DashboardPage() {
  const params = useParams<{ commerceSlug: string }>();
  const commerceSlug = params.commerceSlug;
  const [period, setPeriod] = useState(PERIODS[0]);

  return (
    <PosShell title="Dashboard">
      <div className="flex flex-col gap-4 pb-4 md:gap-8 md:px-10 md:py-6">
        {/* Revenue hero */}
        <div className="bg-primary px-5 pb-7 pt-6 md:rounded-xl md:p-8">
          <div className="mb-1 flex items-center justify-between md:mb-6 md:items-start">
            <div>
              <p className="text-sm text-primary-foreground opacity-80">Recette du jour</p>
              <div className="mt-3 hidden items-baseline gap-3 md:flex">
                <span className="font-headings text-6xl font-bold leading-none text-primary-foreground">
                  {formatPrice(205000)}
                </span>
                <span className="font-headings text-2xl font-medium text-primary-foreground opacity-70">
                  FC
                </span>
              </div>
            </div>
            <div className="flex gap-1 md:gap-2">
              {PERIODS.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setPeriod(tab)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium md:px-4 md:py-2 md:text-sm',
                    tab === period
                      ? 'bg-primary-foreground text-primary'
                      : 'text-primary-foreground opacity-60',
                  )}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3 flex items-baseline gap-2 md:hidden">
            <span className="font-headings text-5xl font-bold leading-none text-primary-foreground">
              {formatPrice(205000)}
            </span>
            <span className="font-headings text-xl font-medium text-primary-foreground opacity-70">
              FC
            </span>
          </div>

          <div className="mt-2 flex items-center gap-2">
            <Icon i="trending-up" size={14} className="text-primary-foreground" />
            <span className="text-xs text-primary-foreground opacity-80 md:text-sm">
              +18% vs hier — 63 ventes
            </span>
          </div>

          <div className="mt-5 grid grid-cols-3 gap-2 md:mt-6 md:gap-3">
            <StatTile value="63" label="Ventes" />
            <StatTile value={formatPrice(3254)} label="Panier moy." />
            <StatTile
              value="1"
              label="Stock bas"
              tone="accent"
              href={posHref(commerceSlug, 'produits')}
            />
          </div>
        </div>

        <div className="grid gap-4 px-4 md:grid-cols-2 md:gap-8 md:px-0">
          {/* Top products */}
          <div>
            <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Produits les plus vendus
            </p>
            <div className="bg-surface border-border overflow-hidden rounded-lg border">
              {POS_TOP_PRODUCTS.map((p, i) => (
                <RankedProductRow
                  key={p.name}
                  rank={i + 1}
                  name={p.name}
                  qty={p.qty}
                  revenue={p.revenue}
                  maxQty={MAX_QTY}
                  isLast={i === POS_TOP_PRODUCTS.length - 1}
                />
              ))}
            </div>
          </div>

          {/* Stock status */}
          <div>
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                État du stock
              </p>
              <Link
                href={posHref(commerceSlug, 'produits')}
                className="text-primary text-xs font-medium md:text-sm"
              >
                Gérer →
              </Link>
            </div>
            <div className="bg-surface border-border overflow-hidden rounded-lg border">
              {POS_STOCK_ITEMS.map((s, i) => (
                <StockStatusRow
                  key={s.name}
                  name={s.name}
                  qty={s.qty}
                  low={s.low}
                  isLast={i === POS_STOCK_ITEMS.length - 1}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Quick actions */}
        <div className="grid grid-cols-2 gap-3 px-4 md:flex md:gap-4 md:px-0">
          <Link
            href={posHref(commerceSlug, 'produits')}
            className="bg-surface border-border flex items-center gap-2 rounded-lg border px-3 py-3 md:flex-1 md:px-6 md:py-4"
          >
            <Icon i="package" size={18} />
            <span className="text-sm font-medium text-foreground md:text-base">Produits</span>
          </Link>
          <Link
            href={posHref(commerceSlug, 'rapports')}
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
