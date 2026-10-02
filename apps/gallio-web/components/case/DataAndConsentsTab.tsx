// apps/gallio-web/components/case/DataAndConsentsTab.tsx — "Data and
// consents": who agreed to share what, then the bank and bureau data that came
// back under those consents.
'use client';

import { CheckCircle2, Clock, MinusCircle, XCircle } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { StatusBadge, type BadgeTone } from '@/components/StatusBadge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { BankDataTab } from './BankDataTab';
import { BureauTab } from './BureauTab';
import { DOMAIN_CONFIGS } from '@/lib/registry';
import type { CaseDetail, ConsentRecordStatus } from '@/lib/types/case';

const STATUS: Record<ConsentRecordStatus, { tone: BadgeTone; icon: LucideIcon; label: string }> = {
  granted: { tone: 'success', icon: CheckCircle2, label: 'Granted' },
  pending: { tone: 'info', icon: Clock, label: 'Pending' },
  expired: { tone: 'neutral', icon: MinusCircle, label: 'Expired' },
  revoked: { tone: 'neutral', icon: MinusCircle, label: 'Revoked' },
  denied: { tone: 'danger', icon: XCircle, label: 'Denied' },
};

const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '-';

export function DataAndConsentsTab({ caseDetail }: { caseDetail: CaseDetail }) {
  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="consents-heading" className="flex flex-col gap-3">
        <h3 id="consents-heading" className="text-title-sm font-semibold text-text">
          Consents
        </h3>
        <div className="overflow-hidden rounded-lg border border-border bg-surface">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Institution</TableHead>
                <TableHead>Data</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Granted</TableHead>
                <TableHead>Expires</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {caseDetail.consents.map((c) => {
                const s = STATUS[c.status];
                return (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium text-text">{c.institutionName}</TableCell>
                    <TableCell className="text-text-secondary">{DOMAIN_CONFIGS[c.domain]?.name ?? c.domain}</TableCell>
                    <TableCell>
                      <StatusBadge tone={s.tone} icon={s.icon} label={s.label} />
                    </TableCell>
                    <TableCell className="tabular-nums text-text-secondary">{formatDate(c.grantedAt)}</TableCell>
                    <TableCell className="tabular-nums text-text-secondary">{formatDate(c.expiresAt)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </section>

      <section aria-labelledby="bank-heading" className="flex flex-col gap-3">
        <h3 id="bank-heading" className="text-title-sm font-semibold text-text">
          Bank data
        </h3>
        <BankDataTab caseDetail={caseDetail} />
      </section>

      <section aria-labelledby="bureau-heading" className="flex flex-col gap-3">
        <h3 id="bureau-heading" className="text-title-sm font-semibold text-text">
          Credit bureau
        </h3>
        <BureauTab caseDetail={caseDetail} />
      </section>
    </div>
  );
}
