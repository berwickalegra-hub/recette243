'use client';

import { useState } from 'react';
import { PosShell } from '@/components/pos/PosShell';
import { Icon } from '@/components/ui/Icon';
import { Button } from '@/components/ui/Button';
import { ReportTable } from '@/components/pos/ReportTable';
import { cn, formatPrice } from '@/lib/utils';
import { POS_REPORT_ROWS } from '@/components/pos/pos-data';

const PERIODS = ['Jour', 'Semaine', 'Mois'];
const REPORT_DATE = 'Lundi 14 juillet 2025';
const TOTAL_QTY = POS_REPORT_ROWS.reduce((s, r) => s + r.qty, 0);
const TOTAL_AMOUNT = POS_REPORT_ROWS.reduce((s, r) => s + r.total, 0);

export default function RapportsPage() {
  const [period, setPeriod] = useState(PERIODS[0]);
  const [generated, setGenerated] = useState(false);

  if (generated) {
    return (
      <PosShell title="Rapports">
        <div className="flex flex-col gap-6 px-4 pb-4 pt-6 md:mx-auto md:max-w-2xl md:px-0 md:py-8">
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="bg-primary flex h-16 w-16 items-center justify-center rounded-full">
              <Icon i="check" size={32} className="text-primary-foreground" />
            </div>
            <div>
              <p className="font-headings text-2xl font-bold text-foreground">Rapport généré !</p>
              <p className="mt-1 text-sm text-muted-foreground">{REPORT_DATE}</p>
            </div>
          </div>

          <div className="bg-surface border-border overflow-hidden rounded-lg border">
            <div className="bg-secondary border-border border-b px-4 py-4">
              <p className="font-headings text-base font-bold text-foreground">Dépôt Mbote</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Rapport du 14 juillet 2025</p>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="font-headings text-2xl font-bold text-primary">
                  {formatPrice(TOTAL_AMOUNT)}
                </span>
                <span className="text-primary text-sm font-medium">FC</span>
              </div>
            </div>

            <div className="border-border grid grid-cols-2 gap-3 border-b px-4 py-3">
              <div className="bg-background rounded-md px-3 py-2">
                <p className="text-xs text-muted-foreground">Ventes</p>
                <p className="font-headings text-lg font-bold text-foreground">63</p>
              </div>
              <div className="bg-background rounded-md px-3 py-2">
                <p className="text-xs text-muted-foreground">Panier moyen</p>
                <p className="font-headings text-lg font-bold text-foreground">
                  {formatPrice(3254)} FC
                </p>
              </div>
            </div>

            <ReportTable
              rows={POS_REPORT_ROWS}
              totalQty={TOTAL_QTY}
              totalAmount={TOTAL_AMOUNT}
              totalRowTone="primary"
            />
          </div>

          <div className="bg-secondary flex items-center gap-3 rounded-lg px-4 py-3">
            <div className="bg-primary flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg">
              <Icon i="file-text" size={20} className="text-primary-foreground" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-headings truncate text-sm font-bold text-foreground">
                Rapport_14072025.pdf
              </p>
              <p className="text-xs text-muted-foreground">Dans les Téléchargements</p>
            </div>
          </div>

          <Button variant="outline" onClick={() => window.print()}>
            <Icon i="printer" size={18} />
            Imprimer
          </Button>

          <Button variant="surface" onClick={() => setGenerated(false)}>
            <Icon i="arrow-left" size={18} />
            Retour aux rapports
          </Button>
        </div>
      </PosShell>
    );
  }

  return (
    <PosShell title="Rapports">
      <div className="flex flex-col gap-4 px-4 pb-4 pt-4 md:mx-auto md:max-w-2xl md:px-0 md:py-6">
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Période
          </p>
          <div className="bg-muted flex gap-1 rounded-lg p-1">
            {PERIODS.map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setPeriod(tab)}
                className={cn(
                  'flex-1 rounded-md py-2 text-sm font-medium',
                  tab === period ? 'bg-surface text-foreground' : 'text-muted-foreground',
                )}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Jour précédent"
            className="bg-surface border-border flex h-11 w-11 items-center justify-center rounded-lg border text-muted-foreground"
          >
            <Icon i="chevron-left" size={18} />
          </button>
          <div className="bg-surface border-border flex h-11 flex-1 items-center justify-center rounded-lg border">
            <span className="text-sm font-medium text-foreground">{REPORT_DATE}</span>
          </div>
          <button
            type="button"
            aria-label="Jour suivant"
            className="bg-surface border-border flex h-11 w-11 items-center justify-center rounded-lg border text-muted-foreground"
          >
            <Icon i="chevron-right" size={18} />
          </button>
        </div>

        <Button size="md" onClick={() => setGenerated(true)}>
          <Icon i="file-down" size={18} />
          Générer le rapport PDF
        </Button>

        <div className="bg-surface border-border overflow-hidden rounded-lg border">
          <div className="border-border border-b px-4 py-4">
            <div className="flex items-start justify-between">
              <div>
                <p className="font-headings text-base font-bold text-foreground">Dépôt Mbote</p>
                <p className="text-xs text-muted-foreground">Rapport du 14 juillet 2025</p>
              </div>
              <div className="text-right">
                <p className="font-headings text-xl font-bold text-primary">
                  {formatPrice(TOTAL_AMOUNT)} FC
                </p>
                <p className="text-xs text-muted-foreground">Total des ventes</p>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="bg-background rounded-md px-3 py-2">
                <p className="text-xs text-muted-foreground">Nombre de ventes</p>
                <p className="font-headings text-lg font-bold text-foreground">63</p>
              </div>
              <div className="bg-background rounded-md px-3 py-2">
                <p className="text-xs text-muted-foreground">Panier moyen</p>
                <p className="font-headings text-lg font-bold text-foreground">
                  {formatPrice(3254)} FC
                </p>
              </div>
            </div>
          </div>

          <ReportTable rows={POS_REPORT_ROWS} totalQty={TOTAL_QTY} totalAmount={TOTAL_AMOUNT} />
        </div>

        <Button variant="outline" onClick={() => window.print()}>
          <Icon i="printer" size={18} />
          Imprimer le rapport
        </Button>
      </div>
    </PosShell>
  );
}
