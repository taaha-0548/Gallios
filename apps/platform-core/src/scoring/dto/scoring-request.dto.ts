import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import type { DataDomainKey } from '@gallio/connector-contracts';

export class DataHolderConnectionDto {
  @ApiProperty({ example: 'banking', description: 'Domain name' })
  @IsString()
  @IsNotEmpty()
  domain!: DataDomainKey;

  @ApiProperty({ example: 'hbl', description: 'Institution identifier' })
  @IsString()
  @IsNotEmpty()
  institutionId!: string;
}

export class ScoringConsentDto {
  @ApiProperty({ example: 'cns-uuid', description: 'Consent id from POST /v1/consents' })
  @IsString()
  @IsNotEmpty()
  consentId!: string;

  @ApiProperty({
    example: 'hbl',
    description: 'Must match the banking dataHolderConnection.institutionId',
  })
  @IsString()
  @IsNotEmpty()
  institutionId!: string;
}

/** Applicant-declared loan parameters — collected directly from the UI form. */
export class LoanContextDto {
  @ApiProperty({ example: 1100000, description: 'Loan amount requested by the applicant (PKR)' })
  @IsNumber()
  requestedAmountPKR!: number;

  @ApiProperty({ example: 190000, description: 'Declared monthly income (PKR). Used for DBR calculation.' })
  @IsNumber()
  declaredMonthlyIncomePKR!: number;

  @ApiProperty({ example: 12, description: 'Requested repayment tenure in months' })
  @IsInt()
  requestedTenureMonths!: number;
}

// ── Chapter 12 — non-provider, application-time data ───────────────────────
// None of the 8 Open Finance providers can supply this (providers.md Ch.12):
// the requesting fintech collects it directly from the applicant and passes
// it alongside the aggregated provider data for the relevant scoring agent.

export class AgingBucketsDto {
  @ApiProperty({ example: 1200000, description: 'Current (not yet due)' })
  @IsNumber()
  current!: number;

  @ApiProperty({ example: 180000, description: '1-30 days overdue' })
  @IsNumber()
  days30!: number;

  @ApiProperty({ example: 90000, description: '31-60 days overdue' })
  @IsNumber()
  days60!: number;

  @ApiProperty({ example: 45000, description: '90+ days overdue' })
  @IsNumber()
  days90Plus!: number;
}

/** SME Applicant Financial Documents (providers.md Ch.12A). */
export class ApplicantFinancialsDto {
  @ApiProperty({ example: 12000000, description: 'Balance Sheet — Total Assets' })
  @IsNumber()
  totalAssets!: number;

  @ApiProperty({ example: 4500000, description: 'Balance Sheet — Current Assets' })
  @IsNumber()
  currentAssets!: number;

  @ApiProperty({ example: 5200000, description: 'Balance Sheet — Total Liabilities' })
  @IsNumber()
  totalLiabilities!: number;

  @ApiProperty({ example: 2100000, description: 'Balance Sheet — Current Liabilities' })
  @IsNumber()
  currentLiabilities!: number;

  @ApiProperty({ example: 6800000, description: 'Balance Sheet — Shareholder Equity' })
  @IsNumber()
  shareholderEquity!: number;

  @ApiProperty({ example: 44000000, description: 'Income Statement — Total Revenue' })
  @IsNumber()
  totalRevenue!: number;

  @ApiProperty({ example: 3200000, description: 'Income Statement — Net Profit' })
  @IsNumber()
  netProfit!: number;

  @ApiProperty({ example: 4100000, description: 'Cash Flow Statement — Operating Cash Flow' })
  @IsNumber()
  operatingCashFlow!: number;

  @ApiProperty({ type: () => AgingBucketsDto, description: 'Accounts Receivable Summary aging' })
  @ValidateNested()
  @Type(() => AgingBucketsDto)
  arAging!: AgingBucketsDto;

  @ApiProperty({ type: () => AgingBucketsDto, description: 'Accounts Payable Summary aging' })
  @ValidateNested()
  @Type(() => AgingBucketsDto)
  apAging!: AgingBucketsDto;
}

