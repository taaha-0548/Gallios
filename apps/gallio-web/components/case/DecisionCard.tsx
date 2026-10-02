// apps/gallio-web/components/case/DecisionCard.tsx — the white bordered card
// every Decision-tab section sits in: an h3 title, an optional muted line
// under it, and an id so a path node can scroll to it and briefly highlight it.
import { cn } from '@/lib/utils';

export function DecisionCard({
  id,
  title,
  subtitle,
  highlighted = false,
  size = 'lg',
  className,
  children,
}: {
  id?: string;
  title: string;
  subtitle?: React.ReactNode;
  highlighted?: boolean;
  /** lg = main-column cards, md = right-rail cards. */
  size?: 'lg' | 'md';
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={id ? `${id}-title` : undefined}
      className={cn(
        'flex scroll-mt-4 flex-col rounded-lg border bg-surface transition-shadow',
        size === 'lg' ? 'gap-3 p-4 sm:p-6' : 'gap-2 p-4 sm:p-5',
        highlighted ? 'border-accent ring-2 ring-accent/30' : 'border-border',
        className,
      )}
    >
      <div className="flex flex-col gap-0.5">
        <h3 id={id ? `${id}-title` : undefined} className="text-title-sm font-semibold text-text">
          {title}
        </h3>
        {subtitle && <p className="text-section-subtitle text-text-tertiary">{subtitle}</p>}
      </div>
      {children}
    </section>
  );
}
