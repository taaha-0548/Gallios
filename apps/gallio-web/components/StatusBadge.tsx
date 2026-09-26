// apps/gallio-web/components/StatusBadge.tsx — brief §5.1:
// "24px high, 6px radius, tinted background + 1px border in the same hue at
// 30% + leading icon + text." Distinct from the older, still-in-use
// StatusPill (a fully-rounded Stripe-style dot pill) — that component stays
// on screens not yet rebuilt (see REDESIGN_NOTES.md); this one is what every
// new screen from Phase 3 onward uses. Every status is colour + icon + text,
// never colour alone (brief §3.1).
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export type BadgeTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const TONE_CLASSES: Record<BadgeTone, string> = {
  success: 'border-success/30 bg-success-bg text-success',
  warning: 'border-warning/30 bg-warning-bg text-warning',
  danger: 'border-danger/30 bg-danger-bg text-danger',
  info: 'border-info/30 bg-info-bg text-info',
  neutral: 'border-neutral/30 bg-neutral-bg text-neutral',
};

export function StatusBadge({
  tone,
  icon: Icon,
  label,
  className,
}: {
  tone: BadgeTone;
  icon: LucideIcon;
  label: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center gap-1.5 rounded-md border px-2 text-caption font-medium',
        TONE_CLASSES[tone],
        className,
      )}
    >
      <Icon size={13} strokeWidth={1.75} />
      {label}
    </span>
  );
}
