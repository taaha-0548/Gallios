// apps/gallio-web/components/PageHeader.tsx
// Shared header for list-style pages (Queue, Home, Settings, Analytics,
// Consents) — brief §4: "Pages that are lists use a content column
// (max-width 1440px, left-aligned)." Workspace pages (case, decision flow)
// use their own bespoke sticky header (CaseHeader) instead of this one.
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function PageHeader({
  title,
  subtitle,
  actions,
  className,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn('flex items-center justify-between border-b border-border pb-4', className)}>
      <div>
        <h1 className="text-title font-semibold text-text">{title}</h1>
        {subtitle && <p className="mt-0.5 text-body text-text-tertiary">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
  );
}

// Content-column wrapper for list-style pages — brief §4's "max-width 1440px,
// left-aligned" rule, plus the 24px page padding from §3.3. Workspace pages
// (case, decision flow) intentionally do not use this — they render full
// width via their own layout.
export function PageContainer({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('mx-auto flex max-w-[1440px] flex-col gap-6 p-4 sm:p-6', className)}>{children}</div>;
}
