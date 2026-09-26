// apps/gallio-web/components/DescriptionList.tsx — brief §5.2. A missing
// value always reads "Not provided" in tertiary text, never "N/A" — the
// brief calls this out explicitly (§1 flags "N/A" as one of the things to
// remove), so this component enforces it in one place rather than leaving
// every caller to remember the rule.
import { cn } from '@/lib/utils';

export interface DescriptionItem {
  label: string;
  value: string | number | null | undefined;
  /** Render the value as a mono data reference on a muted field (brief §3.2) — for technical identifiers, not amounts/dates/CNICs. */
  mono?: boolean;
}

export function DescriptionList({ items, className }: { items: DescriptionItem[]; className?: string }) {
  return (
    <dl className={cn('grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2', className)}>
      {items.map((item) => (
        <div key={item.label} className="flex flex-col gap-0.5">
          <dt className="text-caption text-text-secondary">{item.label}</dt>
          <dd
            className={cn(
              'text-body text-text',
              item.mono && 'rounded-md bg-surface-muted px-1.5 py-0.5 font-mono text-accent-text',
              (item.value === null || item.value === undefined || item.value === '') && 'text-text-tertiary',
            )}
          >
            {item.value === null || item.value === undefined || item.value === '' ? 'Not provided' : item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