/** Vehicle Collateral Data (providers.md Ch.12B) — used for Car Loan's Loan-to-Value ratio. */
export class VehicleDetailsDto {
  @ApiProperty({ example: 4500000, description: 'Dealer invoice / sale agreement price' })
  @IsNumber()
  vehiclePrice!: number;

  @ApiProperty({ example: 'Toyota' })
  @IsString()
  @IsNotEmpty()
  make!: string;

  @ApiProperty({ example: 'Corolla Altis' })
  @IsString()
  @IsNotEmpty()
  model!: string;

  @ApiProperty({ example: 2024 })
  @IsInt()
  yearOfManufacture!: number;

  @ApiProperty({ example: 12000, required: false, description: 'Odometer reading — used vehicles only' })
  @IsOptional()
  @IsNumber()
  mileage?: number;

  @ApiProperty({ example: 900000 })
  @IsNumber()
  downPaymentAmount!: number;

  @ApiProperty({
    example: 1300,
    required: false,
    description:
      'Engine displacement in cc. SBP caps auto-finance tenor at 36 months above 1,000 cc (60 up to 1,000 cc); ' +
      'when omitted the scorer assumes up to 1,000 cc and flags engine_capacity_unknown for tenors over 36 months.',
  })
  @IsOptional()
  @IsNumber()
  engineCapacityCC?: number;

  @ApiProperty({
    example: false,
    required: false,
    description: 'True for an imported vehicle (new or used). SBP makes these ineligible for bank auto financing.',
  })
  @IsOptional()
  @IsBoolean()
  isImported?: boolean;

  @ApiProperty({
    example: 'personal',
    enum: ['personal', 'commercial'],
    required: false,
    description: 'Meezan Ijarah gap report — not yet consumed by scoring.',
  })
  @IsOptional()
  @IsIn(['personal', 'commercial'])
  vehicleUse?: 'personal' | 'commercial';

  @ApiProperty({
    example: 200000,
    required: false,
    description:
      'Refundable Ijarah security deposit — distinct from downPaymentAmount. ' +
      'Meezan Ijarah gap report — not yet consumed by scoring.',
  })
  @IsOptional()
  @IsNumber()
  securityDepositAmount?: number;

  @ApiProperty({
    example: 'amortized_in_rental',
    enum: ['amortized_in_rental', 'front_loaded'],
    required: false,
    description:
      'How registration/transport charges are recovered. Meezan Ijarah gap report — not yet consumed by scoring.',
  })
  @IsOptional()
  @IsIn(['amortized_in_rental', 'front_loaded'])
  chargeRecoveryMethod?: 'amortized_in_rental' | 'front_loaded';

  @ApiProperty({
    example: 'new',
    enum: ['new', 'used_old'],
    required: false,
    description:
      'used_old carries a 12-year age-at-maturity constraint on the real Meezan Ijarah form — ' +
      'surfaced as UI helper text only, not enforced here.',
  })
  @IsOptional()
  @IsIn(['new', 'used_old'])
  natureOfVehicle?: 'new' | 'used_old';

  @ApiProperty({ example: '1600cc', required: false })
  @IsOptional()
  @IsString()
  engineSize?: string;

  @ApiProperty({ example: 'White', required: false })
  @IsOptional()
  @IsString()
  colour?: string;

  @ApiProperty({ example: 'booking', enum: ['ready', 'booking'], required: false })
  @IsOptional()
  @IsIn(['ready', 'booking'])
  vehicleStatus?: 'ready' | 'booking';

  @ApiProperty({
    example: 20,
    required: false,
    description: 'Security deposit as a % of vehicle price — the form carries both this and securityDepositAmount.',
  })
  @IsOptional()
  @IsNumber()
  securityDepositPercent?: number;

  @ApiProperty({
    example: 10,
    required: false,
    description:
      'Residual/balloon value as a % of vehicle price (RV module only) — distinct from securityDeposit and downPayment.',
  })
  @IsOptional()
  @IsNumber()
  residualValuePercent?: number;

