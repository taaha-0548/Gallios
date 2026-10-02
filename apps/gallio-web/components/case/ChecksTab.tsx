// apps/gallio-web/components/case/ChecksTab.tsx — "Checks": where the case
// stands. The checklist that used to live in a left rail (each step says what
// is done, in progress or blocked, and why), then the required documents.
'use client';

import { AlertTriangle, CheckCircle2, Circle, CircleDashed } from 'lucide-react';
import { DocumentsTab } from './DocumentsTab';
import { DecisionCard } from './DecisionCard';
import type { CaseDetail, ChecklistItemState } from '@/lib/types/case';
import { cn } from '@/lib/utils';

const STATE: Record<ChecklistItemState, { icon: typeof CheckCircle2; className: string; label: string }> = {
  done: { icon: CheckCircle2, className: 'text-success', label: 'Done' },
  in_progress: { icon: CircleDashed, className: 'text-info', label: 'In progress' },
  blocked: { icon: AlertTriangle, className: 'text-warning', label: 'Blocked' },
  not_started: { icon: Circle, className: 'text-text-tertiary', label: 'Not started' },
};

// Which tab a checklist step belongs to: a workspace layout decision, not a
// fact about the case, so it lives here rather than on the item.
const ITEM_TAB: Record<string, string> = {
  application: 'application',
  consents: 'data',
  bank_data: 'data',
  bureau: 'data',
  documents: 'checks',
  recommendation: 'decision',
  analyst_decision: 'decision',
};

export function ChecksTab({ caseDetail, onSelectTab }: { caseDetail: CaseDetail; onSelectTab: (tab: string) => void }) {
  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <DecisionCard title="Checklist" subtitle="Each step of the review, and what is holding it up.">
        <ul>
          {caseDetail.checklist.map((item) => {
            const s = STATE[item.state];
            const Icon = s.icon;
            const tab = ITEM_TAB[item.key];
            return (
              <li key={item.key} className="flex items-start gap-3 border-t border-surface-muted py-3">
                <Icon size={16} strokeWidth={1.75} className={cn('mt-0.5 shrink-0', s.className)} aria-label={s.label} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-body text-text">{item.label}</span>
                  {item.blockedReason && <span className="text-caption text-warning">{item.blockedReason}</span>}
                </div>
                {tab && tab !== 'checks' && (
                  <button
                    type="button"
                    onClick={() => onSelectTab(tab)}
                    className="text-caption font-medium text-accent-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    Open
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </DecisionCard>

      <DecisionCard title="Documents" subtitle="What the product requires, and where each one stands.">
        <DocumentsTab caseDetail={caseDetail} />
      </DecisionCard>
    </div>
  );
}
