// apps/gallio-web/components/FigureGroup.tsx — a small labelled-figure grid
// (the 2x2 beside the outcome: instalment, debt burden, customer receives,
// confidence). Two columns; any number of figures.
import { cn } from '@/lib/utils';

export type FigureTone = 'default' | 'success' | 'warning' | 'danger';

const TONE: Record<FigureTone, string> = {
  default: 'text-text',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
};

export function FigureGroup({
  items,
  className,
}: {
  items: { label: string; value: string; tone?: FigureTone }[];
  className?: string;
}) {
  return (
    <dl className={cn('grid shrink-0 grid-cols-2 gap-x-7 gap-y-3.5', className)}>
      {items.map((item) => (
        <div key={item.label} className="flex flex-col">
          <dt className="text-caption text-text-tertiary">{item.label}</dt>
          <dd className={cn('text-figure-sm font-semibold tabular-nums', TONE[item.tone ?? 'default'])}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
