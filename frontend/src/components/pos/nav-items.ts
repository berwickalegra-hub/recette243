import type { IconName } from '@/components/ui/Icon';

export interface PosNavItem {
  segment: string;
  icon: IconName;
  label: string;
}

export const POS_NAV_ITEMS: PosNavItem[] = [
  { segment: 'vente', icon: 'shopping-cart', label: 'Vente' },
  { segment: 'produits', icon: 'package', label: 'Produits' },
  { segment: 'dashboard', icon: 'bar-chart-2', label: 'Dashboard' },
  { segment: 'rapports', icon: 'file-text', label: 'Rapports' },
];

export function posHref(commerceSlug: string, segment: string): string {
  return `/pos/${commerceSlug}/${segment}`;
}