  @ApiProperty({
    example: 450000,
    required: false,
    description:
      'Residual/balloon value in absolute PKR (RV module only) — distinct from securityDepositAmount and downPaymentAmount.',
  })
  @IsOptional()
  @IsNumber()
  residualValueAmount?: number;

  @ApiProperty({ example: 5, required: false, description: 'Repayment period in years' })
  @IsOptional()
  @IsInt()
  repaymentPeriodYears?: number;
}

/**
 * Applicant identity/residential data — full Meezan Car Ijarah "Personal Information" section
 * (visually extracted from the application form). Not yet consumed by scoring.
 *
 * Supersedes the partial version from the earlier pass: currentAddress → currentResidentialAddress,
 * phone → residentialPhone, residingSinceDate → residingAtCurrentAddressSince, monthlyRentPKR →
 * monthlyRent, and residenceStatus (owned|rented) → residentialStatus (the form's richer 4-way enum).
 */
export class ApplicantIdentityDto {
  @ApiProperty({ required: false, description: 'Pakistani-national declaration.' })
  @IsOptional()
  @IsBoolean()
  isPakistaniNational?: boolean;

  @ApiProperty({ example: 'Muhammad Ali', required: false })
  @IsOptional()
  @IsString()
  fatherOrHusbandName?: string;

  @ApiProperty({ example: 'Fatima', required: false })
  @IsOptional()
  @IsString()
  mothersMaidenName?: string;

  @ApiProperty({ example: 'Masters', required: false })
  @IsOptional()
  @IsString()
  educationalQualification?: string;

  @ApiProperty({ example: 'Lahore University of Management Sciences', required: false })
  @IsOptional()
  @IsString()
  institute?: string;

  @ApiProperty({ example: '1990-04-12', required: false })
  @IsOptional()
  @IsDateString()
  dateOfBirth?: string;

  @ApiProperty({ example: 'male', enum: ['male', 'female'], required: false })
  @IsOptional()
  @IsIn(['male', 'female'])
  gender?: 'male' | 'female';

  @ApiProperty({ example: 'married', enum: ['single', 'married', 'other'], required: false })
  @IsOptional()
  @IsIn(['single', 'married', 'other'])
  maritalStatus?: 'single' | 'married' | 'other';

  @ApiProperty({ example: 2, required: false })
  @IsOptional()
  @IsInt()
  numSchoolGoingChildren?: number;

  @ApiProperty({ example: 1, required: false, description: 'Dependants other than school-going children.' })
  @IsOptional()
  @IsInt()
  otherDependants?: number;

  @ApiProperty({ example: 'A-123456', required: false, description: 'Legacy/old-format NIC — separate from the current CNIC.' })
  @IsOptional()
  @IsString()
  nicOld?: string;

  @ApiProperty({ example: '1234567-8', required: false, description: 'Personal National Tax Number.' })
  @IsOptional()
  @IsString()
  ntn?: string;

  @ApiProperty({ example: 'House 12, Street 4, DHA Phase 5, Lahore', required: false })
  @IsOptional()
  @IsString()
  currentResidentialAddress?: string;

  @ApiProperty({ example: '042-111222333', required: false })
  @IsOptional()
  @IsString()
  residentialPhone?: string;

  @ApiProperty({ example: '0300-1234567', required: false })
  @IsOptional()
  @IsString()
  cellNumber?: string;

  @ApiProperty({
    example: 'rented',
    enum: ['owned_goodwill', 'rented', 'parents', 'other'],
    required: false,
    description: 'Richer 4-way status from the real form — replaces the earlier owned|rented binary.',
  })
  @IsOptional()
  @IsIn(['owned_goodwill', 'rented', 'parents', 'other'])
  residentialStatus?: 'owned_goodwill' | 'rented' | 'parents' | 'other';

  @ApiProperty({ example: 'house', enum: ['house', 'apartment', 'portion', 'other'], required: false })
  @IsOptional()
  @IsIn(['house', 'apartment', 'portion', 'other'])
  accommodationType?: 'house' | 'apartment' | 'portion' | 'other';

  @ApiProperty({ example: 45000, required: false, description: 'Shown/required only when residentialStatus is rented.' })
  @IsOptional()
  @IsNumber()
  monthlyRent?: number;

