// apps/gallio-web/components/case/ProvenanceList.tsx — which policy and model
// produced this recommendation, and the decision record's id (mono, as a
// data reference). Small and quiet: it's there to be cited, not read.
import type { ProvenanceItem } from '@/lib/types/case';
import { cn } from '@/lib/utils';

export function ProvenanceList({ items }: { items: ProvenanceItem[] }) {
  return (
    <dl className="flex flex-col gap-1.5 px-1 pt-1 text-caption text-text-tertiary">
      {items.map((item) => (
        <div key={item.label} className="flex gap-3">
          <dt className="w-28 shrink-0">{item.label}</dt>
          <dd className={cn(item.mono ? 'font-mono text-accent-text' : 'text-text')}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
