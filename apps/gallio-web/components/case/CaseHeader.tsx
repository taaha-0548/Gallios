// apps/gallio-web/components/case/CaseHeader.tsx — the applicant and what they
// asked for, as in the approved mockup: name large, one quiet line under it
// (masked CNIC with Reveal, product, segment, the request), and the case's
// actions on the right.
'use client';

import { Button } from '@/components/ui/button';
import { CnicDisplay } from '@/components/CnicDisplay';
import { getSegmentLabel } from '@/lib/labels';
import type { CaseDetail } from '@/lib/types/case';

export function CaseHeader({
  caseDetail,
  onReveal,
  onReassign,
}: {
  caseDetail: CaseDetail;
  onReveal: () => void;
  onReassign: () => void;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-title-lg font-semibold text-text">{caseDetail.applicant.fullName}</h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body text-text-secondary">
          <span className="inline-flex items-center gap-1.5">
            CNIC
            <CnicDisplay masked={caseDetail.applicant.cnicMasked} full={caseDetail.applicant.cnicFull} onReveal={onReveal} />
          </span>
          <span>{caseDetail.product}</span>
          <span>{getSegmentLabel(caseDetail.segment)} segment</span>
          <span>
            Requested Rs {caseDetail.amountPKR.toLocaleString()} over {caseDetail.tenureMonths} months
          </span>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <span className="text-body text-text-secondary">Assigned: {caseDetail.assignedTo ?? 'Unassigned'}</span>
        <button
          type="button"
          onClick={onReassign}
          className="text-body font-medium text-accent-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Reassign
        </button>
        <Button
          type="button"
          variant="secondary"
          disabled
          title="Credit memo drafting isn't built yet"
        >
          Draft credit memo
        </Button>
      </div>
    </div>
  );
}