  @ApiProperty({ example: 500, required: false, description: 'Area (local unit — e.g. sq. yards or marla).' })
  @IsOptional()
  @IsNumber()
  accommodationAreaSize?: number;

  @ApiProperty({ example: '2019-06-01', required: false, description: 'Date the applicant started residing at currentResidentialAddress.' })
  @IsOptional()
  @IsDateString()
  residingAtCurrentAddressSince?: string;

  @ApiProperty({ example: '2012-01-01', required: false, description: 'How long the applicant has lived in the city — distinct from address tenure.' })
  @IsOptional()
  @IsDateString()
  residingInCitySince?: string;

  @ApiProperty({ example: 'Village Chak 45, Tehsil Pattoki, District Kasur', required: false })
  @IsOptional()
  @IsString()
  permanentResidentialAddress?: string;
}

const LEGAL_ENTITY_VALUES = [
  'proprietorship',
  'partnership',
  'private_limited',
  'public_limited',
  'government',
  'other',
] as const;
type LegalEntity = (typeof LEGAL_ENTITY_VALUES)[number];

const BUSINESS_NATURE_VALUES = ['manufacturing', 'services', 'trading'] as const;
type BusinessNature = (typeof BUSINESS_NATURE_VALUES)[number];

/**
 * Prior job. Supersedes the earlier employerName+tenureMonths pair — companyName replaces
 * employerName, and employedFrom/employedTo replace tenureMonths (strictly more informative,
 * and matches the real form's two date fields).
 */
export class PreviousEmploymentDto {
  @ApiProperty({ example: 'Acme Textiles Ltd.', required: false })
  @IsOptional()
  @IsString()
  companyName?: string;

  @ApiProperty({ example: 'Plot 12, Industrial Estate, Karachi', required: false })
  @IsOptional()
  @IsString()
  address?: string;

  @ApiProperty({ example: '021-111222333', required: false })
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiProperty({ example: '021-111222334', required: false })
  @IsOptional()
  @IsString()
  fax?: string;

  @ApiProperty({ example: '2016-01-01', required: false })
  @IsOptional()
  @IsDateString()
  employedFrom?: string;

  @ApiProperty({ example: '2019-06-01', required: false })
  @IsOptional()
  @IsDateString()
  employedTo?: string;

  @ApiProperty({ example: 'Assistant Manager', required: false })
  @IsOptional()
  @IsString()
  designation?: string;
}

/** Current employment — salaried applicants only (mutually exclusive with business on the real form). */
export class CurrentEmploymentDto {
  @ApiProperty({ example: 'Systems Limited', required: false })
  @IsOptional()
  @IsString()
  companyName?: string;

  @ApiProperty({ example: 'Plot 34, Software Technology Park, Lahore', required: false })
  @IsOptional()
  @IsString()
  companyAddress?: string;

  @ApiProperty({ example: '042-111333444', required: false })
  @IsOptional()
  @IsString()
  companyPhone?: string;

  @ApiProperty({ example: '042-111333445', required: false })
  @IsOptional()
  @IsString()
  companyFax?: string;

  @ApiProperty({ example: '2019-07-01', required: false })
  @IsOptional()
  @IsDateString()
  employedSince?: string;

  @ApiProperty({ example: 'Senior Manager', required: false })
  @IsOptional()
  @IsString()
  designation?: string;

  @ApiProperty({ example: 12, required: false, description: 'Total years of career across all employers.' })
  @IsOptional()
  @IsInt()
  totalCareerYears?: number;

  @ApiProperty({ example: '2019-07-01', required: false })
  @IsOptional()
  @IsDateString()
  employmentRangeFrom?: string;

  @ApiProperty({ example: '2026-09-01', required: false })
  @IsOptional()
  @IsDateString()
  employmentRangeTo?: string;

  @ApiProperty({ example: 'permanent', enum: ['permanent', 'contractual'], required: false })
  @IsOptional()
  @IsIn(['permanent', 'contractual'])
  employmentStatus?: 'permanent' | 'contractual';

