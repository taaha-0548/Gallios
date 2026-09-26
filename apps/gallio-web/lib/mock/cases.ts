// apps/gallio-web/lib/mock/cases.ts
//
// 12 mock CaseDetail fixtures (brief §10) covering: clean approve, refer for
// DBR with counter-offers, decline for eCIB overdue, undisclosed credit card,
// loan stacking, degraded bureau, self-employed, corporate salary-deduction,
// balance transfer, thin-file-but-approved, HNW large ticket, and an
// existing-relationship fast track. All instalment/DBR/counter-offer figures
// are computed with the same simple math used everywhere else in this
// redesign (instalment = amount / tenure, no markup/profit-rate schedule —
// see REDESIGN_NOTES.md "the real schedule of charges" open question) so
// every number here is internally consistent, even where it isn't a real
// ABL figure.
//
// The Ahmed Raza / APP-2026-00481 case below reproduces the brief's own
// worked example in §7.4 (segment, amounts, tenure, pricing, recommendation,
// assignee) as closely as arithmetic consistency allows — see its inline
// comment for the one place its numbers diverge from the brief's illustrative
// copy and why.

import type { CaseDetail, CaseSummary } from '@/lib/types/case';
import { SBP_DBR_GUIDANCE_LIMIT } from '@/lib/policy';
import { maskCnic, maskPhone, makeCnic, makePhone } from './identities';
import { generateCashFlow, generateDailyBalance, facility } from './generators';
import { MOCK_NOW } from './now';
import {
  FAIRNESS_EXCLUDED_ATTRIBUTES,
  RECOMMENDATION_SUMMARY,
  computeCounterOffers,
  consentRecord,
  standardAudit,
  standardChecklist,
  standardDocuments,
} from './caseFactory';

function applicant(name: string, seed: string, dob: string, email: string) {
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

// ── 1. Ahmed Raza — refer for debt burden, with counter-offers ──
// The brief's own worked example (§7.4 DecisionBanner + CaseHeader mocks).
// Kept identical: name, segment, requested Rs 1,000,000 / 36 months /
// Floating, recommendation Refer, DBR 45.5% (5.5 points above the 40% SBP
// limit), assigned to Aisha K. The brief's specific "Rs 785,000 / Rs 776,894"
// figures came from a fee/markup formula this codebase doesn't have (see
// REDESIGN_NOTES.md) — recomputed here from net income Rs 200,000 and
// existing obligations Rs 63,222, using this file's simple instalment math,
// so the counter-offer amounts are real arithmetic rather than copied
// numbers with no derivation behind them.
const ahmedRaza: CaseDetail = (() => {
  const app = applicant('Ahmed Raza', 'case-00481-ahmed-raza', '1988-03-14', 'ahmed.raza@example.com');
  const netIncome = 200000;
  const existingInstalments = 45000;
  const cardObligation = 18222;
  const requestedAmount = 1000000;
  const requestedTenure = 36;
  const newInstalment = Math.round(requestedAmount / requestedTenure);
  const dbrRatio = (existingInstalments + cardObligation + newInstalment) / netIncome;
  const counterOffers = computeCounterOffers(netIncome, existingInstalments + cardObligation, requestedAmount, [36, 48, 60], 48);
  const recommended = counterOffers.find((o) => o.recommended)!;
  const processingFee = Math.round(recommended.amountPKR * 0.01);
  const fed = Math.round(processingFee * 0.16);

  return {
    id: 'APP-2026-00481',
    applicant: app,
    product: 'Personal Finance',
    segment: 'corporate',
    amountPKR: requestedAmount,
    tenureMonths: requestedTenure,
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
      consentRecord('HBL', 'hbl', 'banking', 'granted', '2026-09-24T11:20:00+05:00'),
      consentRecord('DataCheck Bureau', 'datacheck', 'bureau', 'granted', '2026-09-24T11:22:00+05:00'),
    ],
    bankData: {
      accounts: [
        {
          institutionName: 'HBL',
          accountType: 'Current',
          monthsOfHistory: 72,
          avgBalancePKR: 145000,
          avgMonthlyInflowPKR: 205000,
          salaryDetected: true,
          consentStatus: 'granted',
          consentExpiresAt: null,
        },
      ],
      monthlyCashFlow: generateCashFlow('case-00481', 205000, 178000, 6, 'ACME Engineering (Pvt) Ltd'),
      dailyBalance: generateDailyBalance('case-00481', 145000, 90),
      incomeSources: [{ source: 'Salary — ACME Engineering (Pvt) Ltd', frequency: 'Monthly', avgAmountPKR: 200000, lastReceivedAt: '2026-09-01' }],
    },
    bureau: {
      openFacilitiesCount: 2,
      totalOutstandingPKR: 620000,
      worstDelinquency24m: 'None',
      enquiriesLast90d: 1,
      facilities: [
        facility({ lenderName: 'UBL', type: 'Auto loan', outstandingPKR: 540000, limitPKR: 900000, monthlyInstalmentPKR: 45000, status: 'current' }),
        facility({ lenderName: 'Meezan Bank', type: 'Credit card', outstandingPKR: 80000, limitPKR: 250000, monthlyInstalmentPKR: 18222, status: 'current' }),
      ],
    },
    documents: standardDocuments(),
    decision: {
      recommendation: 'approve_with_changes',
      recommendedAmountPKR: recommended.amountPKR,
      tenureMonths: recommended.tenureMonths,
      instalmentPKR: recommended.instalmentPKR,
      netDisbursementPKR: recommended.amountPKR - processingFee - fed,
      processingFeePKR: processingFee,
      fedPKR: fed,
      summary: 'Requested amount exceeds the 40% debt-burden limit; a lower amount or longer tenure is affordable.',
      modelVersion: 'Model v1.3',
      policyVersion: 'Policy 2026-09',
      decidedAt: null,
      decidedBy: null,
      policyChecks: [
        { rule: `Debt burden ≤ ${(SBP_DBR_GUIDANCE_LIMIT * 100).toFixed(0)}% (SBP guidance)`, source: 'SBP', applicantValue: `${(dbrRatio * 100).toFixed(1)}%`, limit: '40%', result: 'fail' },
        { rule: 'CNIC valid at application date', source: 'ABL policy', applicantValue: 'Valid', limit: 'Valid', result: 'pass' },
        { rule: 'Age at maturity within bank limit', source: 'ABL policy', applicantValue: '41 years at maturity', limit: '≤ 65 years', result: 'pass' },
        { rule: 'No current overdue in eCIB/DataCheck', source: 'ABL policy', applicantValue: 'None', limit: 'None', result: 'pass' },
      ],
      dbr: { netIncomePKR: netIncome, existingInstalmentsPKR: existingInstalments, cardObligationPKR: cardObligation, rentPKR: 0, newInstalmentPKR: newInstalment, dbrRatio },
      counterOffers,
      reasons: [
        { code: 'high_dti', label: 'Debt burden higher than typical', direction: 'hurts', impact: 3, evidence: { detail: `Total obligations Rs ${(existingInstalments + cardObligation + newInstalment).toLocaleString()} against net income Rs ${netIncome.toLocaleString()}.`, source: 'HBL statement, 6 months' } },
        { code: 'no_salary_credit_detected', label: 'Recurring salary credit verified', direction: 'helps', impact: 2, evidence: { detail: 'Rs 200,000 monthly salary credit detected consistently for 6 months.', source: 'HBL statement, 6 months' } },
        { code: 'thin_credit_file', label: 'Established credit history', direction: 'helps', impact: 1, evidence: { detail: '72 months of banking history, 2 existing facilities, no delinquency.', source: 'DataCheck Bureau' } },
      ],
      verifications: [
        { item: 'Net income', declaredFormRef: '§11', declaredValue: 'Rs 200,000', verifiedValue: 'Rs 200,000', source: 'HBL statement, 6 months', result: 'match', declaredNumeric: 200000, verifiedNumeric: 200000 },
        { item: 'Existing loans', declaredFormRef: '§12', declaredValue: '1 facility, Rs 540,000', verifiedValue: '1 facility, Rs 540,000', source: 'DataCheck Bureau', result: 'match', declaredNumeric: 540000, verifiedNumeric: 540000 },
        { item: 'Credit cards', declaredFormRef: '§12', declaredValue: '1 card, Rs 80,000 outstanding', verifiedValue: '1 card, Rs 80,000 outstanding', source: 'DataCheck Bureau', result: 'match', declaredNumeric: 80000, verifiedNumeric: 80000 },
      ],
      exposureMatches: [
        { declaredLenderName: 'UBL', bureauLenderName: 'UBL', amountPKR: 540000, matched: true },
        { declaredLenderName: 'Meezan Bank', bureauLenderName: 'Meezan Bank', amountPKR: 80000, matched: true },
      ],
      scoreBand: { score: 645, min: 300, max: 900, band: 'refer', cutoffs: { declineMax: 559, referMax: 699 } },
      explanation: {
        en: 'The applicant has a stable, verified salary and a clean repayment history, but the requested amount at the requested tenure pushes debt burden to 45.5% — above the 40% SBP guidance limit. A lower amount, or the same amount over a longer tenure, brings this within limit.',
        ur: 'درخواست دہندہ کی تنخواہ مستحقم اور تصدیق شدہ ہے اور ادائیگی کی تاریخ صاف ہے، لیکن درخواست کردہ رقم اور مدت پر قرض کا بوجھ 45.5 فیصد تک پہنچ جاتا ہے، جو 40 فیصد کی مقررہ حد سے زیادہ ہے۔ کم رقم یا طویل مدت اسے حد میں لے آتی ہے۔',
        source: 'generated',
      },
      excludedAttributes: FAIRNESS_EXCLUDED_ATTRIBUTES,
    },
    audit: standardAudit({
      caseId: 'APP-2026-00481',
      createdAt: '2026-09-24T10:05:00+05:00',
      consents: [
        { institutionName: 'HBL', grantedAt: '2026-09-24T11:20:00+05:00' },
        { institutionName: 'DataCheck Bureau', grantedAt: '2026-09-24T11:22:00+05:00' },
      ],
      modelRunAt: '2026-09-26T14:02:00+05:00',
      modelVersion: 'Model v1.3',
      inputHash: 'sha256:8f2a...c91e',
    }),
    degradedDomains: [],
  };
})();

