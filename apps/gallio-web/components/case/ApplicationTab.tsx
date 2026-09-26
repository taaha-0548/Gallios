// apps/gallio-web/components/case/ApplicationTab.tsx — brief §7.4
// Application tab: read-only groups mirroring the ABL Personal Finance
// form's sections, "Identity details (not used in scoring)" collapsed
// separately.
//
// Honesty boundary: this codebase does not have ABL's real Personal Finance
// application form (see REDESIGN_NOTES.md "Open questions" from Phase 1) —
// its real section numbers (§1-§21), exact field list and Urdu labels were
// never provided. Building an invented form and labelling it as ABL's own
// would be a real credibility risk in front of ABL bankers. So this tab
// shows every group this codebase's CaseDetail model can actually back with
// real (mock) data, and is explicit — in the UI, not just a code comment —
// about which sections from the brief's spec (Residence, Employment,
// detailed Existing exposure, References, Repayment mode, Existing ABL
// relationship) aren't modelled yet and why.
import { AlertTriangle } from 'lucide-react';
import { DescriptionList } from '@/components/DescriptionList';
import { Group, Panel } from '@/components/Surface';
import { getSegmentLabel } from '@/lib/labels';
import type { CaseDetail } from '@/lib/types/case';

const UNMODELLED_SECTIONS = ['Residence', 'Employment', 'Detailed existing exposure', 'References', 'Repayment mode', 'Existing ABL relationship'];

export function ApplicationTab({ caseDetail }: { caseDetail: CaseDetail }) {
  const { applicant, decision } = caseDetail;

  return (
    <div className="flex flex-col gap-5">
      <Group title="Applicant">
        <DescriptionList
          items={[
            { label: 'Full name', value: applicant.fullName },
            { label: 'Date of birth', value: applicant.dateOfBirth },
            { label: 'CNIC', value: applicant.cnicMasked, mono: true },
            { label: 'Mobile', value: applicant.phoneMasked },
            { label: 'Email', value: applicant.email },
          ]}
        />
      </Group>

      <Group title="Financing request">
        <DescriptionList
          items={[
            { label: 'Product', value: caseDetail.product },
            { label: 'Segment', value: getSegmentLabel(caseDetail.segment) },
            { label: 'Requested amount', value: `Rs ${caseDetail.amountPKR.toLocaleString()}` },
            { label: 'Requested tenure', value: `${caseDetail.tenureMonths} months` },
            { label: 'Pricing', value: caseDetail.pricing },
          ]}
        />
      </Group>

      {decision && (
        <Group title="Income">
          <DescriptionList
            items={[
              { label: 'Net monthly income (declared)', value: `Rs ${decision.dbr.netIncomePKR.toLocaleString()}` },
              {
                label: 'Net monthly income (bank-verified)',
                value: caseDetail.bankData ? `Rs ${caseDetail.bankData.incomeSources[0]?.avgAmountPKR.toLocaleString() ?? '—'}` : null,
              },
            ]}
          />
        </Group>
      )}

      <details className="group rounded-lg border border-border bg-surface p-4">
        <summary className="cursor-pointer text-body-strong font-medium text-text">Identity details (not used in scoring)</summary>
        <p className="mt-2 text-body text-text-tertiary">
          {decision?.excludedAttributes.map((a) => a[0].toUpperCase() + a.slice(1)).join(', ') ?? 'None recorded.'}
        </p>
      </details>

      <Panel className="flex items-start gap-3 border-warning/30 bg-warning-bg p-4">
        <AlertTriangle size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-warning" />
        <div>
          <p className="text-body-strong font-medium text-text">Some application sections aren't shown here yet</p>
          <p className="mt-1 text-body text-text-secondary">
            {UNMODELLED_SECTIONS.join(', ')} require ABL's real Personal Finance application form to build faithfully — this
            preview doesn't have it. See REDESIGN_NOTES.md.
          </p>
        </div>
      </Panel>
    </div>
  );
}
