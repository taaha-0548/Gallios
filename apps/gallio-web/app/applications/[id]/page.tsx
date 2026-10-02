// apps/gallio-web/app/applications/[id]/page.tsx — the case workspace.
// Sticky CaseHeader + tabs (Application, Data and consents, Checks, Decision,
// Audit). Decision is the default tab. Reads the Application-ID-keyed
// CaseDetail via useCaseDetail; recording a decision and applying a live
// scoring result both update that cached detail.
'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { FileQuestion } from 'lucide-react';
import { CaseHeader } from '@/components/case/CaseHeader';
import { ApplicationTab } from '@/components/case/ApplicationTab';
import { AuditTab } from '@/components/case/AuditTab';
import { ChecksTab } from '@/components/case/ChecksTab';
import { DataAndConsentsTab } from '@/components/case/DataAndConsentsTab';
import { DecisionTab } from '@/components/case/DecisionTab';
import type { AnalystAction } from '@/components/case/RecordDecisionPanel';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EmptyState } from '@/components/EmptyState';
import { Spinner } from '@/components/Spinner';
import { useCaseDetail, caseKeys } from '@/hooks/useCases';
import { getStaffSession, type StaffSession } from '@/lib/session';
import type { LiveScoringResult } from '@/lib/liveScoring';
import type { AuditEvent, CaseDetail, CounterOffer } from '@/lib/types/case';

const TABS = [
  { key: 'application', label: 'Application' },
  { key: 'data', label: 'Data and consents' },
  { key: 'checks', label: 'Checks' },
  { key: 'decision', label: 'Decision' },
  { key: 'audit', label: 'Audit' },
];

export default function CaseWorkspacePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const id = decodeURIComponent(params.id);
  const { data: caseDetail, isPending } = useCaseDetail(id);
  // The server never runs the query (so "not fetched yet" looks like "not
  // found" there), and on the client the data can already be cached by the
  // time this page hydrates (the top bar asks for the same case). Rendering
  // the loading state until after mount keeps server and client first renders
  // identical either way.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // Until the user picks a tab, open on Decision when there is a recommendation to look at.
  const [pickedTab, setActiveTab] = useState<string | null>(null);
  const activeTab = pickedTab ?? (caseDetail?.decision ? 'decision' : 'application');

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
          decidedAction: action === 'refer' ? ('refer' as const) : action === 'decline' ? ('decline' as const) : ('approve' as const),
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
            : `Approved at Rs ${finalAmount.toLocaleString()} / ${finalTenure} months${overrideReason ? `, override: ${overrideReason}` : ''}${comment ? `, "${comment}"` : ''}`,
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

  if (!mounted || isPending) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-body text-text-tertiary">
        <Spinner size={16} />
        Loading application...
      </div>
    );
  }

  if (!caseDetail) {
    return (
      <div className="p-4 sm:p-6">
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
    <div className="mx-auto flex max-w-screen-2xl flex-col gap-5 px-4 py-5 sm:px-7 sm:py-6">
      <CaseHeader caseDetail={caseDetail} onReveal={handleReveal} onReassign={handleReassign} />

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          {TABS.map((t) => (
            <TabsTrigger key={t.key} value={t.key}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="application" className="pt-5">
          <ApplicationTab caseDetail={caseDetail} />
        </TabsContent>
        <TabsContent value="data" className="pt-5">
          <DataAndConsentsTab caseDetail={caseDetail} />
        </TabsContent>
        <TabsContent value="checks" className="pt-5">
          <ChecksTab caseDetail={caseDetail} onSelectTab={setActiveTab} />
        </TabsContent>
        <TabsContent value="decision" className="pt-5">
          <DecisionTab caseDetail={caseDetail} onRecordDecision={handleRecordDecision} onApplyLiveScoring={handleApplyLiveScoring} />
        </TabsContent>
        <TabsContent value="audit" className="pt-5">
          <AuditTab caseDetail={caseDetail} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
