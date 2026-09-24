// apps/gallio-web/components/Surface.tsx
// Shared surface treatments, replacing seven hand-rolled copies of
// "rounded border border-border bg-surface" scattered across the app.
// Three distinct treatments, not one generic Card — most groupings in this
// app are informational clusters, not standalone objects, and shouldn't be
// boxed just because a box was the default.
import type { ReactNode } from 'react';
import { Slot } from 'radix-ui';
import { cn } from '@/lib/utils';

// Bordered panel — border + bg-surface + elevation. Reserved for content
// that is genuinely modular or actionable on its own: a live result, a
// dialog, a distinct actionable panel. Padding is left to the caller via
// className since panels hold very different content densities.
// asChild (Radix Slot, same pattern as components/ui/button.tsx) merges the
// panel styling onto the child element itself instead of wrapping it in an
// extra div — needed where the child must stay a real <form>, etc.
export function Panel({
  className,
  children,
  asChild = false,
}: {
  className?: string;
  children: ReactNode;
  asChild?: boolean;
}) {
  const Comp = asChild ? Slot.Root : 'div';
  return <Comp className={cn('rounded border border-border bg-surface shadow-panel', className)}>{children}</Comp>;
}

// Plain group — no border, no fill. For informational groupings: a label
// clustered with a value, a set of stats, a section of a settings page.
// Structure comes from typography and spacing, not a box.
export function Group({
  title,
  className,
  children,
}: {
  title?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {title && <h2 className="text-micro font-medium uppercase tracking-wide text-muted">{title}</h2>}
      {children}
    </div>
  );
}

// Dense row list — hairline-separated rows, no wrapper card around the
// list itself. For a list of same-shaped items (connections, domains,
// products) where each row needs a boundary from its neighbor but the
// list as a whole isn't a standalone object.
export function Row({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn('flex items-center justify-between border-b border-border py-2.5 last:border-b-0', className)}>
      {children}
    </div>
  );
}
