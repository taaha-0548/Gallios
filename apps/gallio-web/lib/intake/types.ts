// apps/gallio-web/lib/intake/types.ts — the intake form's state (brief
// §7.5). Field names/groupings here are a reasonable, generic personal-loan
// structure, NOT ABL's real Personal Finance form sections (§1-§21) — this
// codebase still doesn't have that document (see REDESIGN_NOTES.md, open
// since Phase 1). Every step's UI says so plainly. What IS real and fully
// built regardless of the missing form: validation, autosave, the
// consistency checks, the tenure-vs-policy gating, and wiring the consent
// step into the actual working consent system (lib/consents.ts).
import type { Segment } from '@/lib/types/case';

export interface IntakeFacilityRow {
  lenderName: string;
  facilityType: string;
  outstandingPKR: number;
  monthlyInstalmentPKR: number;
}

export interface IntakeFormState {
  // Step 1 — Applicant & segment
  segment: Segment;
  fullName: string;
  cnic: string;
  dateOfBirth: string;
  phone: string;
  email: string;

  // Step 2 — Residence
  currentAddress: string;
  sameAsCurrent: boolean;
  permanentAddress: string;
  residentialStatus: 'owned' | 'rented' | 'family';
  monthlyRentPKR: number;
  lengthOfResidenceYears: number;

  // Step 3 — Employment
  employmentType: 'salaried' | 'self_employed';
  employerName: string;
  designation: string;
  employmentStartDate: string;
  previousEmployerName: string;

  // Step 4 — Income
  grossMonthlyIncomePKR: number;
  monthlyDeductionsPKR: number;
  otherIncomePKR: number;
  otherIncomeSource: string;
  ntn: string;

  // Step 5 — Existing exposure
  existingFacilities: IntakeFacilityRow[];

  // Step 6 — Financing request
  requestedAmountPKR: number;
  tenureMonths: number;
  purpose: string;
  pricingType: 'fixed' | 'floating';
  repaymentMode: 'salary_deduction' | 'direct_debit';

  // Step 7 — Bank accounts & consent
  hasAblRelationship: boolean;
  ablAccountNumber: string;
  consentInstitutionIds: string[];

  // Step 8 — Documents
  documents: { name: string; fileName: string | null }[];

  // Step 9 — Declarations
  declarationInfoAccurate: boolean;
  declarationConsentToShare: boolean;
}

export const REQUIRED_DOCUMENTS = ['CNIC copy', 'Salary slip / certificate', '6-month bank statement', 'Direct debit authority'];

export const DEFAULT_INTAKE_FORM: IntakeFormState = {
  segment: 'new_to_bank',
  fullName: '',
  cnic: '',
  dateOfBirth: '',
  phone: '',
  email: '',
  currentAddress: '',
  sameAsCurrent: true,
  permanentAddress: '',
  residentialStatus: 'rented',
  monthlyRentPKR: 0,
  lengthOfResidenceYears: 0,
  employmentType: 'salaried',
  employerName: '',
  designation: '',
  employmentStartDate: '',
  previousEmployerName: '',
  grossMonthlyIncomePKR: 0,
  monthlyDeductionsPKR: 0,
  otherIncomePKR: 0,
  otherIncomeSource: '',
  ntn: '',
  existingFacilities: [],
  requestedAmountPKR: 500000,
  tenureMonths: 24,
  purpose: '',
  pricingType: 'fixed',
  repaymentMode: 'direct_debit',
  hasAblRelationship: false,
  ablAccountNumber: '',
  consentInstitutionIds: [],
  documents: REQUIRED_DOCUMENTS.map((name) => ({ name, fileName: null })),
  declarationInfoAccurate: false,
  declarationConsentToShare: false,
};