// ── 2. Kashif Iqbal — clean approve ──
const kashifIqbal: CaseDetail = (() => {
  const app = applicant('Kashif Iqbal', 'case-00470-kashif', '1994-06-11', 'kashif.iqbal@example.com');
  const netIncome = 180000;
  const newInstalment = Math.round(600000 / 24);
  const dbrRatio = newInstalment / netIncome;
  return {
    id: 'APP-2026-00470',
    applicant: app,
    product: 'Personal Finance',
    segment: 'new_to_bank',
    amountPKR: 600000,
    tenureMonths: 24,
    pricing: 'Fixed',
    status: 'decided',
    assignedTo: 'Aisha K.',
    createdAt: '2026-09-18T09:30:00+05:00',
    updatedAt: '2026-09-19T16:40:00+05:00',
    checklist: standardChecklist({
      applicationComplete: true,
      consentsGranted: { done: 2, total: 2 },
      bankDataReceived: true,
      bureauReceived: true,
      documentsVerified: { done: 5, total: 5 },
      recommendationReady: true,
      decisionRecorded: true,
    }),
    consents: [
      consentRecord('Meezan Bank', 'meezan', 'banking', 'granted', '2026-09-18T10:10:00+05:00'),
      consentRecord('DataCheck Bureau', 'datacheck', 'bureau', 'granted', '2026-09-18T10:12:00+05:00'),
    ],
    bankData: {
      accounts: [{ institutionName: 'Meezan Bank', accountType: 'Current', monthsOfHistory: 48, avgBalancePKR: 210000, avgMonthlyInflowPKR: 185000, salaryDetected: true, consentStatus: 'granted', consentExpiresAt: null }],
      monthlyCashFlow: generateCashFlow('case-00470', 185000, 140000, 6, 'Systems Limited'),
      dailyBalance: generateDailyBalance('case-00470', 210000, 90),
      incomeSources: [{ source: 'Salary — Systems Limited', frequency: 'Monthly', avgAmountPKR: 180000, lastReceivedAt: '2026-09-01' }],
    },
    bureau: {
      openFacilitiesCount: 0,
      totalOutstandingPKR: 0,
      worstDelinquency24m: 'None',
      enquiriesLast90d: 0,
      facilities: [],
    },
    documents: standardDocuments({ employee_undertaking: { status: 'verified', uploadedBy: 'Applicant', uploadedAt: '2026-09-18T10:40:00+05:00' } }),
    decision: {
      recommendation: 'approve',
      recommendedAmountPKR: 600000,
      tenureMonths: 24,
      instalmentPKR: newInstalment,
      netDisbursementPKR: 600000 - Math.round(600000 * 0.01) - Math.round(Math.round(600000 * 0.01) * 0.16),
      processingFeePKR: Math.round(600000 * 0.01),
      fedPKR: Math.round(Math.round(600000 * 0.01) * 0.16),
      summary: 'Verified income comfortably covers the requested instalment with no existing debt.',
      modelVersion: 'Model v1.3',
      policyVersion: 'Policy 2026-09',
      decidedAt: '2026-09-19T16:40:00+05:00',
      decidedBy: 'Aisha K.',
      policyChecks: [
        { rule: `Debt burden ≤ ${(SBP_DBR_GUIDANCE_LIMIT * 100).toFixed(0)}% (SBP guidance)`, source: 'SBP', applicantValue: `${(dbrRatio * 100).toFixed(1)}%`, limit: '40%', result: 'pass' },
        { rule: 'CNIC valid at application date', source: 'ABL policy', applicantValue: 'Valid', limit: 'Valid', result: 'pass' },
        { rule: 'No current overdue in eCIB/DataCheck', source: 'ABL policy', applicantValue: 'No bureau record', limit: 'None', result: 'pass' },
      ],
      dbr: { netIncomePKR: netIncome, existingInstalmentsPKR: 0, cardObligationPKR: 0, rentPKR: 0, newInstalmentPKR: newInstalment, dbrRatio },
      counterOffers: [],
      reasons: [
        { code: 'no_salary_credit_detected', label: 'Recurring salary credit verified', direction: 'helps', impact: 2, evidence: { detail: 'Rs 180,000 monthly salary credit detected consistently for 6 months.', source: 'Meezan Bank statement, 6 months' } },
        { code: 'thin_credit_file', label: 'No adverse credit history', direction: 'helps', impact: 1, evidence: { detail: 'No open facilities and no bureau record — first formal credit relationship.', source: 'DataCheck Bureau' } },
      ],
      verifications: [
        { item: 'Net income', declaredFormRef: '§11', declaredValue: 'Rs 180,000', verifiedValue: 'Rs 180,000', source: 'Meezan Bank statement, 6 months', result: 'match', declaredNumeric: 180000, verifiedNumeric: 180000 },
        { item: 'Existing loans', declaredFormRef: '§12', declaredValue: 'None', verifiedValue: 'None', source: 'DataCheck Bureau', result: 'match' },
      ],
      exposureMatches: [],
      scoreBand: { score: 760, min: 300, max: 900, band: 'approve', cutoffs: { declineMax: 559, referMax: 699 } },
      explanation: {
        en: 'Verified salary comfortably covers the requested instalment with no existing debt obligations. Recommended for approval at the requested terms.',
        ur: 'تصدیق شدہ تنخواہ درخواست کردہ قسط کو باآسانی پورا کرتی ہے اور کوئی موجودہ قرض نہیں ہے۔ درخواست کردہ شرائط پر منظوری کی سفارش کی جاتی ہے۔',
        source: 'generated',
      },
      excludedAttributes: FAIRNESS_EXCLUDED_ATTRIBUTES,
    },
    audit: standardAudit({
      caseId: 'APP-2026-00470',
      createdAt: '2026-09-18T09:30:00+05:00',
      consents: [
        { institutionName: 'Meezan Bank', grantedAt: '2026-09-18T10:10:00+05:00' },
        { institutionName: 'DataCheck Bureau', grantedAt: '2026-09-18T10:12:00+05:00' },
      ],
      modelRunAt: '2026-09-18T11:00:00+05:00',
      modelVersion: 'Model v1.3',
      inputHash: 'sha256:2b71...a4d0',
      decidedAt: '2026-09-19T16:40:00+05:00',
      decidedBy: 'Aisha K.',
    }),
    degradedDomains: [],
  };
})();

