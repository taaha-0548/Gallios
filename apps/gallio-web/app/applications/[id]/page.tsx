// apps/gallio-web/app/applications/[id]/page.tsx — the case workspace
// (brief §7.4). Full-width, sticky CaseHeader + 240px CaseChecklistRail +
// tabbed content — replaces the old CNIC-keyed ScoringPlayground-driven page
// entirely (see REDESIGN_NOTES.md Phase 3's "known transitional gap", now
// closed: this page reads Application-ID-keyed CaseDetail via useCaseDetail).
'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { FileQuestion } from 'lucide-react';
import { CaseHeader } from '@/components/case/CaseHeader';
import { CaseChecklistRail } from '@/components/case/CaseChecklistRail';
import { OverviewTab } from '@/components/case/OverviewTab';
import { ApplicationTab } from '@/components/case/ApplicationTab';
import { BankDataTab } from '@/components/case/BankDataTab';
import { BureauTab } from '@/components/case/BureauTab';
import { DocumentsTab } from '@/components/case/DocumentsTab';
import { AuditTab } from '@/components/case/AuditTab';
import { DecisionTab } from '@/components/case/DecisionTab';
import type { AnalystAction } from '@/components/case/AnalystActionPanel';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EmptyState } from '@/components/EmptyState';
import { Spinner } from '@/components/Spinner';
import { useCaseDetail, caseKeys } from '@/hooks/useCases';
import { getStaffSession, type StaffSession } from '@/lib/session';
import type { LiveScoringResult } from '@/lib/liveScoring';
import type { AuditEvent, CaseDetail, CounterOffer } from '@/lib/types/case';

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'application', label: 'Application' },
  { key: 'bank_data', label: 'Bank data' },
  { key: 'bureau', label: 'Bureau' },
  { key: 'documents', label: 'Documents' },
  { key: 'decision', label: 'Decision' },
  { key: 'audit', label: 'Audit' },
];

export default function CaseWorkspacePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const id = decodeURIComponent(params.id);
  const { data: caseDetail, isLoading } = useCaseDetail(id);
  const [activeTab, setActiveTab] = useState('overview');

  const [session, setSession] = useState<StaffSession | null>(null);
  useEffect(() => {
    setSession(getStaffSession());
  }, []);

  function appendAuditEvent(event: Omit<AuditEvent, 'id' | 'at'>) {
    queryClient.setQueryData<CaseDetail>(caseKeys.detail(id), (prev) =>
      prev
        ? {
            ...prev,
            audit: [...prev.audit, { ...event, id: `ev-${prev.audit.length + 1}`, at: new Date().toISOString() }],
          }
        : prev,
    );
  }

  function handleRecordDecision({
    action,
    offer,
    overrideReason,
    comment,
  }: {
    action: AnalystAction;
    offer?: CounterOffer;
    overrideReason?: string;
    comment?: string;
  }) {
    if (!session || !caseDetail?.decision) return;
    const now = new Date().toISOString();
    const finalAmount = offer?.amountPKR ?? caseDetail.decision.recommendedAmountPKR;
    const finalTenure = offer?.tenureMonths ?? caseDetail.decision.tenureMonths;

    queryClient.setQueryData<CaseDetail>(caseKeys.detail(id), (prev) => {
      if (!prev || !prev.decision) return prev;
      return {
        ...prev,
        status: 'decided',
        decision: {
          ...prev.decision,
          recommendedAmountPKR: finalAmount,
          tenureMonths: finalTenure,
          decidedAt: now,
          decidedBy: session.staff.displayName,
        },
        checklist: prev.checklist.map((item) =>
          item.key === 'analyst_decision' ? { ...item, state: 'done' as const } : item,
        ),
      };
    });

    appendAuditEvent({
      type: 'analyst_decision',
      actor: session.staff.displayName,
      detail:
        action === 'decline'
          ? 'Application declined'
          : action === 'refer'
            ? 'Referred to credit committee'
            : `Approved at Rs ${finalAmount.toLocaleString()} / ${finalTenure} months${overrideReason ? ` — override: ${overrideReason}` : ''}${comment ? ` — "${comment}"` : ''}`,
    });
  }

  // Replaces this case's mock decision with a real platform-core scoring
  // result (demo-local, like every other write on this page — nothing
  // persists it server-side, since no endpoint stores cases).
  function handleApplyLiveScoring({ decision, response }: LiveScoringResult) {
    queryClient.setQueryData<CaseDetail>(caseKeys.detail(id), (prev) =>
      prev ? { ...prev, status: 'scored', decision } : prev,
    );
    appendAuditEvent({
      type: 'model_run',
      actor: session?.staff.displayName ?? 'Unknown staff',
      detail: `Live scoring applied from platform-core (correlation ${response.correlationId})`,
    });
  }

  function handleReveal() {
    appendAuditEvent({
      type: 'cnic_revealed',
      actor: session?.staff.displayName ?? 'Unknown staff',
      detail: 'CNIC revealed in the case workspace',
    });
  }

  // No staff directory exists to pick a specific reassignee from (this is a
  // demo, not a real staff roster) — Reassign toggles between the signed-in
  // analyst and unassigned, same demo-local-only pattern as the Queue's
  // "Assign to me" (brief §7.3), not a real reassignment flow.
  function handleReassign() {
    if (!session) return;
    queryClient.setQueryData<CaseDetail>(caseKeys.detail(id), (prev) =>
      prev ? { ...prev, assignedTo: prev.assignedTo ? null : session.staff.displayName } : prev,
    );
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-body text-text-tertiary">
        <Spinner size={16} />
        Loading application...
      </div>
    );
  }

  if (!caseDetail) {
    return (
      <div className="p-6">
        <EmptyState
          icon={FileQuestion}
          title="Application not found"
          description={`No application with ID "${id}" exists.`}
          action={
            <button onClick={() => router.push('/applications')} className="text-body-strong font-medium text-accent-text hover:underline">
              Back to queue
            </button>
          }
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-full flex-col">
      <CaseHeader
        caseDetail={caseDetail}
        onReveal={handleReveal}
        onReassign={handleReassign}
        primaryAction={{ label: 'Review decision', onClick: () => setActiveTab('decision') }}
      />
      <div className="flex flex-1 flex-col lg:flex-row">
        <CaseChecklistRail items={caseDetail.checklist} activeTab={activeTab} onSelectTab={setActiveTab} />
        <div className="flex-1 p-6">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList>
              {TABS.map((t) => (
                <TabsTrigger key={t.key} value={t.key}>
                  {t.label}
                </TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value="overview" className="pt-4">
              <OverviewTab caseDetail={caseDetail} />
            </TabsContent>
            <TabsContent value="application" className="pt-4">
              <ApplicationTab caseDetail={caseDetail} />
            </TabsContent>
            <TabsContent value="bank_data" className="pt-4">
              <BankDataTab caseDetail={caseDetail} />
            </TabsContent>
            <TabsContent value="bureau" className="pt-4">
              <BureauTab caseDetail={caseDetail} />
            </TabsContent>
            <TabsContent value="documents" className="pt-4">
              <DocumentsTab caseDetail={caseDetail} />
            </TabsContent>
            <TabsContent value="decision" className="pt-4">
              <DecisionTab caseDetail={caseDetail} onRecordDecision={handleRecordDecision} onApplyLiveScoring={handleApplyLiveScoring} />
            </TabsContent>
            <TabsContent value="audit" className="pt-4">
              <AuditTab caseDetail={caseDetail} />
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}
