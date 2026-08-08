export function DesktopTopBar({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="bg-surface border-border hidden items-center justify-between border-b px-10 py-4 md:flex">
      <div>
        <p className="font-headings text-lg font-bold text-foreground">{title}</p>
        <p className="text-xs text-muted-foreground">{subtitle}</p>
      </div>
      <div className="bg-secondary flex h-10 w-10 items-center justify-center rounded-full">
        <span className="font-headings text-sm font-bold text-primary">DM</span>
      </div>
    </div>
  );
}
