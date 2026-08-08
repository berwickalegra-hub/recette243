import Link from 'next/link';
import { cn } from '@/lib/utils';

export function StatTile({
  value,
  label,
  tone = 'onPrimary',
  href,
}: {
  value: string;
  label: string;
  tone?: 'onPrimary' | 'accent';
  href?: string;
}) {
  const toneClasses =
    tone === 'accent'
      ? 'bg-accent/10 text-accent'
      : 'bg-primary-foreground/10 text-primary-foreground';

  const content = (
    <>
      <p className="font-headings text-base font-bold md:text-2xl">{value}</p>
      <p className="mt-0.5 text-xs opacity-70 md:mt-1 md:text-sm">{label}</p>
    </>
  );

  const className = cn(
    'flex flex-col justify-center rounded-lg px-2 py-2 md:px-4 md:py-3',
    toneClasses,
  );

  if (href) {
    return (
      <Link href={href} className={className}>
        {content}
      </Link>
    );
  }
  return <div className={className}>{content}</div>;
}
