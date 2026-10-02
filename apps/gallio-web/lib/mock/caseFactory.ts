// apps/gallio-web/lib/mock/caseFactory.ts
// Composable builders shared across lib/mock/cases.ts's 12 fixtures — the
// parts that are identical in *shape* across every case (checklist items,
// standard document list, the fairness note, counter-offer math) live here
// so each case definition only needs to specify what's actually distinctive
// about its story.
import type {
  AuditEvent,
  ChecklistItem,
  ConsentRecord,
  CounterOffer,
  DocumentItem,
  RecommendationKey,
} from '@/lib/types/case';
import { SBP_DBR_GUIDANCE_LIMIT } from '@/lib/policy';
import { maskCnic, maskPhone, makeCnic, makePhone } from './identities';

export function applicant(name: string, seed: string, dob: string, email: string) {
  const cnic = makeCnic(seed);
  const phone = makePhone(seed);
  return {
    id: seed,
    fullName: name,
    cnicMasked: maskCnic(cnic),
    cnicFull: cnic,
    dateOfBirth: dob,
    phoneMasked: maskPhone(phone),
    phoneFull: phone,
    email,
  };
}

export const FAIRNESS_EXCLUDED_ATTRIBUTES = [
  'gender',
  'title',
  'marital status',
  'family type',
  "mother's maiden name",
  'number of children (used only for living-cost estimate)',
];

export function standardChecklist(input: {
  applicationComplete: boolean;
  consentsGranted: { done: number; total: number };
  bankDataReceived: boolean;
  bureauReceived: boolean;
  documentsVerified: { done: number; total: number };
  recommendationReady: boolean;
  decisionRecorded: boolean;
  blockedConsentReason?: string;
}): ChecklistItem[] {
  return [
    { key: 'application', label: 'Application complete', state: input.applicationComplete ? 'done' : 'in_progress' },
    {
      key: 'consents',
      label: `Consents granted (${input.consentsGranted.done} of ${input.consentsGranted.total})`,
      state:
        input.consentsGranted.done === input.consentsGranted.total
          ? 'done'
          : input.blockedConsentReason
            ? 'blocked'
            : 'in_progress',
      blockedReason: input.blockedConsentReason,
    },
    { key: 'bank_data', label: 'Bank data received', state: input.bankDataReceived ? 'done' : 'not_started' },
    { key: 'bureau', label: 'Bureau report received', state: input.bureauReceived ? 'done' : 'not_started' },
    {
      key: 'documents',
      label: `Documents verified (${input.documentsVerified.done} of ${input.documentsVerified.total})`,
      state: input.documentsVerified.done === input.documentsVerified.total ? 'done' : 'in_progress',
    },
    { key: 'recommendation', label: 'System recommendation ready', state: input.recommendationReady ? 'done' : 'not_started' },
    { key: 'analyst_decision', label: 'Analyst decision recorded', state: input.decisionRecorded ? 'done' : 'not_started' },
  ];
}

export function standardDocuments(overrides: Partial<Record<string, Partial<DocumentItem>>> = {}): DocumentItem[] {
  const base: DocumentItem[] = [
    { id: 'cnic_copy', name: 'CNIC copy', status: 'verified', uploadedBy: 'Applicant', uploadedAt: '2026-09-20T09:12:00+05:00' },
    { id: 'salary_slip', name: 'Salary slip / certificate', status: 'verified', uploadedBy: 'Applicant', uploadedAt: '2026-09-20T09:14:00+05:00' },
    { id: 'bank_statement', name: '6-month bank statement', status: 'verified', replacedByBankData: true },
    { id: 'direct_debit', name: 'Direct debit authority', status: 'uploaded', uploadedBy: 'Applicant', uploadedAt: '2026-09-20T09:16:00+05:00' },
    { id: 'employee_undertaking', name: 'Employee undertaking', status: 'missing' },
  ];
  return base.map((doc) => ({ ...doc, ...(overrides[doc.id] ?? {}) }));
}

