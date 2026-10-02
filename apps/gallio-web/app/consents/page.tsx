// apps/gallio-web/app/consents/page.tsx — every consent record across all
// applications (brief §7.6). Built from the consents on each case: the
// backend only exposes "latest consent for one customer + institution +
// domain" (GET /v1/consents), not a list, so like the rest of the case data
// this table is mock until a list endpoint exists.
'use client';

import Link from 'next/link';
import { CheckCircle2, Clock, MinusCircle, ShieldCheck, XCircle } from 'lucide-react';
import { PageContainer, PageHeader } from '@/components/PageHeader';
import { EmptyState } from '@/components/EmptyState';
import { RouteLoading } from '@/components/RouteLoading';
import { StatusBadge, type BadgeTone } from '@/components/StatusBadge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAllConsents } from '@/hooks/useCases';
import { DOMAIN_CONFIGS } from '@/lib/registry';
import type { ConsentRecordStatus } from '@/lib/types/case';
import type { LucideIcon } from 'lucide-react';

const STATUS: Record<ConsentRecordStatus, { tone: BadgeTone; icon: LucideIcon; label: string }> = {
  granted: { tone: 'success', icon: CheckCircle2, label: 'Granted' },
  pending: { tone: 'info', icon: Clock, label: 'Pending' },
  expired: { tone: 'neutral', icon: MinusCircle, label: 'Expired' },
  revoked: { tone: 'neutral', icon: MinusCircle, label: 'Revoked' },
  denied: { tone: 'danger', icon: XCircle, label: 'Denied' },
};

// Needs-attention statuses first, then newest grant first.
const STATUS_ORDER: ConsentRecordStatus[] = ['pending', 'denied', 'expired', 'revoked', 'granted'];

function formatDate(iso: string | null): string {
  return iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '-';
}

export default function ConsentsPage() {
  const { data, isLoading } = useAllConsents();

  if (isLoading || !data) return <RouteLoading title="Consents" />;

  const rows = [...data].sort(
    (a, b) =>
      STATUS_ORDER.indexOf(a.consent.status) - STATUS_ORDER.indexOf(b.consent.status) ||
      (b.consent.grantedAt ?? '').localeCompare(a.consent.grantedAt ?? ''),
  );
  const pending = rows.filter((r) => r.consent.status === 'pending').length;

  return (
    <PageContainer>
      <PageHeader
        title="Consents"
        subtitle={`${rows.length} consent records across all applications${pending > 0 ? `, ${pending} waiting on the customer` : ''}`}
      />
      {rows.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title="No consent requests yet"
          description="Consents appear here once an application asks a customer to share bank or bureau data."
        />
      ) : (
        <>
        {/* Phones: one card per consent; the seven-column table is for lg and up. */}
        <ul className="flex flex-col gap-3 lg:hidden">
          {rows.map(({ applicationId, applicantName, consent }) => {
            const s = STATUS[consent.status];
            return (
              <li key={consent.id + applicationId} className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4">
                <div className="flex items-start justify-between gap-3">
                  <Link href={`/applications/${applicationId}`} className="text-body-strong font-medium text-text hover:text-accent-text">
                    {applicantName}
                  </Link>
                  <StatusBadge tone={s.tone} icon={s.icon} label={s.label} />
                </div>
                <div className="text-body text-text">
                  {consent.institutionName}
                  <span className="text-text-secondary"> · {DOMAIN_CONFIGS[consent.domain]?.name ?? consent.domain}</span>
                </div>
                <div className="text-caption text-text-tertiary">
                  {applicationId} · Granted {formatDate(consent.grantedAt)} · Expires {formatDate(consent.expiresAt)}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="hidden overflow-hidden rounded-lg border border-border bg-surface lg:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Applicant</TableHead>
                <TableHead>Application</TableHead>
                <TableHead>Institution</TableHead>
                <TableHead>Data</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Granted</TableHead>
                <TableHead>Expires</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(({ applicationId, applicantName, consent }) => {
                const s = STATUS[consent.status];
                return (
                  <TableRow key={consent.id + applicationId}>
                    <TableCell className="font-medium text-text">
                      <Link href={`/applications/${applicationId}`} className="hover:text-accent-text hover:underline">
                        {applicantName}
                      </Link>
                    </TableCell>
                    <TableCell className="tabular-nums text-text-secondary">{applicationId}</TableCell>
                    <TableCell>{consent.institutionName}</TableCell>
                    <TableCell className="text-text-secondary">{DOMAIN_CONFIGS[consent.domain]?.name ?? consent.domain}</TableCell>
                    <TableCell>
                      <StatusBadge tone={s.tone} icon={s.icon} label={s.label} />
                    </TableCell>
                    <TableCell className="tabular-nums text-text-secondary">{formatDate(consent.grantedAt)}</TableCell>
                    <TableCell className="tabular-nums text-text-secondary">{formatDate(consent.expiresAt)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
        </>
      )}
    </PageContainer>
  );
}
