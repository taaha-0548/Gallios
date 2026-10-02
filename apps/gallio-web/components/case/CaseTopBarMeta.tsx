// apps/gallio-web/components/case/CaseTopBarMeta.tsx — what the top bar adds
// on a case page: the breadcrumb back to the queue, the policy version that
// scored it, and a chip saying where the case stands (recommended, or decided
// and by whom). Rendered by AppShell only when the URL is a case, so no other
// page pays for the case query.
'use client';

import Link from 'next/link';
import { format } from 'date-fns';
import { StatusMark } from '@/components/StatusMark';
import { useCaseDetail } from '@/hooks/useCases';
import { OUTCOME_META, getDecidedMeta, policyLabel, type OutcomeTone } from '@/lib/decisionView';
import { cn } from '@/lib/utils';

const CHIP: Record<OutcomeTone, string> = {
  success: 'bg-success-bg text-success',
  warning: 'bg-warning-bg text-warning',
  danger: 'bg-danger-bg text-danger',
};

export function CaseTopBarMeta({ caseId }: { caseId: string }) {
  const { data: caseDetail } = useCaseDetail(caseId);
  const decision = caseDetail?.decision;

  const decided = decision ? getDecidedMeta(decision) : null;
  const tone: OutcomeTone | null = decided?.tone ?? (decision ? OUTCOME_META[decision.recommendation].tone : null);
  const chipText = decided
    ? `${decided.label} by ${decision?.decidedBy}`
    : decision && caseDetail
      ? `Recommended ${format(new Date(caseDetail.updatedAt), 'd MMM, HH:mm')}`
      : null;
  const policy = decision?.policyVersion;

  return (
    <nav aria-label="Breadcrumb" className="hidden items-center gap-3.5 md:flex">
      <span aria-hidden="true" className="text-text-quaternary">
        ›
      </span>
      <Link href="/applications" className="text-body text-text-secondary hover:text-text">
        Queue
      </Link>
      <span aria-hidden="true" className="text-text-quaternary">
        ›
      </span>
      <span aria-current="page" className="text-body font-medium text-text">
        {caseId}
      </span>

      {policy && (
        <span className="inline-flex h-6 items-center gap-1.5 rounded-full border border-border-strong px-2.5 text-caption font-medium text-text">
          <StatusMark tone="success" size={7} />
          {policyLabel(policy)}
        </span>
      )}
      {tone && chipText && (
        <span className={cn('inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-caption font-medium', CHIP[tone])}>
          <StatusMark tone={tone} size={7} />
          {chipText}
        </span>
      )}
    </nav>
  );
}
