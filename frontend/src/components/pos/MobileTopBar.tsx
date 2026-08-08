export function MobileTopBar({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="bg-surface border-border flex items-center justify-between border-b px-4 py-3 md:hidden">
      <div>
        <p className="font-headings text-base font-bold text-foreground">{title}</p>
        <p className="text-xs text-muted-foreground">{subtitle}</p>
      </div>
      <div className="bg-secondary flex h-9 w-9 items-center justify-center rounded-full">
        <span className="font-headings text-sm font-bold text-primary">DM</span>
      </div>
    </div>
  );
}
