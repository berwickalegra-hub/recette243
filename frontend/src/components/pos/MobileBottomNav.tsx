'use client';

import Link from 'next/link';
import { usePathname, useParams } from 'next/navigation';
import { cn } from '@/lib/utils';
import { Icon } from '@/components/ui/Icon';
import { POS_NAV_ITEMS, posHref } from './nav-items';

export function MobileBottomNav() {
  const pathname = usePathname();
  const params = useParams<{ commerceSlug: string }>();
  const commerceSlug = params.commerceSlug;

  return (
    <div className="bg-surface border-border fixed bottom-0 left-0 right-0 flex border-t md:hidden">
      {POS_NAV_ITEMS.map((item) => {
        const href = posHref(commerceSlug, item.segment);
        const active = pathname.startsWith(href);
        return (
          <Link
            key={item.segment}
            href={href}
            className={cn(
              'flex min-h-[48px] flex-1 flex-col items-center gap-0.5 py-2',
              active ? 'text-primary' : 'text-muted-foreground',
            )}
          >
            <Icon i={item.icon} size={20} />
            <span className="text-xs">{item.label}</span>
            {active && <div className="bg-primary mt-0.5 h-1 w-1 rounded-full" />}
          </Link>
        );
      })}
    </div>
  );
}