  @ApiProperty({ example: 'private_limited', enum: LEGAL_ENTITY_VALUES, required: false })
  @IsOptional()
  @IsIn(LEGAL_ENTITY_VALUES)
  legalEntity?: LegalEntity;

  @ApiProperty({ example: 'services', enum: BUSINESS_NATURE_VALUES, required: false })
  @IsOptional()
  @IsIn(BUSINESS_NATURE_VALUES)
  natureOfBusiness?: BusinessNature;

  @ApiProperty({ example: 350000, required: false })
  @IsOptional()
  @IsNumber()
  grossSalary?: number;

  @ApiProperty({ example: 280000, required: false })
  @IsOptional()
  @IsNumber()
  netTakeHomeIncome?: number;

  @ApiProperty({ example: 50000, required: false, description: 'Shown alongside otherIncomeSource when non-zero.' })
  @IsOptional()
  @IsNumber()
  otherIncome?: number;

  @ApiProperty({ example: 'Rental income', required: false })
  @IsOptional()
  @IsString()
  otherIncomeSource?: string;

  @ApiProperty({ example: 80000, required: false })
  @IsOptional()
  @IsNumber()
  spouseIncome?: number;
}

/** Businessmen & self-employed — mutually exclusive with CurrentEmploymentDto on the real form. */
export class BusinessDetailsDto {
  @ApiProperty({ example: 'Ali Traders', required: false })
  @IsOptional()
  @IsString()
  companyName?: string;

  @ApiProperty({ example: 'Shop 12, Hall Road, Lahore', required: false })
  @IsOptional()
  @IsString()
  address?: string;

  @ApiProperty({ example: '042-111555666', required: false })
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiProperty({ example: '042-111555667', required: false })
  @IsOptional()
  @IsString()
  fax?: string;

  @ApiProperty({ example: 'rented', enum: ['shared', 'owned_goodwill', 'rented'], required: false })
  @IsOptional()
  @IsIn(['shared', 'owned_goodwill', 'rented'])
  natureOfBusinessPremises?: 'shared' | 'owned_goodwill' | 'rented';

  @ApiProperty({ example: 60000, required: false, description: 'Shown only when natureOfBusinessPremises is rented.' })
  @IsOptional()
  @IsNumber()
  rentPerMonth?: number;

  @ApiProperty({ example: 'proprietorship', enum: LEGAL_ENTITY_VALUES, required: false })
  @IsOptional()
  @IsIn(LEGAL_ENTITY_VALUES)
  legalEntity?: LegalEntity;

  @ApiProperty({ example: 'trading', enum: BUSINESS_NATURE_VALUES, required: false })
  @IsOptional()
  @IsIn(BUSINESS_NATURE_VALUES)
  natureOfBusiness?: BusinessNature;

  @ApiProperty({ example: 'Wholesale distribution of electronics.', required: false })
  @IsOptional()
  @IsString()
  businessDetails?: string;

  @ApiProperty({ example: 15, required: false })
  @IsOptional()
  @IsInt()
  overallBusinessExperienceYears?: number;

  @ApiProperty({ example: 6, required: false })
  @IsOptional()
  @IsInt()
  yearsInCurrentBusiness?: number;

  @ApiProperty({ example: '7654321-0', required: false, description: 'Business National Tax Number.' })
  @IsOptional()
  @IsString()
  ntn?: string;

  @ApiProperty({ example: 400000, required: false })
  @IsOptional()
  @IsNumber()
  netTakeHomeIncome?: number;

  @ApiProperty({ example: 30000, required: false })
  @IsOptional()
  @IsNumber()
  otherIncome?: number;

  @ApiProperty({ example: 'Rental income from commercial property', required: false })
  @IsOptional()
  @IsString()
  sourcesOfOtherIncome?: string;
}

/**
 * Meezan Ijarah gap report — employmentType is not yet consumed by scoring (server-side feature
 * projection currently hard-codes 'salaried' regardless of what is sent here; see export-to-features).
 * currentEmployment/previousEmployer and business are mutually exclusive on the real form, gated by
 * employmentType (salaried → current+previous; self_employed|business → business).
 */
