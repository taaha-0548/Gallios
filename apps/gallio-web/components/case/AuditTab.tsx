// apps/gallio-web/components/case/AuditTab.tsx — brief §7.4 Audit: full
// timeline, filter by event type, "Export audit log (PDF)".
'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Timeline } from '@/components/Timeline';
import { Button } from '@/components/ui/button';
import { getAuditEventLabel } from '@/lib/labels';
import type { AuditEvent, AuditEventType, CaseDetail } from '@/lib/types/case';

export function AuditTab({ caseDetail }: { caseDetail: CaseDetail }) {
  const [typeFilter, setTypeFilter] = useState<AuditEventType | 'all'>('all');
  const types = Array.from(new Set(caseDetail.audit.map((e) => e.type))) as AuditEventType[];
  const filtered: AuditEvent[] =
    typeFilter === 'all' ? caseDetail.audit : caseDetail.audit.filter((e) => e.type === typeFilter);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as AuditEventType | 'all')}
          className="rounded-md border border-border-strong bg-surface px-2.5 py-1.5 text-body text-text focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
        >
          <option value="all">All event types</option>
          {types.map((t) => (
            <option key={t} value={t}>
              {getAuditEventLabel(t)}
            </option>
          ))}
        </select>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => toast('PDF export isn’t available in this preview.')}
        >
          Export audit log (PDF)
        </Button>
      </div>
      <Timeline events={[...filtered].reverse()} />
    </div>
  );
}
