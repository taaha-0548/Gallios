// apps/gallio-web/components/EmptyState.tsx — brief §5.2: icon, one-line
// title stating what's missing, one line of direction, one primary action.
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-surface px-6 py-16 text-center">
      <Icon size={20} strokeWidth={1.75} className="text-text-tertiary" />
      <h3 className="text-body-strong font-medium text-text">{title}</h3>
      {description && <p className="max-w-[420px] text-body text-text-tertiary">{description}</p>}
      {action}
    </div>
  );
}