export class EmploymentDto {
  @ApiProperty({ example: 'salaried', enum: ['salaried', 'self_employed', 'business'], required: false })
  @IsOptional()
  @IsIn(['salaried', 'self_employed', 'business'])
  employmentType?: 'salaried' | 'self_employed' | 'business';

  @ApiProperty({ type: () => CurrentEmploymentDto, required: false })
  @IsOptional()
  @ValidateNested()
  @Type(() => CurrentEmploymentDto)
  currentEmployment?: CurrentEmploymentDto;

  @ApiProperty({ type: () => PreviousEmploymentDto, required: false })
  @IsOptional()
  @ValidateNested()
  @Type(() => PreviousEmploymentDto)
  previousEmployer?: PreviousEmploymentDto;

  @ApiProperty({ type: () => BusinessDetailsDto, required: false })
  @IsOptional()
  @ValidateNested()
  @Type(() => BusinessDetailsDto)
  business?: BusinessDetailsDto;
}

/**
 * Portfolio/reporting metadata only — not a scoring input. Supersedes the earlier
 * channel-selector version: the real form shows branch/sales-person/DSO/dealer/other
 * fields together rather than gated behind a single channel picker.
 */
export class AcquisitionChannelDto {
  @ApiProperty({ example: 'Walked into a Meezan branch after seeing a newspaper ad', required: false })
  @IsOptional()
  @IsString()
  howHeardAboutProduct?: string;

  @ApiProperty({ example: 'Gulberg Branch, Lahore', required: false })
  @IsOptional()
  @IsString()
  branchName?: string;

  @ApiProperty({ example: 'Ahmed Raza', required: false })
  @IsOptional()
  @IsString()
  salesPersonName?: string;

  @ApiProperty({ example: 'SP-1042', required: false })
  @IsOptional()
  @IsString()
  salesPersonCode?: string;

  @ApiProperty({ example: 'Bilal Khan', required: false })
  @IsOptional()
  @IsString()
  directSalesPersonName?: string;

  @ApiProperty({ example: 'DSO-2091', required: false })
  @IsOptional()
  @IsString()
  directSalesPersonCode?: string;

  @ApiProperty({ example: 'Toyota Sherbanks', required: false })
  @IsOptional()
  @IsString()
  dealerName?: string;

  @ApiProperty({ example: 'Referred by an existing customer', required: false })
  @IsOptional()
  @IsString()
  other?: string;
}

/** Bank Account Information — entirely new section, not in the earlier pass. */
export class BankAccountDto {
  @ApiProperty({ example: 'Meezan Bank', required: false })
  @IsOptional()
  @IsString()
  bankName?: string;

  @ApiProperty({ example: 'Gulberg Branch, Lahore', required: false })
  @IsOptional()
  @IsString()
  branch?: string;

  @ApiProperty({ example: '01234567890123', required: false })
  @IsOptional()
  @IsString()
  accountNumber?: string;

  @ApiProperty({ example: '2015-03-01', required: false })
  @IsOptional()
  @IsDateString()
  accountSince?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  hasCreditCard?: boolean;

  @ApiProperty({ example: 'HBL', required: false, description: 'Shown only when hasCreditCard is true.' })
  @IsOptional()
  @IsString()
  issuingBank?: string;

  @ApiProperty({ example: 300000, required: false, description: 'Shown only when hasCreditCard is true.' })
  @IsOptional()
  @IsNumber()
  creditLimit?: number;
}

/** One row of the repeatable existing-liabilities table. */
export class ExistingLiabilityDto {
  @ApiProperty({ example: 'loan', enum: ['loan', 'lease', 'mortgage'], required: false })
  @IsOptional()
  @IsIn(['loan', 'lease', 'mortgage'])
  type?: 'loan' | 'lease' | 'mortgage';

  @ApiProperty({ example: 'Bank Alfalah', required: false })
  @IsOptional()
  @IsString()
  lenderName?: string;

  @ApiProperty({ example: 800000, required: false })
  @IsOptional()
  @IsNumber()
  loanAmount?: number;

