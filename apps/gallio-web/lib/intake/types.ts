// apps/gallio-web/lib/intake/types.ts — the intake form's state (brief
// §7.5). Field names/groupings here are a reasonable, generic personal-loan
// structure, NOT ABL's real Personal Finance form sections (§1-§21) — this
// codebase still doesn't have that document (see REDESIGN_NOTES.md, open
// since Phase 1). Every step's UI says so plainly. What IS real and fully
// built regardless of the missing form: validation, autosave, the
// consistency checks, the tenure-vs-policy gating, and wiring the consent
// step into the actual working consent system (lib/consents.ts).
import type { BackendUseCase, Segment } from '@/lib/types/case';

export interface IntakeFacilityRow {
  lenderName: string;
  facilityType: string;
  outstandingPKR: number;
  monthlyInstalmentPKR: number;
}

export interface IntakeFormState {
  // Step 1 — Loan product (decides which details the later steps ask for)
  useCase: BackendUseCase | null;

  // Step 2 — Applicant & segment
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

  // Step 8 — Product details (only the group for the chosen product is used)
  vehicle: {
    make: string;
    model: string;
    yearOfManufacture: number;
    vehiclePricePKR: number;
    downPaymentPKR: number;
    vehicleUse: 'personal' | 'commercial';
    natureOfVehicle: 'new' | 'used_old';
  };
  property: {
    propertyValuePKR: number;
    propertyType: 'house' | 'apartment' | 'plot';
    location: string;
    areaSqYd: number;
    ownershipType: string;
  };
  business: {
    brn: string;
    companyName: string;
    totalRevenuePKR: number;
    netProfitPKR: number;
    operatingCashFlowPKR: number;
    totalAssetsPKR: number;
    currentAssetsPKR: number;
    totalLiabilitiesPKR: number;
    currentLiabilitiesPKR: number;
    shareholderEquityPKR: number;
  };
  bnpl: { merchantName: string; purchaseDescription: string };

  // Step 9 — Bank accounts & consent
  hasAblRelationship: boolean;
  ablAccountNumber: string;
  consentInstitutionIds: string[];

  // Step 10 — Documents
  documents: { name: string; fileName: string | null }[];

  // Step 11 — Declarations
  declarationInfoAccurate: boolean;
  declarationConsentToShare: boolean;
}

export const REQUIRED_DOCUMENTS = ['CNIC copy', 'Salary slip / certificate', '6-month bank statement', 'Direct debit authority'];

export const DEFAULT_INTAKE_FORM: IntakeFormState = {
  useCase: null,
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
  vehicle: { make: '', model: '', yearOfManufacture: 2024, vehiclePricePKR: 0, downPaymentPKR: 0, vehicleUse: 'personal', natureOfVehicle: 'new' },
  property: { propertyValuePKR: 0, propertyType: 'house', location: '', areaSqYd: 0, ownershipType: 'freehold' },
  business: { brn: '', companyName: '', totalRevenuePKR: 0, netProfitPKR: 0, operatingCashFlowPKR: 0, totalAssetsPKR: 0, currentAssetsPKR: 0, totalLiabilitiesPKR: 0, currentLiabilitiesPKR: 0, shareholderEquityPKR: 0 },
  bnpl: { merchantName: '', purchaseDescription: '' },
  hasAblRelationship: false,
  ablAccountNumber: '',
  consentInstitutionIds: [],
  documents: REQUIRED_DOCUMENTS.map((name) => ({ name, fileName: null })),
  declarationInfoAccurate: false,
  declarationConsentToShare: false,
};
