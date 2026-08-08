'use client';

import Link from 'next/link';
import { usePathname, useParams } from 'next/navigation';
import { cn } from '@/lib/utils';
import { Icon } from '@/components/ui/Icon';
import { POS_NAV_ITEMS, posHref } from './nav-items';

export function DesktopSideNav() {
  const pathname = usePathname();
  const params = useParams<{ commerceSlug: string }>();
  const commerceSlug = params.commerceSlug;

  return (
    <div className="bg-surface border-border hidden w-20 flex-col items-center gap-6 border-r py-6 md:flex">
      {POS_NAV_ITEMS.map((item) => {
        const href = posHref(commerceSlug, item.segment);
        const active = pathname.startsWith(href);
        return (
          <Link
            key={item.segment}
            href={href}
            className={cn(
              'flex flex-col items-center gap-1',
              active ? 'text-primary' : 'text-muted-foreground',
            )}
          >
            <Icon i={item.icon} size={22} />
            <span className="max-w-[60px] text-center text-xs">{item.label}</span>
          </Link>
        );
      })}
    </div>
  );
}