  @ApiProperty({ example: '2022-01-01', required: false })
  @IsOptional()
  @IsDateString()
  periodFrom?: string;

  @ApiProperty({ example: '2027-01-01', required: false })
  @IsOptional()
  @IsDateString()
  periodTo?: string;

  @ApiProperty({ example: 350000, required: false })
  @IsOptional()
  @IsNumber()
  outstandingAmount?: number;

  @ApiProperty({ example: 18000, required: false })
  @IsOptional()
  @IsNumber()
  installmentAmount?: number;
}

/** Other Assets & Existing Liabilities — entirely new section, not in the earlier pass. */
export class OtherAssetsAndLiabilitiesDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  otherAssetsOwned?: boolean;

  @ApiProperty({ example: 'Residential plot in DHA Phase 8', required: false, description: 'Shown only when otherAssetsOwned is true.' })
  @IsOptional()
  @IsString()
  assetsDescription?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  hasDrivingLicense?: boolean;

  @ApiProperty({ example: 'LHR-2019-0012345', required: false, description: 'Shown only when hasDrivingLicense is true.' })
  @IsOptional()
  @IsString()
  drivingLicenseNumber?: string;

  @ApiProperty({
    type: [ExistingLiabilityDto],
    required: false,
    description: 'Repeatable row table — zero rows is valid (N/A case).',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExistingLiabilityDto)
  existingLiabilities?: ExistingLiabilityDto[];
}

/** One character reference — the real form has exactly two of these blocks. */
export class ReferenceDto {
  @ApiProperty({ example: 'Kamran Sheikh', required: false })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiProperty({ example: 'Sheikh Muhammad Iqbal', required: false })
  @IsOptional()
  @IsString()
  fatherOrHusbandName?: string;

  @ApiProperty({ example: 'Friend', required: false })
  @IsOptional()
  @IsString()
  relationshipWithApplicant?: string;

  @ApiProperty({ example: '35201-1234567-1', required: false })
  @IsOptional()
  @IsString()
  cnic?: string;

  @ApiProperty({ example: 'House 8, Model Town, Lahore', required: false })
  @IsOptional()
  @IsString()
  residentialAddress?: string;

  @ApiProperty({ example: '042-111888999', required: false })
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiProperty({ example: '0301-2345678', required: false })
  @IsOptional()
  @IsString()
  cellNumber?: string;

  @ApiProperty({ example: 'Sheikh Enterprises, 12 Mall Road, Lahore', required: false })
  @IsOptional()
  @IsString()
  businessNameAndAddress?: string;

  @ApiProperty({ example: '042-111999000', required: false })
  @IsOptional()
  @IsString()
  businessPhone?: string;

  @ApiProperty({ example: '042-111999001', required: false })
  @IsOptional()
  @IsString()
  businessFax?: string;
}

/** Compliance disclosure — intended as a manual-review gate, not a score input. Not yet enforced anywhere. */
export class RelatedPartyDeclarationDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  hasRelatedPartyAtBank?: boolean;

  @ApiProperty({ example: 'Spouse works at Meezan Bank, branch ops', required: false })
  @IsOptional()
  @IsString()
  relationDescription?: string;
}

/** Property Collateral Data (providers.md Ch.12C) — used for Home Loan's Loan-to-Value ratio. */
export class PropertyDetailsDto {
  @ApiProperty({ example: 25000000 })
  @IsNumber()
  propertyValue!: number;

  @ApiProperty({ example: 'house', enum: ['house', 'apartment', 'plot'] })
  @IsIn(['house', 'apartment', 'plot'])
  propertyType!: 'house' | 'apartment' | 'plot';

  @ApiProperty({ example: 'Lahore', description: 'City / location' })
  @IsString()
  @IsNotEmpty()
  location!: string;

  @ApiProperty({ example: 500, description: 'Area (local unit — e.g. sq. yards or marla)' })
  @IsNumber()
  propertyArea!: number;

  @ApiProperty({ example: 'freehold' })
  @IsString()
  @IsNotEmpty()
  ownershipType!: string;
}

