import type { ReactNode } from 'react';
import { MobileTopBar } from './MobileTopBar';
import { MobileBottomNav } from './MobileBottomNav';
import { DesktopTopBar } from './DesktopTopBar';
import { DesktopSideNav } from './DesktopSideNav';

export function PosShell({
  title,
  subtitle = 'Dépôt Mbote',
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <div className="bg-background flex min-h-screen flex-col md:flex-row">
      <DesktopSideNav />
      <div className="flex flex-1 flex-col">
        <MobileTopBar title={title} subtitle={subtitle} />
        <DesktopTopBar title={title} subtitle={subtitle} />
        <div className="flex-1 pb-16 md:pb-0">{children}</div>
        <MobileBottomNav />
      </div>
    </div>
  );
}
