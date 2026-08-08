import {
  Plus,
  Pencil,
  X,
  TrendingUp,
  Package,
  FileText,
  ChevronLeft,
  ChevronRight,
  FileDown,
  Printer,
  Check,
  Share2,
  ArrowLeft,
  ShoppingCart,
  BarChart2,
  type LucideIcon,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  plus: Plus,
  pencil: Pencil,
  x: X,
  'trending-up': TrendingUp,
  package: Package,
  'file-text': FileText,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  'file-down': FileDown,
  printer: Printer,
  check: Check,
  'share-2': Share2,
  'arrow-left': ArrowLeft,
  'shopping-cart': ShoppingCart,
  'bar-chart-2': BarChart2,
};

export type IconName = keyof typeof ICONS;

export function Icon({
  i,
  size = 18,
  className,
}: {
  i: IconName;
  size?: number;
  className?: string;
}) {
  const LucideComponent = ICONS[i];
  if (!LucideComponent) return null;
  return <LucideComponent size={size} className={className} aria-hidden="true" />;
}