export class ScoringRequestDto {
  @ApiProperty({
    example: '42101-1234567-1',
    description: 'National ID / Customer Unique ID',
  })
  @IsString()
  @IsNotEmpty()
  customerId!: string;

  @ApiProperty({
    type: [DataHolderConnectionDto],
    description: 'List of consented data holder connections',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => DataHolderConnectionDto)
  dataHolderConnections!: DataHolderConnectionDto[];

  @ApiProperty({
    type: [ScoringConsentDto],
    required: false,
    description:
      'Required when any dataHolderConnection has domain=banking. ' +
      'Each banking institution must have a granted consent with an unexpired unused AccessReceipt.',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ScoringConsentDto)
  consents?: ScoringConsentDto[];

  @ApiProperty({
    type: () => LoanContextDto,
    required: false,
    description:
      'Applicant-declared loan parameters (requested amount, declared monthly income, tenure). ' +
      'Used by the AI Core for DBR calculation and credit limit recommendations.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => LoanContextDto)
  loanContext?: LoanContextDto;

  @ApiProperty({
    type: () => ApplicantFinancialsDto,
    required: false,
    description:
      'SME Lending only (providers.md Ch.12A). Non-provider, application-time financial statements ' +
      '(balance sheet, income statement, cash flow, AR/AP aging) collected by the fintech from the ' +
      'applicant business — no Open Finance provider can supply this.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => ApplicantFinancialsDto)
  applicantFinancials?: ApplicantFinancialsDto;

  @ApiProperty({
    type: () => VehicleDetailsDto,
    required: false,
    description:
      'Car Loan only (providers.md Ch.12B). Non-provider, application-time vehicle/collateral data ' +
      'collected by the fintech from the applicant — used for the Loan-to-Value ratio.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => VehicleDetailsDto)
  vehicleDetails?: VehicleDetailsDto;

  @ApiProperty({
    type: () => PropertyDetailsDto,
    required: false,
    description:
      'Home Loan only (providers.md Ch.12C). Non-provider, application-time property/collateral data ' +
      'collected by the fintech from the applicant — used for the Loan-to-Value ratio.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => PropertyDetailsDto)
  propertyDetails?: PropertyDetailsDto;

  @ApiProperty({
    type: () => ApplicantIdentityDto,
    required: false,
    description: 'Meezan Ijarah gap report — collected for plumbing purposes, not yet consumed by scoring.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => ApplicantIdentityDto)
  applicantIdentity?: ApplicantIdentityDto;

  @ApiProperty({
    type: () => EmploymentDto,
    required: false,
    description: 'Meezan Ijarah gap report — collected for plumbing purposes, not yet consumed by scoring.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => EmploymentDto)
  employment?: EmploymentDto;

  @ApiProperty({
    type: () => AcquisitionChannelDto,
    required: false,
    description: 'Portfolio/reporting metadata only — not a scoring input.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => AcquisitionChannelDto)
  acquisitionChannel?: AcquisitionChannelDto;

  @ApiProperty({
    type: () => RelatedPartyDeclarationDto,
    required: false,
    description: 'Compliance disclosure, intended as a manual-review gate — not yet enforced anywhere.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => RelatedPartyDeclarationDto)
  relatedPartyDeclaration?: RelatedPartyDeclarationDto;

  @ApiProperty({
    type: () => BankAccountDto,
    required: false,
    description: 'Meezan Ijarah gap report — collected for plumbing purposes, not yet consumed by scoring.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => BankAccountDto)
  bankAccountInformation?: BankAccountDto;

  @ApiProperty({
    type: () => OtherAssetsAndLiabilitiesDto,
    required: false,
    description: 'Meezan Ijarah gap report — collected for plumbing purposes, not yet consumed by scoring.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => OtherAssetsAndLiabilitiesDto)
  otherAssetsAndLiabilities?: OtherAssetsAndLiabilitiesDto;

  @ApiProperty({
    type: [ReferenceDto],
    required: false,
    description: 'Meezan Ijarah gap report — the real form carries exactly two of these blocks.',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReferenceDto)
  references?: ReferenceDto[];
}