// ── 3. Tariq Mahmood — decline, 90-day eCIB delinquency (hard stop) ──
const tariqMahmood: CaseDetail = (() => {
  const app = applicant('Tariq Mahmood', 'case-00455-tariq', '1985-11-02', 'tariq.mahmood@example.com');
  return {
    id: 'APP-2026-00455',
    applicant: app,
    product: 'Personal Finance',
    segment: 'new_to_bank',
    amountPKR: 450000,
    tenureMonths: 24,
    pricing: 'Fixed',
    status: 'decided',
    assignedTo: 'Aisha K.',
    createdAt: '2026-09-15T13:00:00+05:00',
    updatedAt: '2026-09-16T10:15:00+05:00',
    checklist: standardChecklist({
      applicationComplete: true,
      consentsGranted: { done: 2, total: 2 },
      bankDataReceived: true,
      bureauReceived: true,
      documentsVerified: { done: 5, total: 5 },
      recommendationReady: true,
      decisionRecorded: true,
    }),
    consents: [
      consentRecord('UBL', 'ubl', 'banking', 'granted', '2026-09-15T13:40:00+05:00'),
      consentRecord('DataCheck Bureau', 'datacheck', 'bureau', 'granted', '2026-09-15T13:42:00+05:00'),
    ],
    bankData: {
      accounts: [{ institutionName: 'UBL', accountType: 'Current', monthsOfHistory: 36, avgBalancePKR: 60000, avgMonthlyInflowPKR: 155000, salaryDetected: true, consentStatus: 'granted', consentExpiresAt: null }],
      monthlyCashFlow: generateCashFlow('case-00455', 155000, 148000, 6, 'Retail Solutions Pvt Ltd'),
      dailyBalance: generateDailyBalance('case-00455', 60000, 90),
      incomeSources: [{ source: 'Salary — Retail Solutions Pvt Ltd', frequency: 'Monthly', avgAmountPKR: 150000, lastReceivedAt: '2026-09-01' }],
    },
    bureau: {
      openFacilitiesCount: 2,
      totalOutstandingPKR: 380000,
      worstDelinquency24m: '90+ days',
      enquiriesLast90d: 3,
      facilities: [
        facility({ lenderName: 'Bank Alfalah', type: 'Personal loan', outstandingPKR: 280000, limitPKR: 350000, monthlyInstalmentPKR: 22000, status: 'default', paymentHistory24m: buildDelinquentHistory() }),
        facility({ lenderName: 'Standard Chartered', type: 'Credit card', outstandingPKR: 100000, limitPKR: 150000, monthlyInstalmentPKR: 8000, status: 'overdue' }),
      ],
    },
    documents: standardDocuments(),
    decision: {
      recommendation: 'decline',
      recommendedAmountPKR: 0,
      tenureMonths: 24,
      instalmentPKR: 0,
      netDisbursementPKR: 0,
      processingFeePKR: 0,
      fedPKR: 0,
      summary: RECOMMENDATION_SUMMARY.decline,
      modelVersion: 'Model v1.3',
      policyVersion: 'Policy 2026-09',
      decidedAt: '2026-09-16T10:15:00+05:00',
      decidedBy: 'Aisha K.',
      policyChecks: [
        { rule: 'No delinquency 90+ days in the last 24 months', source: 'ABL policy', applicantValue: '90+ days on Bank Alfalah personal loan', limit: 'None', result: 'fail' },
        { rule: 'No active default', source: 'ABL policy', applicantValue: 'Active default — Bank Alfalah', limit: 'None', result: 'fail' },
      ],
      dbr: { netIncomePKR: 150000, existingInstalmentsPKR: 22000, cardObligationPKR: 8000, rentPKR: 0, newInstalmentPKR: 18750, dbrRatio: (22000 + 8000 + 18750) / 150000 },
      counterOffers: [],
      reasons: [
        { code: 'active_default', label: 'Active default on record', direction: 'hurts', impact: 3, evidence: { detail: 'Bank Alfalah personal loan, Rs 280,000 outstanding, in default for 3 months.', source: 'DataCheck Bureau' } },
        { code: 'delinquency_90d', label: '90-day delinquency on record', direction: 'hurts', impact: 3, evidence: { detail: 'Payment more than 90 days late recorded in the last 24 months.', source: 'DataCheck Bureau' } },
      ],
      verifications: [
        { item: 'Existing loans', declaredFormRef: '§12', declaredValue: '1 facility, Rs 280,000', verifiedValue: '2 facilities, Rs 380,000 total', source: 'DataCheck Bureau', result: 'mismatch', declaredNumeric: 280000, verifiedNumeric: 380000 },
      ],
      exposureMatches: [
        { declaredLenderName: 'Bank Alfalah', bureauLenderName: 'Bank Alfalah', amountPKR: 280000, matched: true },
        { declaredLenderName: null, bureauLenderName: 'Standard Chartered', amountPKR: 100000, matched: false },
      ],
      scoreBand: { score: 410, min: 300, max: 900, band: 'decline', cutoffs: { declineMax: 559, referMax: 699 } },
      explanation: {
        en: 'The credit bureau reports an active default and a 90-day delinquency within the last 24 months on an existing personal loan. This is an automatic policy decline, independent of income or affordability.',
        ur: 'کریڈٹ بیورو رپورٹ کے مطابق موجودہ ذاتی قرض پر فعال ڈیفالٹ اور گزشتہ 24 ماہ میں 90 دن کی تاخیر درج ہے۔ یہ آمدنی سے قطع نظر ایک خودکار پالیسی مسترد ہے۔',
        source: 'generated',
      },
      excludedAttributes: FAIRNESS_EXCLUDED_ATTRIBUTES,
    },
    audit: standardAudit({
      caseId: 'APP-2026-00455',
      createdAt: '2026-09-15T13:00:00+05:00',
      consents: [
        { institutionName: 'UBL', grantedAt: '2026-09-15T13:40:00+05:00' },
        { institutionName: 'DataCheck Bureau', grantedAt: '2026-09-15T13:42:00+05:00' },
      ],
      modelRunAt: '2026-09-15T14:00:00+05:00',
      modelVersion: 'Model v1.3',
      inputHash: 'sha256:9c14...11ab',
      decidedAt: '2026-09-16T10:15:00+05:00',
      decidedBy: 'Aisha K.',
    }),
    degradedDomains: [],
  };
})();

function buildDelinquentHistory() {
  const h = new Array(24).fill('ontime') as ('ontime' | 'late' | 'default' | 'no_data')[];
  h[21] = 'late';
  h[22] = 'late';
  h[23] = 'default';
  return h;
}

// ── 4. Mariam Chaudhry — undisclosed credit card found in bureau ──
const mariamChaudhry: CaseDetail = (() => {
  const app = applicant('Mariam Chaudhry', 'case-00462-mariam', '1990-02-20', 'mariam.chaudhry@example.com');
  const netIncome = 210000;
  const newInstalment = Math.round(700000 / 36);
  const undisclosedCardInstalment = 12000;
  const dbrRatio = (newInstalment + undisclosedCardInstalment) / netIncome;
  return {
    id: 'APP-2026-00466',
    applicant: app,
    product: 'Personal Finance',
    segment: 'corporate',
    amountPKR: 700000,
    tenureMonths: 36,
    pricing: 'Floating',
    status: 'referred',
    assignedTo: null,
    createdAt: '2026-09-22T08:45:00+05:00',
    updatedAt: '2026-09-23T09:30:00+05:00',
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
      consentRecord('HBL', 'hbl', 'banking', 'granted', '2026-09-22T09:15:00+05:00'),
      consentRecord('DataCheck Bureau', 'datacheck', 'bureau', 'granted', '2026-09-22T09:16:00+05:00'),
    ],
    bankData: {
      accounts: [{ institutionName: 'HBL', accountType: 'Current', monthsOfHistory: 60, avgBalancePKR: 175000, avgMonthlyInflowPKR: 215000, salaryDetected: true, consentStatus: 'granted', consentExpiresAt: null }],
      monthlyCashFlow: generateCashFlow('case-00466', 215000, 190000, 6, 'Coastal Textiles Ltd'),
      dailyBalance: generateDailyBalance('case-00466', 175000, 90),
      incomeSources: [{ source: 'Salary — Coastal Textiles Ltd', frequency: 'Monthly', avgAmountPKR: 210000, lastReceivedAt: '2026-09-01' }],
    },
    bureau: {
      openFacilitiesCount: 1,
      totalOutstandingPKR: 145000,
      worstDelinquency24m: 'None',
      enquiriesLast90d: 1,
      facilities: [facility({ lenderName: 'Bank Alfalah', type: 'Credit card', outstandingPKR: 145000, limitPKR: 200000, monthlyInstalmentPKR: undisclosedCardInstalment, status: 'current' })],
    },
    documents: standardDocuments(),
    decision: {
      recommendation: 'refer',
      recommendedAmountPKR: 700000,
      tenureMonths: 36,
      instalmentPKR: newInstalment,
      netDisbursementPKR: 700000 - Math.round(700000 * 0.01) - Math.round(Math.round(700000 * 0.01) * 0.16),
      processingFeePKR: Math.round(700000 * 0.01),
      fedPKR: Math.round(Math.round(700000 * 0.01) * 0.16),
      summary: 'A credit card was found in the bureau report that was not declared on the application — referred for analyst review.',
      modelVersion: 'Model v1.3',
      policyVersion: 'Policy 2026-09',
      decidedAt: null,
      decidedBy: null,
      policyChecks: [
        { rule: `Debt burden ≤ ${(SBP_DBR_GUIDANCE_LIMIT * 100).toFixed(0)}% (SBP guidance)`, source: 'SBP', applicantValue: `${(dbrRatio * 100).toFixed(1)}%`, limit: '40%', result: 'pass' },
        { rule: 'All existing facilities declared', source: 'ABL policy', applicantValue: '1 undeclared facility found', limit: 'None', result: 'fail' },
      ],
      dbr: { netIncomePKR: netIncome, existingInstalmentsPKR: 0, cardObligationPKR: undisclosedCardInstalment, rentPKR: 0, newInstalmentPKR: newInstalment, dbrRatio },
      counterOffers: [],
      reasons: [
        { code: 'recommend_manual_review', label: 'System recommends manual review', direction: 'hurts', impact: 2, evidence: { detail: 'A Bank Alfalah credit card with Rs 145,000 outstanding was not declared in §12.', source: 'DataCheck Bureau' } },
        { code: 'no_salary_credit_detected', label: 'Recurring salary credit verified', direction: 'helps', impact: 2, evidence: { detail: 'Rs 210,000 monthly salary credit detected consistently for 6 months.', source: 'HBL statement, 6 months' } },
      ],
      verifications: [
        { item: 'Credit cards', declaredFormRef: '§12', declaredValue: 'None', verifiedValue: '1 card, Rs 145,000 outstanding', source: 'DataCheck Bureau', result: 'undisclosed', declaredNumeric: 0, verifiedNumeric: 145000 },
      ],
      exposureMatches: [{ declaredLenderName: null, bureauLenderName: 'Bank Alfalah', amountPKR: 145000, matched: false }],
      scoreBand: { score: 668, min: 300, max: 900, band: 'refer', cutoffs: { declineMax: 559, referMax: 699 } },
      explanation: {
        en: 'Income and repayment capacity are otherwise sound, but the bureau report shows a Bank Alfalah credit card that was not declared on the application. This needs analyst review before a decision is recorded.',
        ur: 'آمدنی اور ادائیگی کی صلاحیت بصورت دیگر مناسب ہے، لیکن بیورو رپورٹ میں بینک الفلاح کا ایک کریڈٹ کارڈ ظاہر ہوا ہے جو درخواست میں ظاہر نہیں کیا گیا۔ فیصلہ ریکارڈ کرنے سے پہلے تجزیہ کار کا جائزہ درکار ہے۔',
        source: 'generated',
      },
      excludedAttributes: FAIRNESS_EXCLUDED_ATTRIBUTES,
    },
    audit: standardAudit({
      caseId: 'APP-2026-00466',
      createdAt: '2026-09-22T08:45:00+05:00',
      consents: [
        { institutionName: 'HBL', grantedAt: '2026-09-22T09:15:00+05:00' },
        { institutionName: 'DataCheck Bureau', grantedAt: '2026-09-22T09:16:00+05:00' },
      ],
      modelRunAt: '2026-09-23T09:30:00+05:00',
      modelVersion: 'Model v1.3',
      inputHash: 'sha256:44dd...7f02',
    }),
    degradedDomains: [],
  };
})();

