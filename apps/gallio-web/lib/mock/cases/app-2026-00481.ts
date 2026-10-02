// apps/gallio-web/lib/mock/cases/app-2026-00481.ts
//
// Ahmed Raza — refer for debt burden, with an undisclosed credit card. Every
// figure here is taken from the approved gallios-case-decision.html mockup
// (see docs/design-refs/ref-case-decision-gallios.png and
// REDESIGN_NOTES.md "Case decision screen rebuild") — this is the exact
// case the Decision tab was rebuilt against, not an approximation.
//
// One deliberate, safety-motivated departure from the mockup: the CNIC.
// The mockup shows "42101-•••••••-1" — a real NADRA region prefix. This
// codebase's synthetic identifiers are restricted to the reserved,
// never-issuable 999xx region (see lib/mock/identities.ts's module comment)
// specifically because an earlier version of this repo was taken down by
// GitHub Trust & Safety for realistic-looking synthetic CNICs. `applicant()`
// below produces a masked CNIC in that reserved range instead — the digits
// won't match the screenshot pixel-for-pixel, and that's intentional.
import type { CaseDetail } from '@/lib/types/case';
import { SBP_DBR_GUIDANCE_LIMIT, computeDbrRatio } from '@/lib/policy';
import { generateCashFlow, generateDailyBalance, facility } from '../generators';
import { applicant, FAIRNESS_EXCLUDED_ATTRIBUTES, consentRecord, standardAudit, standardChecklist, standardDocuments } from '../caseFactory';

const app = applicant('Ahmed Raza', 'case-00481-ahmed-raza', '1988-03-14', 'ahmed.raza@example.com');

const NET_INCOME_DECLARED = 150000;
const NET_INCOME_VERIFIED = 148250;
const EXISTING_LOAN = 20000;
const CARD_OBLIGATION = 15000; // 5% of Rs 300,000 combined card limits (one declared, one not)
const REQUESTED_AMOUNT = 1000000;
const REQUESTED_TENURE = 36;
const REQUESTED_INSTALMENT = 38190; // flat-rate figure from the mockup's own "Rate 22% p.a. [CONFIRM WITH BANK]" — not re-derived here, see lib/policy.ts's PLACEHOLDER_* precedent for why an unconfirmed rate isn't worth encoding as a reusable formula
const OFFER_AMOUNT = 625000;
const OFFER_TENURE = 36;
const OFFER_INSTALMENT = 23869;
const LONGER_TENURE_AMOUNT = 760000;
const LONGER_TENURE_MONTHS = 48;
const LONGER_TENURE_INSTALMENT = 23945;

const dbrAtRequested = {
  netIncomePKR: NET_INCOME_VERIFIED,
  existingInstalmentsPKR: EXISTING_LOAN,
  cardObligationPKR: CARD_OBLIGATION,
  rentPKR: 0,
  newInstalmentPKR: REQUESTED_INSTALMENT,
  dbrRatio: 0, // filled below — computeDbrRatio needs the object without dbrRatio, so this is patched immediately after construction rather than typed twice
};
dbrAtRequested.dbrRatio = computeDbrRatio(dbrAtRequested);

const dbrAtOffer = {
  netIncomePKR: NET_INCOME_VERIFIED,
  existingInstalmentsPKR: EXISTING_LOAN,
  cardObligationPKR: CARD_OBLIGATION,
  rentPKR: 0,
  newInstalmentPKR: OFFER_INSTALMENT,
  dbrRatio: 0,
};
dbrAtOffer.dbrRatio = computeDbrRatio(dbrAtOffer);

const netDisbursement = OFFER_AMOUNT - (OFFER_AMOUNT - 617750); // customer receives Rs 617,750 per the mockup — expressed as a subtraction so the fee implied by that figure stays visible rather than silently overwritten
const processingFeeAndFed = OFFER_AMOUNT - 617750;

