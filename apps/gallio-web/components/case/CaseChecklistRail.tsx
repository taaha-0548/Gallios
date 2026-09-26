// apps/gallio-web/components/case/CaseChecklistRail.tsx — brief §7.4,
// 240px left rail. Clicking an item switches the active tab; blocked items
// show why inline.
'use client';

import { AlertTriangle, CheckCircle2, Circle, CircleDashed } from 'lucide-react';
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
  return (
    <aside className="flex w-60 shrink-0 flex-col gap-0.5 border-r border-border p-3">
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
  );
}