// ── 5. Omar Farooq — loan stacking (applications in process elsewhere) ──
const omarFarooq: CaseDetail = (() => {
  const app = applicant('Omar Farooq', 'case-00459-omar', '1992-09-08', 'omar.farooq@example.com');
  const netIncome = 165000;
  const newInstalment = Math.round(500000 / 24);
  return {
    id: 'APP-2026-00459',
    applicant: app,
    product: 'Personal Finance',
    segment: 'new_to_bank',
    amountPKR: 500000,
    tenureMonths: 24,
    pricing: 'Fixed',
    status: 'referred',
    assignedTo: 'Aisha K.',
    createdAt: '2026-09-20T12:00:00+05:00',
    updatedAt: '2026-09-21T15:20:00+05:00',
    checklist: standardChecklist({
      applicationComplete: true,
      consentsGranted: { done: 2, total: 2 },
      bankDataReceived: true,
      bureauReceived: true,
      documentsVerified: { done: 5, total: 5 },
      recommendationReady: true,
      decisionRecorded: false,
    }),
    consents: [
      consentRecord('JazzCash Wallet', 'jazzcash', 'banking', 'granted', '2026-09-20T12:40:00+05:00'),
      consentRecord('DataCheck Bureau', 'datacheck', 'bureau', 'granted', '2026-09-20T12:42:00+05:00'),
    ],
    bankData: {
      accounts: [{ institutionName: 'JazzCash Wallet', accountType: 'Wallet', monthsOfHistory: 30, avgBalancePKR: 40000, avgMonthlyInflowPKR: 168000, salaryDetected: true, consentStatus: 'granted', consentExpiresAt: null }],
      monthlyCashFlow: generateCashFlow('case-00459', 168000, 150000, 6, 'Metro Logistics'),
      dailyBalance: generateDailyBalance('case-00459', 40000, 90),
      incomeSources: [{ source: 'Salary — Metro Logistics', frequency: 'Monthly', avgAmountPKR: 165000, lastReceivedAt: '2026-09-01' }],
    },
    bureau: {
      openFacilitiesCount: 0,
      totalOutstandingPKR: 0,
      worstDelinquency24m: 'None',
      enquiriesLast90d: 5,
      facilities: [],
    },
    documents: standardDocuments(),
    decision: {
      recommendation: 'refer',
      recommendedAmountPKR: 500000,
      tenureMonths: 24,
      instalmentPKR: newInstalment,
      netDisbursementPKR: 500000 - Math.round(500000 * 0.01) - Math.round(Math.round(500000 * 0.01) * 0.16),
      processingFeePKR: Math.round(500000 * 0.01),
      fedPKR: Math.round(Math.round(500000 * 0.01) * 0.16),
      summary: 'Five credit enquiries in the last 90 days suggest applications in process at other lenders — referred to confirm total exposure before disbursing.',
      modelVersion: 'Model v1.3',
      policyVersion: 'Policy 2026-09',
      decidedAt: null,
      decidedBy: null,
      policyChecks: [
        { rule: `Debt burden ≤ ${(SBP_DBR_GUIDANCE_LIMIT * 100).toFixed(0)}% (SBP guidance)`, source: 'SBP', applicantValue: `${((newInstalment / netIncome) * 100).toFixed(1)}%`, limit: '40%', result: 'pass' },
        { rule: 'No more than 2 credit enquiries in 90 days', source: 'ABL policy', applicantValue: '5 enquiries', limit: '2', result: 'fail' },
      ],
      dbr: { netIncomePKR: netIncome, existingInstalmentsPKR: 0, cardObligationPKR: 0, rentPKR: 0, newInstalmentPKR: newInstalment, dbrRatio: newInstalment / netIncome },
      counterOffers: [],
      reasons: [
        { code: 'recommend_manual_review', label: 'System recommends manual review', direction: 'hurts', impact: 3, evidence: { detail: '5 credit bureau enquiries in the last 90 days, consistent with applications in process at multiple lenders.', source: 'DataCheck Bureau' } },
        { code: 'no_salary_credit_detected', label: 'Recurring salary credit verified', direction: 'helps', impact: 1, evidence: { detail: 'Rs 165,000 monthly salary credit detected consistently for 6 months.', source: 'JazzCash Wallet, 6 months' } },
      ],
      verifications: [
        { item: 'Applications in process elsewhere', declaredFormRef: '§12', declaredValue: 'None', verifiedValue: '5 enquiries in 90 days', source: 'DataCheck Bureau', result: 'undisclosed' },
      ],
      exposureMatches: [],
      scoreBand: { score: 630, min: 300, max: 900, band: 'refer', cutoffs: { declineMax: 559, referMax: 699 } },
      explanation: {
        en: 'Income is verified and no existing debt shows on the bureau, but 5 credit enquiries in the last 90 days indicate the applicant may be seeking credit from several lenders at once. Referred so total exposure can be confirmed before this facility is disbursed.',
        ur: 'آمدنی کی تصدیق ہو چکی ہے اور بیورو پر کوئی موجودہ قرض ظاہر نہیں ہوتا، لیکن گزشتہ 90 دنوں میں 5 کریڈٹ انکوائریاں ظاہر کرتی ہیں کہ درخواست دہندہ بیک وقت کئی اداروں سے قرض کے لیے رابطے میں ہو سکتا ہے۔ رقم جاری کرنے سے پہلے مجموعی نمائش کی تصدیق کے لیے بھیجا گیا۔',
        source: 'generated',
      },
      excludedAttributes: FAIRNESS_EXCLUDED_ATTRIBUTES,
    },
    audit: standardAudit({
      caseId: 'APP-2026-00459',
      createdAt: '2026-09-20T12:00:00+05:00',
      consents: [
        { institutionName: 'JazzCash Wallet', grantedAt: '2026-09-20T12:40:00+05:00' },
        { institutionName: 'DataCheck Bureau', grantedAt: '2026-09-20T12:42:00+05:00' },
      ],
      modelRunAt: '2026-09-21T15:20:00+05:00',
      modelVersion: 'Model v1.3',
      inputHash: 'sha256:6a90...3dc1',
    }),
    degradedDomains: [],
  };
})();

// ── 6. Sana Baig — degraded bureau (source unavailable, referred not declined) ──
const sanaBaig: CaseDetail = (() => {
  const app = applicant('Sana Baig', 'case-00477-sana', '1996-01-25', 'sana.baig@example.com');
  const netIncome = 175000;
  const newInstalment = Math.round(400000 / 24);
  return {
    id: 'APP-2026-00477',
    applicant: app,
    product: 'Personal Finance',
    segment: 'cross_sell',
    amountPKR: 400000,
    tenureMonths: 24,
    pricing: 'Fixed',
    status: 'referred',
    assignedTo: null,
    createdAt: '2026-09-25T09:00:00+05:00',
    updatedAt: '2026-09-25T10:15:00+05:00',
    checklist: standardChecklist({
      applicationComplete: true,
      consentsGranted: { done: 2, total: 2 },
      bankDataReceived: true,
      bureauReceived: false,
      documentsVerified: { done: 5, total: 5 },
      recommendationReady: true,
      decisionRecorded: false,
    }),
    consents: [
      consentRecord('HBL', 'hbl', 'banking', 'granted', '2026-09-25T09:30:00+05:00'),
      consentRecord('DataCheck Bureau', 'datacheck', 'bureau', 'pending', null, '2026-09-27T09:30:00+05:00'),
    ],
    bankData: {
      accounts: [{ institutionName: 'HBL', accountType: 'Current', monthsOfHistory: 40, avgBalancePKR: 90000, avgMonthlyInflowPKR: 178000, salaryDetected: true, consentStatus: 'granted', consentExpiresAt: null }],
      monthlyCashFlow: generateCashFlow('case-00477', 178000, 155000, 6, 'Bright Star Traders'),
      dailyBalance: generateDailyBalance('case-00477', 90000, 90),
      incomeSources: [{ source: 'Salary — Bright Star Traders', frequency: 'Monthly', avgAmountPKR: 175000, lastReceivedAt: '2026-09-01' }],
    },
    bureau: null,
    documents: standardDocuments(),
    decision: {
      recommendation: 'refer',
      recommendedAmountPKR: 400000,
      tenureMonths: 24,
      instalmentPKR: newInstalment,
      netDisbursementPKR: 400000 - Math.round(400000 * 0.01) - Math.round(Math.round(400000 * 0.01) * 0.16),
      processingFeePKR: Math.round(400000 * 0.01),
      fedPKR: Math.round(Math.round(400000 * 0.01) * 0.16),
      summary: 'The bureau report could not be retrieved from DataCheck. The system referred this case instead of deciding automatically.',
      modelVersion: 'Model v1.3',
      policyVersion: 'Policy 2026-09',
      decidedAt: null,
      decidedBy: null,
      policyChecks: [
        { rule: `Debt burden ≤ ${(SBP_DBR_GUIDANCE_LIMIT * 100).toFixed(0)}% (SBP guidance)`, source: 'SBP', applicantValue: `${((newInstalment / netIncome) * 100).toFixed(1)}%`, limit: '40%', result: 'pass' },
        { rule: 'No current overdue in eCIB/DataCheck', source: 'SBP', applicantValue: 'Not available', limit: 'None', result: 'not_applicable' },
      ],
      dbr: { netIncomePKR: netIncome, existingInstalmentsPKR: 0, cardObligationPKR: 0, rentPKR: 0, newInstalmentPKR: newInstalment, dbrRatio: newInstalment / netIncome },
      counterOffers: [],
      reasons: [
        { code: 'bureau_data_unavailable', label: 'Bureau report unavailable', direction: 'hurts', impact: 2, evidence: { detail: 'DataCheck Bureau consent is still pending — the report could not be retrieved in time for automatic scoring.', source: 'DataCheck Bureau' } },
        { code: 'no_salary_credit_detected', label: 'Recurring salary credit verified', direction: 'helps', impact: 1, evidence: { detail: 'Rs 175,000 monthly salary credit detected consistently for 6 months.', source: 'HBL statement, 6 months' } },
      ],
      verifications: [
        { item: 'Existing loans', declaredFormRef: '§12', declaredValue: 'None', verifiedValue: 'Not available', source: 'DataCheck Bureau', result: 'undisclosed' },
      ],
      exposureMatches: [],
      scoreBand: { score: 620, min: 300, max: 900, band: 'refer', cutoffs: { declineMax: 559, referMax: 699 } },
      explanation: {
        en: 'Bank data is verified and supports the requested amount, but the bureau report is unavailable — the consent request to DataCheck is still pending. The system cannot confirm existing exposure automatically, so this case is referred rather than auto-decided.',
        ur: 'بینک ڈیٹا کی تصدیق ہو چکی ہے اور درخواست کردہ رقم کی حمایت کرتا ہے، لیکن بیورو رپورٹ دستیاب نہیں ہے — ڈیٹا چیک کو دی گئی رضامندی کی درخواست ابھی زیر التوا ہے۔ نظام خودکار طور پر موجودہ نمائش کی تصدیق نہیں کر سکتا، اس لیے یہ کیس خودکار فیصلے کے بجائے بھیجا گیا ہے۔',
        source: 'generated',
      },
      excludedAttributes: FAIRNESS_EXCLUDED_ATTRIBUTES,
    },
    audit: standardAudit({
      caseId: 'APP-2026-00477',
      createdAt: '2026-09-25T09:00:00+05:00',
      consents: [{ institutionName: 'HBL', grantedAt: '2026-09-25T09:30:00+05:00' }],
      modelRunAt: '2026-09-25T10:15:00+05:00',
      modelVersion: 'Model v1.3',
      inputHash: 'sha256:1177...b8e4',
    }),
    degradedDomains: ['bureau'],
  };
})();

