// apps/gallio-web/components/case/CaseChecklistRail.tsx — brief §7.4,
// 240px left rail. Clicking an item switches the active tab; blocked items
// show why inline. Brief §12/§13 (responsive, desktop-first): below 1024px
// (Tailwind's `lg` breakpoint, matching the brief's own cutoff exactly)
// this collapses into a dropdown instead of a sidebar — both versions are
// rendered and toggled by CSS (`hidden lg:flex` / `lg:hidden`), not by a
// resize listener, so there's no layout-thrash on the breakpoint boundary.
'use client';

import { AlertTriangle, CheckCircle2, ChevronDown, Circle, CircleDashed } from 'lucide-react';
import type { ChecklistItem, ChecklistItemState } from '@/lib/types/case';
import { cn } from '@/lib/utils';

const STATE_ICON: Record<ChecklistItemState, { icon: typeof CheckCircle2; className: string }> = {
  done: { icon: CheckCircle2, className: 'text-success' },
  in_progress: { icon: CircleDashed, className: 'text-info' },
  blocked: { icon: AlertTriangle, className: 'text-warning' },
  not_started: { icon: Circle, className: 'text-text-tertiary' },
};

// Maps a checklist item to the tab it should open — kept here (not on the
// item itself) since which tab a checklist step belongs to is a workspace
// layout decision, not a fact about the case.
const ITEM_TAB: Record<string, string> = {
  application: 'application',
  consents: 'bank_data',
  bank_data: 'bank_data',
  bureau: 'bureau',
  documents: 'documents',
  recommendation: 'decision',
  analyst_decision: 'decision',
};

export function CaseChecklistRail({
  items,
  activeTab,
  onSelectTab,
}: {
  items: ChecklistItem[];
  activeTab: string;
  onSelectTab: (tab: string) => void;
}) {
  const activeItem = items.find((item) => (ITEM_TAB[item.key] ?? 'overview') === activeTab);

  return (
    <>
      {/* >=1024px: sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col gap-0.5 border-r border-border p-3 lg:flex">
        <h2 className="mb-1 px-2 text-caption font-medium text-text-secondary">Checklist</h2>
        {items.map((item) => {
          const { icon: Icon, className } = STATE_ICON[item.state];
          const tab = ITEM_TAB[item.key] ?? 'overview';
          return (
            <button
              key={item.key}
              onClick={() => onSelectTab(tab)}
              className={cn(
                'flex items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-surface-muted',
                activeTab === tab && 'bg-accent-subtle',
              )}
            >
              <Icon size={15} strokeWidth={1.75} className={cn('mt-0.5 shrink-0', className)} />
              <div className="min-w-0 flex-1">
                <div className="text-body text-text">{item.label}</div>
                {item.blockedReason && <div className="text-caption text-warning">{item.blockedReason}</div>}
              </div>
            </button>
          );
        })}
      </aside>

      {/* <1024px: dropdown */}
      <details className="group relative shrink-0 border-b border-border p-3 lg:hidden">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-md px-2 py-1.5 text-body text-text">
          <span className="flex items-center gap-2">
            {activeItem && (() => {
              const { icon: Icon, className } = STATE_ICON[activeItem.state];
              return <Icon size={15} strokeWidth={1.75} className={className} />;
            })()}
            Checklist: {activeItem?.label ?? 'Overview'}
          </span>
          <ChevronDown size={14} className="shrink-0 text-text-tertiary transition-transform group-open:rotate-180" />
        </summary>
        <div className="absolute left-3 right-3 top-full z-10 mt-1 flex flex-col gap-0.5 rounded-lg border border-border bg-surface p-2 shadow-float">
          {items.map((item) => {
            const { icon: Icon, className } = STATE_ICON[item.state];
            const tab = ITEM_TAB[item.key] ?? 'overview';
            return (
              <button
                key={item.key}
                onClick={() => onSelectTab(tab)}
                className={cn(
                  'flex items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-surface-muted',
                  activeTab === tab && 'bg-accent-subtle',
                )}
              >
                <Icon size={15} strokeWidth={1.75} className={cn('mt-0.5 shrink-0', className)} />
                <div className="min-w-0 flex-1">
                  <div className="text-body text-text">{item.label}</div>
                  {item.blockedReason && <div className="text-caption text-warning">{item.blockedReason}</div>}
                </div>
              </button>
            );
          })}
        </div>
      </details>
    </>
  );
}
