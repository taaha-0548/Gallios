// apps/gallio-web/components/Callout.tsx — brief §5.2: full-width banner for
// degraded data or policy notices. Tone-coloured left border, icon, title,
// one sentence, optional action.
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type CalloutTone = 'info' | 'warning' | 'danger';

const TONE_CLASSES: Record<CalloutTone, { border: string; bg: string; icon: string }> = {
  info: { border: 'border-l-info', bg: 'bg-info-bg', icon: 'text-info' },
  warning: { border: 'border-l-warning', bg: 'bg-warning-bg', icon: 'text-warning' },
  danger: { border: 'border-l-danger', bg: 'bg-danger-bg', icon: 'text-danger' },
};

export function Callout({
  tone,
  icon: Icon,
  title,
  description,
  action,
}: {
  tone: CalloutTone;
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  const t = TONE_CLASSES[tone];
  return (
    <div className={cn('flex items-start gap-3 rounded-lg border-l-4 p-4', t.border, t.bg)}>
      <Icon size={16} strokeWidth={1.75} className={cn('mt-0.5 shrink-0', t.icon)} />
      <div className="flex-1">
        <p className="text-body-strong font-medium text-text">{title}</p>
        {description && <p className="mt-0.5 text-body text-text-secondary">{description}</p>}
      </div>
      {action}
    </div>
  );
}