// ── 7. Hina Malik — self-employed applicant ──
const hinaMalik: CaseDetail = (() => {
  const app = applicant('Hina Malik', 'case-00450-hina', '1982-07-19', 'hina.malik@example.com');
  const netIncome = 260000;
  const newInstalment = Math.round(900000 / 36);
  return {
    id: 'APP-2026-00450',
    applicant: app,
    product: 'Personal Finance',
    segment: 'hnw',
    amountPKR: 900000,
    tenureMonths: 36,
    pricing: 'Floating',
    status: 'decided',
    assignedTo: 'Aisha K.',
    createdAt: '2026-09-10T11:00:00+05:00',
    updatedAt: '2026-09-12T09:45:00+05:00',
    checklist: standardChecklist({
      applicationComplete: true,
      consentsGranted: { done: 2, total: 2 },
      bankDataReceived: true,
      bureauReceived: true,
      documentsVerified: { done: 5, total: 5 },
      recommendationReady: true,
      decisionRecorded: true,
    }),
    consents: [
      consentRecord('MCB Bank', 'mcb', 'banking', 'granted', '2026-09-10T11:30:00+05:00'),
      consentRecord('DataCheck Bureau', 'datacheck', 'bureau', 'granted', '2026-09-10T11:32:00+05:00'),
    ],
    bankData: {
      accounts: [{ institutionName: 'MCB Bank', accountType: 'Business current', monthsOfHistory: 84, avgBalancePKR: 420000, avgMonthlyInflowPKR: 620000, salaryDetected: false, consentStatus: 'granted', consentExpiresAt: null }],
      monthlyCashFlow: generateCashFlow('case-00450', 620000, 380000, 6),
      dailyBalance: generateDailyBalance('case-00450', 420000, 90),
      incomeSources: [{ source: 'Business revenue — Malik Design Studio', frequency: 'Monthly', avgAmountPKR: 260000, lastReceivedAt: '2026-09-01' }],
    },
    bureau: {
      openFacilitiesCount: 1,
      totalOutstandingPKR: 200000,
      worstDelinquency24m: 'None',
      enquiriesLast90d: 0,
      facilities: [facility({ lenderName: 'MCB Bank', type: 'Business overdraft', outstandingPKR: 200000, limitPKR: 500000, secured: true, status: 'current' })],
    },
    documents: standardDocuments(),
    decision: {
      recommendation: 'approve',
      recommendedAmountPKR: 900000,
      tenureMonths: 36,
      instalmentPKR: newInstalment,
      netDisbursementPKR: 900000 - Math.round(900000 * 0.01) - Math.round(Math.round(900000 * 0.01) * 0.16),
      processingFeePKR: Math.round(900000 * 0.01),
      fedPKR: Math.round(Math.round(900000 * 0.01) * 0.16),
      summary: 'Business income is well-documented and comfortably covers the requested instalment.',
      modelVersion: 'Model v1.3',
      policyVersion: 'Policy 2026-09',
      decidedAt: '2026-09-12T09:45:00+05:00',
      decidedBy: 'Aisha K.',
      policyChecks: [
        { rule: `Debt burden ≤ ${(SBP_DBR_GUIDANCE_LIMIT * 100).toFixed(0)}% (SBP guidance)`, source: 'SBP', applicantValue: `${((newInstalment / netIncome) * 100).toFixed(1)}%`, limit: '40%', result: 'pass' },
        { rule: 'Minimum net income', source: 'ABL policy', applicantValue: 'Rs 260,000', limit: 'Rs 50,000', result: 'pass' },
      ],
      dbr: { netIncomePKR: netIncome, existingInstalmentsPKR: 0, cardObligationPKR: 0, rentPKR: 0, newInstalmentPKR: newInstalment, dbrRatio: newInstalment / netIncome },
      counterOffers: [],
      reasons: [
        { code: 'declared_income_below_bank_estimate', label: 'Declared income lower than bank records', direction: 'helps', impact: 1, evidence: { detail: 'Declared Rs 250,000; bank-verified average is Rs 260,000 — a conservative declaration.', source: 'MCB Bank statement, 6 months' } },
        { code: 'no_salary_credit_detected', label: 'Consistent business revenue verified', direction: 'helps', impact: 2, evidence: { detail: '84 months of business account history with stable average monthly inflow of Rs 620,000.', source: 'MCB Bank statement, 6 months' } },
      ],
      verifications: [
        { item: 'Net income', declaredFormRef: '§11', declaredValue: 'Rs 250,000', verifiedValue: 'Rs 260,000', source: 'MCB Bank statement, 6 months', result: 'mismatch_within_tolerance', declaredNumeric: 250000, verifiedNumeric: 260000 },
        { item: 'Employer', declaredFormRef: '§8', declaredValue: 'Self-employed — Malik Design Studio', verifiedValue: 'Consistent with business account activity', source: 'MCB Bank statement, 6 months', result: 'match' },
      ],
      exposureMatches: [{ declaredLenderName: 'MCB Bank', bureauLenderName: 'MCB Bank', amountPKR: 200000, matched: true }],
      scoreBand: { score: 745, min: 300, max: 900, band: 'approve', cutoffs: { declineMax: 559, referMax: 699 } },
      explanation: {
        en: 'The applicant is self-employed with 84 months of business banking history showing stable, verifiable revenue well above the declared figure. The requested instalment is a small share of income. Recommended for approval.',
        ur: 'درخواست دہندہ خود روزگار ہیں اور کاروباری بینکنگ کی 84 ماہ کی تاریخ مستحکم اور قابل تصدیق آمدنی ظاہر کرتی ہے جو اعلان کردہ رقم سے زیادہ ہے۔ درخواست کردہ قسط آمدنی کا ایک چھوٹا حصہ ہے۔ منظوری کی سفارش کی جاتی ہے۔',
        source: 'generated',
      },
      excludedAttributes: FAIRNESS_EXCLUDED_ATTRIBUTES,
    },
    audit: standardAudit({
      caseId: 'APP-2026-00450',
      createdAt: '2026-09-10T11:00:00+05:00',
      consents: [
        { institutionName: 'MCB Bank', grantedAt: '2026-09-10T11:30:00+05:00' },
        { institutionName: 'DataCheck Bureau', grantedAt: '2026-09-10T11:32:00+05:00' },
      ],
      modelRunAt: '2026-09-11T09:00:00+05:00',
      modelVersion: 'Model v1.3',
      inputHash: 'sha256:5522...90fa',
      decidedAt: '2026-09-12T09:45:00+05:00',
      decidedBy: 'Aisha K.',
    }),
    degradedDomains: [],
  };
})();

