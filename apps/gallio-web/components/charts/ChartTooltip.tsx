// apps/gallio-web/components/charts/ChartTooltip.tsx — brief §6.1: "white
// card, 1px border, shadow, title = period, one row per series with colour
// swatch, label and value, right-aligned tabular values." Shared across
// every chart so tooltip styling never drifts between them.
import type { TooltipProps } from 'recharts';

export function ChartTooltip({ active, payload, label }: TooltipProps<number, string>) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-lg border border-border bg-surface p-2.5 shadow-float">
      <div className="mb-1.5 text-caption font-medium text-text">{label}</div>
      <div className="flex flex-col gap-1">
        {payload.map((entry) => (
          <div key={entry.dataKey as string} className="flex items-center justify-between gap-4 text-caption">
            <span className="flex items-center gap-1.5 text-text-secondary">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: entry.color }} />
              {entry.name}
            </span>
            <span className="font-mono tabular-nums text-text">{entry.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
