'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { PosShell } from '@/components/pos/PosShell';
import { Icon } from '@/components/ui/Icon';
import { Button } from '@/components/ui/Button';
import { ReportTable } from '@/components/pos/ReportTable';
import { posApi } from '@/lib/posApi';
import { formatPrice } from '@/lib/utils';

interface ReportSummary {
  date: string;
  summary: { totalAmount: number; salesCount: number; avgBasket: number };
  topProducts: { productId: string; name: string; qty: number; revenue: number }[];
}

export default function RapportsPage() {
  const { commerceSlug } = useParams<{ commerceSlug: string }>();
  const [report, setReport] = useState<ReportSummary | null>(null);
  const [generated, setGenerated] = useState(false);

  useEffect(() => {
    posApi<ReportSummary>(commerceSlug, '/reports/summary').then(setReport);
  }, [commerceSlug]);

  if (!report) {
    return (
      <PosShell title="Rapports">
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">Chargement…</p>
      </PosShell>
    );
  }

  const rows = report.topProducts.map((p) => ({ name: p.name, qty: p.qty, total: p.revenue }));
  const reportDateLabel = new Date(`${report.date}T00:00:00`).toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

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
              <p className="mt-1 text-sm text-muted-foreground">{reportDateLabel}</p>
            </div>
          </div>

          <div className="bg-surface border-border overflow-hidden rounded-lg border">
            <div className="bg-secondary border-border border-b px-4 py-4">
              <p className="font-headings text-base font-bold text-foreground">Dépôt Mbote</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Rapport du {reportDateLabel}</p>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="font-headings text-2xl font-bold text-primary">
                  {formatPrice(report.summary.totalAmount)}
                </span>
                <span className="text-primary text-sm font-medium">FC</span>
              </div>
            </div>

            <div className="border-border grid grid-cols-2 gap-3 border-b px-4 py-3">
              <div className="bg-background rounded-md px-3 py-2">
                <p className="text-xs text-muted-foreground">Ventes</p>
                <p className="font-headings text-lg font-bold text-foreground">
                  {report.summary.salesCount}
                </p>
              </div>
              <div className="bg-background rounded-md px-3 py-2">
                <p className="text-xs text-muted-foreground">Panier moyen</p>
                <p className="font-headings text-lg font-bold text-foreground">
                  {formatPrice(report.summary.avgBasket)} FC
                </p>
              </div>
            </div>

            <ReportTable
              rows={rows}
              totalQty={report.summary.salesCount}
              totalAmount={report.summary.totalAmount}
              totalRowTone="primary"
            />
          </div>

          <div className="bg-secondary flex items-center gap-3 rounded-lg px-4 py-3">
            <div className="bg-primary flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg">
              <Icon i="file-text" size={20} className="text-primary-foreground" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-headings truncate text-sm font-bold text-foreground">
                Rapport_{report.date}.pdf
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
        <div className="flex items-center gap-2">
          <div className="bg-surface border-border flex h-11 flex-1 items-center justify-center rounded-lg border">
            <span className="text-sm font-medium text-foreground">{reportDateLabel}</span>
          </div>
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
                <p className="text-xs text-muted-foreground">Rapport du {reportDateLabel}</p>
              </div>
              <div className="text-right">
                <p className="font-headings text-xl font-bold text-primary">
                  {formatPrice(report.summary.totalAmount)} FC
                </p>
                <p className="text-xs text-muted-foreground">Total des ventes</p>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="bg-background rounded-md px-3 py-2">
                <p className="text-xs text-muted-foreground">Nombre de ventes</p>
                <p className="font-headings text-lg font-bold text-foreground">
                  {report.summary.salesCount}
                </p>
              </div>
              <div className="bg-background rounded-md px-3 py-2">
                <p className="text-xs text-muted-foreground">Panier moyen</p>
                <p className="font-headings text-lg font-bold text-foreground">
                  {formatPrice(report.summary.avgBasket)} FC
                </p>
              </div>
            </div>
          </div>

          <ReportTable
            rows={rows}
            totalQty={report.summary.salesCount}
            totalAmount={report.summary.totalAmount}
          />
        </div>

        <Button variant="outline" onClick={() => window.print()}>
          <Icon i="printer" size={18} />
          Imprimer le rapport
        </Button>
      </div>
    </PosShell>
  );
}