// ── 8. Bilal Hussain — corporate segment, salary-deduction repayment ──
const bilalHussain: CaseDetail = (() => {
  const app = applicant('Bilal Hussain', 'case-00468-bilal', '1991-04-05', 'bilal.hussain@example.com');
  const netIncome = 195000;
  const newInstalment = Math.round(650000 / 30);
  return {
    id: 'APP-2026-00468',
    applicant: app,
    product: 'Personal Finance',
    segment: 'corporate',
    amountPKR: 650000,
    tenureMonths: 30,
    pricing: 'Fixed',
    status: 'awaiting_consent',
    assignedTo: null,
    createdAt: '2026-09-25T14:20:00+05:00',
    updatedAt: '2026-09-25T14:20:00+05:00',
    checklist: standardChecklist({
      applicationComplete: true,
      consentsGranted: { done: 0, total: 1 },
      bankDataReceived: false,
      bureauReceived: false,
      documentsVerified: { done: 3, total: 5 },
      recommendationReady: false,
      decisionRecorded: false,
      blockedConsentReason: 'HBL consent pending, requested 1h ago',
    }),
    consents: [consentRecord('HBL', 'hbl', 'banking', 'pending', null, '2026-09-27T14:20:00+05:00')],
    bankData: null,
    bureau: null,
    documents: standardDocuments({ direct_debit: { status: 'missing' } }),
    decision: null,
    audit: standardAudit({
      caseId: 'APP-2026-00468',
      createdAt: '2026-09-25T14:20:00+05:00',
      consents: [],
      modelRunAt: '2026-09-25T14:20:00+05:00',
      modelVersion: 'Model v1.3',
      inputHash: 'sha256:pending',
    }).filter((e) => e.type !== 'model_run' && e.type !== 'recommendation_produced'),
    degradedDomains: [],
  };
})();

// ── 9. Zara Khan — balance transfer from another bank ──
const zaraKhan: CaseDetail = (() => {
  const app = applicant('Zara Khan', 'case-00472-zara', '1989-12-30', 'zara.khan@example.com');
  const netIncome = 230000;
  const transferInAmount = 350000;
  const newInstalment = Math.round(800000 / 36);
  const transferredInstalment = 20000;
  const dbrRatio = (newInstalment) / netIncome; // old facility is being retired by the transfer, not stacked
  return {
    id: 'APP-2026-00473',
    applicant: app,
    product: 'Personal Finance',
    segment: 'cross_sell',
    amountPKR: 800000,
    tenureMonths: 36,
    pricing: 'Floating',
    status: 'referred',
    assignedTo: 'Aisha K.',
    createdAt: '2026-09-23T10:00:00+05:00',
    updatedAt: '2026-09-24T11:10:00+05:00',
    checklist: standardChecklist({
      applicationComplete: true,
      consentsGranted: { done: 2, total: 2 },
      bankDataReceived: true,
      bureauReceived: true,
      documentsVerified: { done: 5, total: 5 },
      recommendationReady: true,
      decisionRecorded: false,
    }),
    consents: [
      consentRecord('UBL', 'ubl', 'banking', 'granted', '2026-09-23T10:30:00+05:00'),
      consentRecord('DataCheck Bureau', 'datacheck', 'bureau', 'granted', '2026-09-23T10:32:00+05:00'),
    ],
    bankData: {
      accounts: [{ institutionName: 'UBL', accountType: 'Current', monthsOfHistory: 54, avgBalancePKR: 130000, avgMonthlyInflowPKR: 235000, salaryDetected: true, consentStatus: 'granted', consentExpiresAt: null }],
      monthlyCashFlow: generateCashFlow('case-00473', 235000, 205000, 6, 'Horizon Pharma'),
      dailyBalance: generateDailyBalance('case-00473', 130000, 90),
      incomeSources: [{ source: 'Salary — Horizon Pharma', frequency: 'Monthly', avgAmountPKR: 230000, lastReceivedAt: '2026-09-01' }],
    },
    bureau: {
      openFacilitiesCount: 1,
      totalOutstandingPKR: transferInAmount,
      worstDelinquency24m: 'None',
      enquiriesLast90d: 1,
      facilities: [facility({ lenderName: 'MCB Bank', type: 'Personal loan (to be transferred)', outstandingPKR: transferInAmount, limitPKR: 400000, monthlyInstalmentPKR: transferredInstalment, status: 'current' })],
    },
    documents: standardDocuments(),
    decision: {
      recommendation: 'refer',
      recommendedAmountPKR: 800000,
      tenureMonths: 36,
      instalmentPKR: newInstalment,
      netDisbursementPKR: 800000 - transferInAmount - Math.round(800000 * 0.01) - Math.round(Math.round(800000 * 0.01) * 0.16),
      processingFeePKR: Math.round(800000 * 0.01),
      fedPKR: Math.round(Math.round(800000 * 0.01) * 0.16),
      summary: 'Rs 350,000 of the requested amount settles an existing MCB Bank loan by balance transfer — referred to confirm the settlement letter before disbursing.',
      modelVersion: 'Model v1.3',
      policyVersion: 'Policy 2026-09',
      decidedAt: null,
      decidedBy: null,
      policyChecks: [
        { rule: `Debt burden ≤ ${(SBP_DBR_GUIDANCE_LIMIT * 100).toFixed(0)}% (SBP guidance, post-transfer)`, source: 'SBP', applicantValue: `${(dbrRatio * 100).toFixed(1)}%`, limit: '40%', result: 'pass' },
        { rule: 'Balance-transfer settlement letter received', source: 'ABL policy', applicantValue: 'Not yet received', limit: 'Required', result: 'fail' },
      ],
      dbr: { netIncomePKR: netIncome, existingInstalmentsPKR: 0, cardObligationPKR: 0, rentPKR: 0, newInstalmentPKR: newInstalment, dbrRatio },
      counterOffers: [],
      reasons: [
        { code: 'recommend_manual_review_partial_data', label: 'System recommends manual review — partial data available', direction: 'hurts', impact: 1, evidence: { detail: 'Balance-transfer settlement letter from MCB Bank has not yet been received.', source: 'Applicant-submitted documents' } },
        { code: 'no_salary_credit_detected', label: 'Recurring salary credit verified', direction: 'helps', impact: 2, evidence: { detail: 'Rs 230,000 monthly salary credit detected consistently for 6 months.', source: 'UBL statement, 6 months' } },
      ],
      verifications: [
        { item: 'Existing loans', declaredFormRef: '§14', declaredValue: 'MCB Bank, Rs 350,000 (balance transfer)', verifiedValue: 'MCB Bank, Rs 350,000', source: 'DataCheck Bureau', result: 'match', declaredNumeric: 350000, verifiedNumeric: 350000 },
      ],
      exposureMatches: [{ declaredLenderName: 'MCB Bank', bureauLenderName: 'MCB Bank', amountPKR: transferInAmount, matched: true }],
      scoreBand: { score: 690, min: 300, max: 900, band: 'refer', cutoffs: { declineMax: 559, referMax: 699 } },
      explanation: {
        en: 'This application includes a balance transfer: Rs 350,000 of the disbursed amount settles an existing MCB Bank loan directly, reducing the applicant’s post-transfer debt burden to a healthy level. Referred only because the settlement letter confirming the payoff amount has not yet been received.',
        ur: 'اس درخواست میں بیلنس ٹرانسفر شامل ہے: جاری کردہ رقم میں سے 350,000 روپے براہ راست ایم سی بی بینک کے موجودہ قرض کی ادائیگی کے لیے استعمال ہوں گے، جس سے ٹرانسفر کے بعد قرض کا بوجھ ایک بہتر سطح پر آ جائے گا۔ صرف اس لیے بھیجا گیا ہے کہ ادائیگی کی رقم کی تصدیق کرنے والا خط ابھی موصول نہیں ہوا۔',
        source: 'generated',
      },
      excludedAttributes: FAIRNESS_EXCLUDED_ATTRIBUTES,
    },
    audit: standardAudit({
      caseId: 'APP-2026-00473',
      createdAt: '2026-09-23T10:00:00+05:00',
      consents: [
        { institutionName: 'UBL', grantedAt: '2026-09-23T10:30:00+05:00' },
        { institutionName: 'DataCheck Bureau', grantedAt: '2026-09-23T10:32:00+05:00' },
      ],
      modelRunAt: '2026-09-24T11:10:00+05:00',
      modelVersion: 'Model v1.3',
      inputHash: 'sha256:d031...6c88',
    }),
    degradedDomains: [],
  };
})();