export const ahmedRaza: CaseDetail = {
  id: 'APP-2026-00481',
  applicant: app,
  product: 'Personal Finance',
  segment: 'corporate',
  amountPKR: REQUESTED_AMOUNT,
  tenureMonths: REQUESTED_TENURE,
  pricing: 'Floating',
  status: 'referred',
  assignedTo: 'Aisha K.',
  createdAt: '2026-09-24T10:05:00+05:00',
  updatedAt: '2026-09-26T14:02:00+05:00',
  checklist: standardChecklist({
    applicationComplete: true,
    consentsGranted: { done: 2, total: 2 },
    bankDataReceived: true,
    bureauReceived: true,
    documentsVerified: { done: 4, total: 5 },
    recommendationReady: true,
    decisionRecorded: false,
  }),
  consents: [
    consentRecord('HBL', 'hbl', 'banking', 'granted', '2026-06-12T09:00:00+05:00', '2026-12-12T09:00:00+05:00'),
    consentRecord('Meezan Bank', 'meezan', 'banking', 'granted', '2026-06-12T09:05:00+05:00', '2026-12-12T09:05:00+05:00'),
    consentRecord('DataCheck Bureau', 'datacheck', 'bureau', 'granted', '2026-09-24T11:22:00+05:00'),
  ],
  bankData: {
    accounts: [
      { institutionName: 'HBL', accountType: 'Current', monthsOfHistory: 6, avgBalancePKR: 165000, avgMonthlyInflowPKR: NET_INCOME_VERIFIED, salaryDetected: true, consentStatus: 'granted', consentExpiresAt: '2026-12-12T09:00:00+05:00' },
      { institutionName: 'Meezan Bank', accountType: 'Savings', monthsOfHistory: 6, avgBalancePKR: 42000, avgMonthlyInflowPKR: 0, salaryDetected: false, consentStatus: 'granted', consentExpiresAt: '2026-12-12T09:05:00+05:00' },
    ],
    monthlyCashFlow: generateCashFlow('case-00481', NET_INCOME_VERIFIED, 118000, 6, 'ACME TEXTILES PVT LTD'),
    dailyBalance: generateDailyBalance('case-00481', 165000, 90),
    incomeSources: [{ source: 'Salary, ACME TEXTILES PVT LTD', frequency: 'Monthly', avgAmountPKR: NET_INCOME_VERIFIED, lastReceivedAt: '2026-09-01' }],
  },
  bureau: {
    openFacilitiesCount: 3,
    totalOutstandingPKR: 312400 + 200000 * 0.4 + 100000 * 0.4,
    worstDelinquency24m: 'None',
    enquiriesLast90d: 1,
    facilities: [
      facility({ lenderName: 'UBL', type: 'Personal loan', outstandingPKR: 312400, limitPKR: null, monthlyInstalmentPKR: EXISTING_LOAN, status: 'current' }),
      facility({ lenderName: 'HBL', type: 'Credit card', outstandingPKR: 80000, limitPKR: 200000, monthlyInstalmentPKR: null, status: 'current' }),
      // The undeclared card — the whole reason this case was referred rather than auto-approved. §12 is the application's declared-exposure section.
      facility({ lenderName: 'Meezan Bank', type: 'Credit card', outstandingPKR: 40000, limitPKR: 100000, monthlyInstalmentPKR: null, status: 'current' }),
    ],
  },
  documents: standardDocuments(),
  decision: {
    recommendation: 'refer',
    recommendedAmountPKR: OFFER_AMOUNT,
    tenureMonths: OFFER_TENURE,
    instalmentPKR: OFFER_INSTALMENT,
    netDisbursementPKR: 617750,
    processingFeePKR: processingFeeAndFed,
    fedPKR: 0,
    summary:
      'The requested amount breaks the 40% debt-burden limit, and the bureau shows a credit card the applicant did not declare. A smaller amount is affordable once the card is confirmed.',
    modelVersion: 'Credit model v1.3',
    policyVersion: 'v1.3',
    decidedAt: null,
    decidedBy: null,
    // Taken from the mockup's own annotation: the rate is assumed, not confirmed by the bank.
    rateNote: 'Rate 22% p.a. [CONFIRM WITH BANK]',
    policyChecks: [
      { rule: 'Debt burden at requested amount', source: 'SBP', applicantValue: '49.4%', limit: '≤ 40%', result: 'fail' },
      { rule: 'Debt burden at offer', source: 'SBP', applicantValue: '39.7%', limit: '≤ 40%', result: 'pass' },
      { rule: 'Tenure within limit', source: 'SBP', applicantValue: '36 months', limit: '≤ 48 months', result: 'pass' },
      { rule: 'No current overdue', source: 'DataCheck', applicantValue: 'None', limit: 'None', result: 'pass' },
      { rule: 'CNIC valid', source: 'NADRA', applicantValue: 'Valid to 2031', limit: 'Valid', result: 'pass' },
      { rule: 'Age at maturity', source: 'Bank policy', applicantValue: '41 years', limit: '[BANK LIMIT]', result: 'pass' },
    ],
    dbr: dbrAtRequested,
    dbrAtOffer,
    counterOffers: [
      { id: 'offer-recommended-36m', amountPKR: OFFER_AMOUNT, tenureMonths: OFFER_TENURE, instalmentPKR: OFFER_INSTALMENT, resultingDbr: dbrAtOffer.dbrRatio, recommended: true },
      { id: 'offer-longer-tenure-48m', amountPKR: LONGER_TENURE_AMOUNT, tenureMonths: LONGER_TENURE_MONTHS, instalmentPKR: LONGER_TENURE_INSTALMENT, resultingDbr: 0.398, recommended: false },
      { id: 'offer-as-requested-36m', amountPKR: REQUESTED_AMOUNT, tenureMonths: REQUESTED_TENURE, instalmentPKR: REQUESTED_INSTALMENT, resultingDbr: dbrAtRequested.dbrRatio, recommended: false },
    ],
    reasons: [
      { code: 'salary_credit_6m', label: 'Salary credited every month for 6 months', direction: 'helps', impact: 38, evidence: { detail: 'Salary credited every month for 6 months.', source: 'HBL ••4417' } },
      { code: 'no_late_payments_24m', label: 'No late payments in 24 months', direction: 'helps', impact: 31, evidence: { detail: 'No late payments in 24 months.', source: 'DataCheck' } },
      { code: 'salary_deduction_repayment', label: 'Repayment by salary deduction at source', direction: 'helps', impact: 18, evidence: { detail: 'Repayment by salary deduction at source.', source: 'Application §17' } },
      { code: 'card_utilisation', label: 'Card utilisation 68% across 2 cards', direction: 'hurts', impact: 12, evidence: { detail: 'Card utilisation 68% across 2 cards.', source: 'DataCheck' } },
      { code: 'debt_burden_high', label: 'Debt burden 49.4% at requested amount', direction: 'hurts', impact: 29, evidence: { detail: 'Debt burden 49.4% at requested amount.', source: 'Calculation' } },
      { code: 'undeclared_card', label: 'Credit card not declared on application', direction: 'hurts', impact: 34, evidence: { detail: 'Credit card not declared on application.', source: 'DataCheck vs §12' } },
    ],
    verifications: [
      { item: 'Net monthly income', declaredFormRef: '§11', declaredValue: `Rs ${NET_INCOME_DECLARED.toLocaleString()}`, verifiedValue: `Rs ${NET_INCOME_VERIFIED.toLocaleString()}`, source: 'HBL statement, 6 months', result: 'match', declaredNumeric: NET_INCOME_DECLARED, verifiedNumeric: NET_INCOME_VERIFIED },
      { item: 'Credit cards', declaredFormRef: '§12', declaredValue: '1 card', verifiedValue: '2 cards', source: 'DataCheck bureau', result: 'mismatch', declaredNumeric: 1, verifiedNumeric: 2, note: 'Meezan card, limit Rs 100,000, not declared in §12' },
      { item: 'Personal loans outstanding', declaredFormRef: '§12', declaredValue: 'Rs 310,000', verifiedValue: 'Rs 312,400', source: 'DataCheck bureau', result: 'match', declaredNumeric: 310000, verifiedNumeric: 312400 },
      { item: 'Employer', declaredFormRef: '§9', declaredValue: 'ACME Textiles', verifiedValue: 'Salary from ACME TEXTILES PVT LTD', source: 'HBL statement, 6 months', result: 'match' },
    ],
    exposureMatches: [
      { declaredLenderName: 'UBL', bureauLenderName: 'UBL', amountPKR: 312400, matched: true },
      { declaredLenderName: null, bureauLenderName: 'Meezan Bank', amountPKR: 100000, matched: false },
    ],
    scoreBand: { score: 668, min: 300, max: 900, band: 'refer', cutoffs: { declineMax: 559, referMax: 699 } },
    explanation: {
      en: 'The requested amount breaks the 40% debt-burden limit, and the bureau shows a credit card the applicant did not declare. A smaller amount is affordable once the card is confirmed.',
      ur: 'درخواست کردہ رقم 40 فیصد قرض کی حد سے تجاوز کرتی ہے، اور بیورو ایک ایسا کریڈٹ کارڈ ظاہر کرتا ہے جو درخواست دہندہ نے ظاہر نہیں کیا۔ کارڈ کی تصدیق ہونے کے بعد ایک کم رقم قابلِ برداشت ہے۔',
      source: 'generated',
    },
    excludedAttributes: FAIRNESS_EXCLUDED_ATTRIBUTES,
    decisionPath: [
      { category: 'data', label: 'Data', title: 'Consented data', resultLine: '4 sources, 6–24 months', status: 'success' },
      { category: 'check', label: 'Verification', title: 'Declared vs verified', resultLine: '1 undeclared credit card', status: 'warning' },
      { category: 'split', label: 'Split', title: 'SBP & bank policy', resultLine: 'DBR 49.4% at requested', status: 'danger' },
      { category: 'calc', label: 'Calculation', title: 'Affordability', resultLine: 'Max Rs 636k over 36 mo', status: 'success' },
      { category: 'model', label: 'Model', title: 'Credit model v1.3', resultLine: 'Score 668, refer band', status: 'warning' },
    ],
    // No pathStoppedAtIndex — this case runs the full path and lands on Refer
    // through the model node, unlike the Decline fixture which stops at Split.
    dataSources: [
      { name: 'HBL, current ••4417', coveragePeriod: '6 months', consentReceiptId: '7F3A-91C2', consentExpiresAt: '12 Dec 2026', authorityNote: 'Consent receipt 7F3A-91C2, expires 12 Dec 2026', used: true },
      { name: 'Meezan, savings ••0932', coveragePeriod: '6 months', consentReceiptId: '2C91-04AB', consentExpiresAt: '12 Dec 2026', authorityNote: 'Consent receipt 2C91-04AB, expires 12 Dec 2026', used: true },
      { name: 'DataCheck bureau', coveragePeriod: '24 months', authorityNote: 'Authorised by application declaration §19.4', used: true },
      { name: 'FBR tax status', coveragePeriod: '2025', authorityNote: 'Active filer, NTN verified', used: true },
      { name: 'Jazz telco', coveragePeriod: 'Not used', authorityNote: 'Not part of the personal finance policy', used: false },
    ],
    provenance: [
      { label: 'Policy', value: 'v1.3, published 20 Sep by R. Siddiqui' },
      { label: 'Model', value: 'Credit model v1.3' },
      { label: 'Decision record', value: 'G-00481-3F9A', mono: true },
    ],
    confidence: 'Medium',
  },
  audit: standardAudit({
    caseId: 'APP-2026-00481',
    createdAt: '2026-09-24T10:05:00+05:00',
    consents: [
      { institutionName: 'HBL', grantedAt: '2026-06-12T09:00:00+05:00' },
      { institutionName: 'Meezan Bank', grantedAt: '2026-06-12T09:05:00+05:00' },
      { institutionName: 'DataCheck Bureau', grantedAt: '2026-09-24T11:22:00+05:00' },
    ],
    modelRunAt: '2026-09-26T14:02:00+05:00',
    modelVersion: 'Credit model v1.3',
    inputHash: 'sha256:8f2a...c91e',
  }),
  degradedDomains: [],
};