export function standardAudit(input: {
  caseId: string;
  createdAt: string;
  consents: { institutionName: string; grantedAt: string }[];
  modelRunAt: string;
  modelVersion: string;
  inputHash: string;
  decidedAt?: string;
  decidedBy?: string;
  overrideReason?: string;
}): AuditEvent[] {
  const events: AuditEvent[] = [
    { id: 'ev-1', type: 'application_created', at: input.createdAt, actor: 'System', detail: `Application ${input.caseId} created` },
  ];
  for (const c of input.consents) {
    events.push({
      id: `ev-consent-req-${c.institutionName}`,
      type: 'consent_requested',
      at: c.grantedAt,
      actor: 'System',
      detail: `Consent requested from ${c.institutionName}`,
    });
    events.push({
      id: `ev-consent-grant-${c.institutionName}`,
      type: 'consent_granted',
      at: c.grantedAt,
      actor: 'Applicant',
      detail: `Consent granted for ${c.institutionName}`,
    });
    events.push({
      id: `ev-fetch-${c.institutionName}`,
      type: 'data_fetched',
      at: c.grantedAt,
      actor: 'System',
      detail: `Data fetched from ${c.institutionName} — succeeded`,
    });
  }
  events.push({
    id: 'ev-model-run',
    type: 'model_run',
    at: input.modelRunAt,
    actor: 'System',
    detail: `${input.modelVersion} run`,
    inputHash: input.inputHash,
  });
  events.push({
    id: 'ev-recommendation',
    type: 'recommendation_produced',
    at: input.modelRunAt,
    actor: 'System',
    detail: 'Recommendation produced',
  });
  if (input.decidedAt && input.decidedBy) {
    events.push({
      id: 'ev-decision',
      type: 'analyst_decision',
      at: input.decidedAt,
      actor: input.decidedBy,
      detail: input.overrideReason ? `Decision recorded — override reason: ${input.overrideReason}` : 'Decision recorded',
    });
  }
  return events;
}

/**
 * Counter-offers sized to bring debt burden down to the SBP guidance limit
 * (brief §7.4 CounterOfferCards) — computed from real inputs, not picked by
 * hand, though the specific tenures offered are still a product choice.
 */
export function computeCounterOffers(
  netIncomePKR: number,
  existingObligationsPKR: number,
  requestedAmountPKR: number,
  tenureOptions: number[],
  recommendedTenureMonths: number,
): CounterOffer[] {
  const maxInstalment = netIncomePKR * SBP_DBR_GUIDANCE_LIMIT - existingObligationsPKR;
  return tenureOptions.map((tenure) => {
    const affordableAmount = Math.min(requestedAmountPKR, Math.round(maxInstalment * tenure));
    const instalment = Math.round(affordableAmount / tenure);
    const dbr = (existingObligationsPKR + instalment) / netIncomePKR;
    return {
      id: `offer-${tenure}m`,
      amountPKR: affordableAmount,
      tenureMonths: tenure,
      instalmentPKR: instalment,
      resultingDbr: Math.round(dbr * 1000) / 1000,
      recommended: tenure === recommendedTenureMonths,
    };
  });
}

export function consentRecord(
  institutionName: string,
  institutionId: string,
  domain: string,
  status: ConsentRecord['status'],
  grantedAt: string | null,
  expiresAt: string | null = null,
): ConsentRecord {
  return { id: `consent-${institutionId}-${domain}`, institutionName, institutionId, domain, status, grantedAt, expiresAt };
}

export const RECOMMENDATION_SUMMARY: Record<RecommendationKey, string> = {
  approve: 'Recommended for approval at the requested terms.',
  approve_with_changes: 'Requested amount exceeds the affordable limit; a counter-offer is recommended instead.',
  refer: 'This case needs analyst judgement before a decision is recorded.',
  decline: 'This application does not meet policy requirements for approval.',
};