// ── 10. Saad Aziz — thin credit file, young professional, still approved ──
const saadAziz: CaseDetail = (() => {
  const app = applicant('Saad Aziz', 'case-00479-saad', '1999-05-17', 'saad.aziz@example.com');
  const netIncome = 140000;
  const newInstalment = Math.round(350000 / 18);
  return {
    id: 'APP-2026-00479',
    applicant: app,
    product: 'Personal Finance',
    segment: 'new_to_bank',
    amountPKR: 350000,
    tenureMonths: 18,
    pricing: 'Fixed',
    status: 'decided',
    assignedTo: 'Aisha K.',
    createdAt: '2026-09-19T15:00:00+05:00',
    updatedAt: '2026-09-20T09:00:00+05:00',
    checklist: standardChecklist({
      applicationComplete: true,
      consentsGranted: { done: 2, total: 2 },
      bankDataReceived: true,
      bureauReceived: true,
      documentsVerified: { done: 5, total: 5 },
      recommendationReady: true,
      decisionRecorded: true,
    }),
    consents: [
      consentRecord('NayaPay', 'nayapay', 'banking', 'granted', '2026-09-19T15:30:00+05:00'),
      consentRecord('DataCheck Bureau', 'datacheck', 'bureau', 'granted', '2026-09-19T15:32:00+05:00'),
    ],
    bankData: {
      accounts: [{ institutionName: 'NayaPay', accountType: 'Wallet', monthsOfHistory: 14, avgBalancePKR: 35000, avgMonthlyInflowPKR: 142000, salaryDetected: true, consentStatus: 'granted', consentExpiresAt: null }],
      monthlyCashFlow: generateCashFlow('case-00479', 142000, 120000, 6, 'Nimbus Software'),
      dailyBalance: generateDailyBalance('case-00479', 35000, 90),
      incomeSources: [{ source: 'Salary — Nimbus Software', frequency: 'Monthly', avgAmountPKR: 140000, lastReceivedAt: '2026-09-01' }],
    },
    bureau: { openFacilitiesCount: 0, totalOutstandingPKR: 0, worstDelinquency24m: 'None', enquiriesLast90d: 0, facilities: [] },
    documents: standardDocuments(),
    decision: {
      recommendation: 'approve',
      recommendedAmountPKR: 350000,
      tenureMonths: 18,
      instalmentPKR: newInstalment,
      netDisbursementPKR: 350000 - Math.round(350000 * 0.01) - Math.round(Math.round(350000 * 0.01) * 0.16),
      processingFeePKR: Math.round(350000 * 0.01),
      fedPKR: Math.round(Math.round(350000 * 0.01) * 0.16),
      summary: 'Limited credit history, but verified bank data shows income comfortably covers the requested instalment.',
      modelVersion: 'Model v1.3',
      policyVersion: 'Policy 2026-09',
      decidedAt: '2026-09-20T09:00:00+05:00',
      decidedBy: 'Aisha K.',
      policyChecks: [
        { rule: `Debt burden ≤ ${(SBP_DBR_GUIDANCE_LIMIT * 100).toFixed(0)}% (SBP guidance)`, source: 'SBP', applicantValue: `${((newInstalment / netIncome) * 100).toFixed(1)}%`, limit: '40%', result: 'pass' },
        { rule: 'Minimum net income', source: 'ABL policy', applicantValue: 'Rs 140,000', limit: 'Rs 50,000', result: 'pass' },
      ],
      dbr: { netIncomePKR: netIncome, existingInstalmentsPKR: 0, cardObligationPKR: 0, rentPKR: 0, newInstalmentPKR: newInstalment, dbrRatio: newInstalment / netIncome },
      counterOffers: [],
      reasons: [
        { code: 'thin_credit_file', label: 'Limited credit bureau history', direction: 'hurts', impact: 1, evidence: { detail: 'No prior facilities on bureau record — applicant is early in their credit history.', source: 'DataCheck Bureau' } },
        { code: 'no_salary_credit_detected', label: 'Recurring salary credit verified', direction: 'helps', impact: 2, evidence: { detail: 'Rs 140,000 monthly salary credit detected consistently for 6 months, despite only 14 months of account history.', source: 'NayaPay, 6 months' } },
      ],
      verifications: [
        { item: 'Net income', declaredFormRef: '§11', declaredValue: 'Rs 140,000', verifiedValue: 'Rs 140,000', source: 'NayaPay, 6 months', result: 'match', declaredNumeric: 140000, verifiedNumeric: 140000 },
      ],
      exposureMatches: [],
      scoreBand: { score: 705, min: 300, max: 900, band: 'approve', cutoffs: { declineMax: 559, referMax: 699 } },
      explanation: {
        en: 'The applicant has limited credit bureau history, being early in their career, but verified bank data shows a stable salary that comfortably covers the requested instalment. Recommended for approval.',
        ur: 'درخواست دہندہ کا کریڈٹ بیورو ریکارڈ محدود ہے کیونکہ وہ اپنے کیریئر کے ابتدائی مرحلے میں ہیں، لیکن تصدیق شدہ بینک ڈیٹا ایک مستحکم تنخواہ ظاہر کرتا ہے جو درخواست کردہ قسط کو باآسانی پورا کرتی ہے۔ منظوری کی سفارش کی جاتی ہے۔',
        source: 'generated',
      },
      excludedAttributes: FAIRNESS_EXCLUDED_ATTRIBUTES,
    },
    audit: standardAudit({
      caseId: 'APP-2026-00479',
      createdAt: '2026-09-19T15:00:00+05:00',
      consents: [
        { institutionName: 'NayaPay', grantedAt: '2026-09-19T15:30:00+05:00' },
        { institutionName: 'DataCheck Bureau', grantedAt: '2026-09-19T15:32:00+05:00' },
      ],
      modelRunAt: '2026-09-19T16:00:00+05:00',
      modelVersion: 'Model v1.3',
      inputHash: 'sha256:eeba...204c',
      decidedAt: '2026-09-20T09:00:00+05:00',
      decidedBy: 'Aisha K.',
    }),
    degradedDomains: [],
  };
})();

// ── 11. Imran Qureshi — HNW segment, large ticket, investment accounts ──
const imranQureshi: CaseDetail = (() => {
  const app = applicant('Imran Qureshi', 'case-00448-imran', '1978-08-22', 'imran.qureshi@example.com');
  const netIncome = 850000;
  const newInstalment = Math.round(4500000 / 60);
  return {
    id: 'APP-2026-00448',
    applicant: app,
    product: 'Personal Finance',
    segment: 'hnw',
    amountPKR: 4500000,
    tenureMonths: 60,
    pricing: 'Floating',
    status: 'decided',
    assignedTo: 'Aisha K.',
    createdAt: '2026-09-08T09:00:00+05:00',
    updatedAt: '2026-09-09T14:00:00+05:00',
    checklist: standardChecklist({
      applicationComplete: true,
      consentsGranted: { done: 3, total: 3 },
      bankDataReceived: true,
      bureauReceived: true,
      documentsVerified: { done: 5, total: 5 },
      recommendationReady: true,
      decisionRecorded: true,
    }),
    consents: [
      consentRecord('HBL', 'hbl', 'banking', 'granted', '2026-09-08T09:40:00+05:00'),
      consentRecord('DataCheck Bureau', 'datacheck', 'bureau', 'granted', '2026-09-08T09:42:00+05:00'),
      consentRecord('AKD Securities', 'akd', 'banking', 'granted', '2026-09-08T09:45:00+05:00'),
    ],
    bankData: {
      accounts: [{ institutionName: 'HBL', accountType: 'Current', monthsOfHistory: 96, avgBalancePKR: 2200000, avgMonthlyInflowPKR: 900000, salaryDetected: true, consentStatus: 'granted', consentExpiresAt: null }],
      monthlyCashFlow: generateCashFlow('case-00448', 900000, 520000, 6, 'Qureshi Holdings'),
      dailyBalance: generateDailyBalance('case-00448', 2200000, 90),
      incomeSources: [
        { source: 'Salary — Qureshi Holdings', frequency: 'Monthly', avgAmountPKR: 700000, lastReceivedAt: '2026-09-01' },
        { source: 'Investment dividends — AKD Securities', frequency: 'Quarterly', avgAmountPKR: 450000, lastReceivedAt: '2026-08-15' },
      ],
    },
    bureau: {
      openFacilitiesCount: 1,
      totalOutstandingPKR: 1200000,
      worstDelinquency24m: 'None',
      enquiriesLast90d: 0,
      facilities: [facility({ lenderName: 'HBL', type: 'Auto loan', outstandingPKR: 1200000, limitPKR: 4000000, monthlyInstalmentPKR: 95000, status: 'current' })],
    },
    documents: standardDocuments(),
    decision: {
      recommendation: 'approve',
      recommendedAmountPKR: 4500000,
      tenureMonths: 60,
      instalmentPKR: newInstalment,
      netDisbursementPKR: 4500000 - Math.round(4500000 * 0.01) - Math.round(Math.round(4500000 * 0.01) * 0.16),
      processingFeePKR: Math.round(4500000 * 0.01),
      fedPKR: Math.round(Math.round(4500000 * 0.01) * 0.16),
      summary: 'High net worth applicant with substantial verified income from salary and investment holdings; debt burden remains well within policy.',
      modelVersion: 'Model v1.3',
      policyVersion: 'Policy 2026-09',
      decidedAt: '2026-09-09T14:00:00+05:00',
      decidedBy: 'Aisha K.',
      policyChecks: [
        { rule: `Debt burden ≤ ${(SBP_DBR_GUIDANCE_LIMIT * 100).toFixed(0)}% (SBP guidance)`, source: 'SBP', applicantValue: `${(((newInstalment + 95000) / netIncome) * 100).toFixed(1)}%`, limit: '40%', result: 'pass' },
        { rule: 'Age at maturity within bank limit', source: 'ABL policy', applicantValue: '53 years at maturity', limit: '≤ 65 years', result: 'pass' },
      ],
      dbr: { netIncomePKR: netIncome, existingInstalmentsPKR: 95000, cardObligationPKR: 0, rentPKR: 0, newInstalmentPKR: newInstalment, dbrRatio: (newInstalment + 95000) / netIncome },
      counterOffers: [],
      reasons: [
        { code: 'no_salary_credit_detected', label: 'High, stable income from multiple sources', direction: 'helps', impact: 2, evidence: { detail: 'Rs 700,000 monthly salary plus Rs 450,000 quarterly investment dividends, both verified over 6 months.', source: 'HBL statement, 6 months' } },
        { code: 'thin_credit_file', label: 'Long, clean credit history', direction: 'helps', impact: 1, evidence: { detail: '96 months of banking history, one existing facility, no delinquency.', source: 'DataCheck Bureau' } },
      ],
      verifications: [
        { item: 'Net income', declaredFormRef: '§11', declaredValue: 'Rs 850,000', verifiedValue: 'Rs 850,000', source: 'HBL statement, 6 months', result: 'match', declaredNumeric: 850000, verifiedNumeric: 850000 },
      ],
      exposureMatches: [{ declaredLenderName: 'HBL', bureauLenderName: 'HBL', amountPKR: 1200000, matched: true }],
      scoreBand: { score: 820, min: 300, max: 900, band: 'approve', cutoffs: { declineMax: 559, referMax: 699 } },
      explanation: {
        en: 'The applicant has substantial, well-documented income from both salary and investment holdings, a long clean banking relationship, and low existing debt burden. Recommended for approval at the requested amount.',
        ur: 'درخواست دہندہ کی تنخواہ اور سرمایہ کاری دونوں سے کافی اور اچھی طرح دستاویزی آمدنی ہے، بینک کے ساتھ طویل اور صاف تعلق ہے، اور موجودہ قرض کا بوجھ کم ہے۔ درخواست کردہ رقم پر منظوری کی سفارش کی جاتی ہے۔',
        source: 'generated',
      },
      excludedAttributes: FAIRNESS_EXCLUDED_ATTRIBUTES,
    },
    audit: standardAudit({
      caseId: 'APP-2026-00448',
      createdAt: '2026-09-08T09:00:00+05:00',
      consents: [
        { institutionName: 'HBL', grantedAt: '2026-09-08T09:40:00+05:00' },
        { institutionName: 'DataCheck Bureau', grantedAt: '2026-09-08T09:42:00+05:00' },
        { institutionName: 'AKD Securities', grantedAt: '2026-09-08T09:45:00+05:00' },
      ],
      modelRunAt: '2026-09-08T10:30:00+05:00',
      modelVersion: 'Model v1.3',
      inputHash: 'sha256:af03...e719',
      decidedAt: '2026-09-09T14:00:00+05:00',
      decidedBy: 'Aisha K.',
    }),
    degradedDomains: [],
  };
})();

