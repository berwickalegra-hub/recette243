import { cn } from '@/lib/utils';

export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={cn(
        'flex h-6 w-12 shrink-0 items-center rounded-full px-1 transition-colors',
        checked ? 'bg-primary justify-end' : 'bg-muted justify-start',
      )}
    >
      <div className="h-5 w-5 rounded-full bg-white" />
    </button>
  );
}