// ── 12. Fatima Sheikh — existing ABL relationship, fast-track approve-with-changes ──
const fatimaSheikh: CaseDetail = (() => {
  const app = applicant('Fatima Sheikh', 'case-00465-fatima', '1993-10-10', 'fatima.sheikh@example.com');
  const netIncome = 220000;
  const existingInstalments = 30000;
  const requestedAmount = 1200000;
  const requestedTenure = 36;
  const newInstalment = Math.round(requestedAmount / requestedTenure);
  const dbrRatio = (existingInstalments + newInstalment) / netIncome;
  const counterOffers = computeCounterOffers(netIncome, existingInstalments, requestedAmount, [36, 48, 60], 60);
  const recommended = counterOffers.find((o) => o.recommended)!;
  return {
    id: 'APP-2026-00465',
    applicant: app,
    product: 'Personal Finance',
    segment: 'cross_sell',
    amountPKR: requestedAmount,
    tenureMonths: requestedTenure,
    pricing: 'Fixed',
    status: 'referred',
    assignedTo: 'Aisha K.',
    createdAt: '2026-09-21T10:00:00+05:00',
    updatedAt: '2026-09-22T12:30:00+05:00',
    checklist: standardChecklist({
      applicationComplete: true,
      consentsGranted: { done: 2, total: 2 },
      bankDataReceived: true,
      bureauReceived: true,
      documentsVerified: { done: 5, total: 5 },
      recommendationReady: true,
      decisionRecorded: false,
    }),
    consents: [
      consentRecord('HBL', 'hbl', 'banking', 'granted', '2026-09-21T10:30:00+05:00'),
      consentRecord('DataCheck Bureau', 'datacheck', 'bureau', 'granted', '2026-09-21T10:32:00+05:00'),
    ],
    bankData: {
      accounts: [{ institutionName: 'HBL', accountType: 'Current', monthsOfHistory: 66, avgBalancePKR: 160000, avgMonthlyInflowPKR: 225000, salaryDetected: true, consentStatus: 'granted', consentExpiresAt: null }],
      monthlyCashFlow: generateCashFlow('case-00465', 225000, 195000, 6, 'Skyline Retail'),
      dailyBalance: generateDailyBalance('case-00465', 160000, 90),
      incomeSources: [{ source: 'Salary — Skyline Retail', frequency: 'Monthly', avgAmountPKR: 220000, lastReceivedAt: '2026-09-01' }],
    },
    bureau: {
      openFacilitiesCount: 1,
      totalOutstandingPKR: 260000,
      worstDelinquency24m: 'None',
      enquiriesLast90d: 0,
      facilities: [facility({ lenderName: 'HBL', type: 'Credit card', outstandingPKR: 60000, limitPKR: 200000, monthlyInstalmentPKR: existingInstalments, status: 'current' })],
    },
    documents: standardDocuments(),
    decision: {
      recommendation: 'approve_with_changes',
      recommendedAmountPKR: recommended.amountPKR,
      tenureMonths: recommended.tenureMonths,
      instalmentPKR: recommended.instalmentPKR,
      netDisbursementPKR: recommended.amountPKR - Math.round(recommended.amountPKR * 0.01) - Math.round(Math.round(recommended.amountPKR * 0.01) * 0.16),
      processingFeePKR: Math.round(recommended.amountPKR * 0.01),
      fedPKR: Math.round(Math.round(recommended.amountPKR * 0.01) * 0.16),
      summary: 'An existing HBL depositor of 5+ years; the full requested amount is affordable over a longer tenure.',
      modelVersion: 'Model v1.3',
      policyVersion: 'Policy 2026-09',
      decidedAt: null,
      decidedBy: null,
      policyChecks: [
        { rule: `Debt burden ≤ ${(SBP_DBR_GUIDANCE_LIMIT * 100).toFixed(0)}% (SBP guidance)`, source: 'SBP', applicantValue: `${(dbrRatio * 100).toFixed(1)}%`, limit: '40%', result: 'fail' },
        { rule: 'Existing ABL relationship', source: 'ABL policy', applicantValue: '66 months, HBL current account', limit: 'n/a', result: 'pass' },
      ],
      dbr: { netIncomePKR: netIncome, existingInstalmentsPKR: existingInstalments, cardObligationPKR: 0, rentPKR: 0, newInstalmentPKR: newInstalment, dbrRatio },
      counterOffers,
      reasons: [
        { code: 'high_dti', label: 'Debt burden higher than typical', direction: 'hurts', impact: 2, evidence: { detail: `Requested instalment of Rs ${newInstalment.toLocaleString()} at 36 months pushes debt burden above the SBP guidance limit.`, source: 'HBL statement, 6 months' } },
        { code: 'no_salary_credit_detected', label: 'Long-standing verified relationship', direction: 'helps', impact: 2, evidence: { detail: '66 months of account history with consistent salary credits.', source: 'HBL statement, 6 months' } },
      ],
      verifications: [
        { item: 'Net income', declaredFormRef: '§11', declaredValue: 'Rs 220,000', verifiedValue: 'Rs 220,000', source: 'HBL statement, 6 months', result: 'match', declaredNumeric: 220000, verifiedNumeric: 220000 },
      ],
      exposureMatches: [{ declaredLenderName: 'HBL', bureauLenderName: 'HBL', amountPKR: 60000, matched: true }],
      scoreBand: { score: 672, min: 300, max: 900, band: 'refer', cutoffs: { declineMax: 559, referMax: 699 } },
      explanation: {
        en: 'The applicant is a long-standing HBL depositor with verified, stable income. The requested amount at 36 months exceeds the debt-burden guidance limit, but the full amount is affordable over a longer tenure.',
        ur: 'درخواست دہندہ ایچ بی ایل کے پرانے کھاتہ دار ہیں جن کی آمدنی مستحکم اور تصدیق شدہ ہے۔ 36 ماہ پر درخواست کردہ رقم قرض کے بوجھ کی حد سے تجاوز کرتی ہے، لیکن طویل مدت پر مکمل رقم قابل برداشت ہے۔',
        source: 'generated',
      },
      excludedAttributes: FAIRNESS_EXCLUDED_ATTRIBUTES,
    },
    audit: standardAudit({
      caseId: 'APP-2026-00465',
      createdAt: '2026-09-21T10:00:00+05:00',
      consents: [
        { institutionName: 'HBL', grantedAt: '2026-09-21T10:30:00+05:00' },
        { institutionName: 'DataCheck Bureau', grantedAt: '2026-09-21T10:32:00+05:00' },
      ],
      modelRunAt: '2026-09-22T12:30:00+05:00',
      modelVersion: 'Model v1.3',
      inputHash: 'sha256:70bc...4412',
    }),
    degradedDomains: [],
  };
})();

export const MOCK_CASES: CaseDetail[] = [
  ahmedRaza,
  kashifIqbal,
  tariqMahmood,
  mariamChaudhry,
  omarFarooq,
  sanaBaig,
  hinaMalik,
  bilalHussain,
  zaraKhan,
  saadAziz,
  imranQureshi,
  fatimaSheikh,
];

function ageDaysSince(iso: string): number {
  const created = new Date(iso).getTime();
  const now = MOCK_NOW.getTime();
  return Math.max(0, Math.round((now - created) / (1000 * 60 * 60 * 24)));
}

const CASE_STATUS_TO_CHECKLIST_TOTAL = 7;

export function caseDetailToSummary(c: CaseDetail): CaseSummary {
  const done = c.checklist.filter((item) => item.state === 'done').length;
  return {
    id: c.id,
    applicantName: c.applicant.fullName,
    cnicMasked: c.applicant.cnicMasked,
    product: c.product,
    segment: c.segment,
    amountPKR: c.amountPKR,
    tenureMonths: c.tenureMonths,
    recommendation: c.decision?.recommendation ?? 'refer',
    checklistProgress: { done, total: CASE_STATUS_TO_CHECKLIST_TOTAL },
    ageDays: ageDaysSince(c.createdAt),
    assignedTo: c.assignedTo,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

export const MOCK_CASE_SUMMARIES: CaseSummary[] = MOCK_CASES.map(caseDetailToSummary);

export function getMockCaseById(id: string): CaseDetail | undefined {
  return MOCK_CASES.find((c) => c.id === id);
}
