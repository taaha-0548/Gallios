// Meezan Ijarah gap report — full form-state types, defaults, and the form-state → payload
// converter for the car_loan-only applicant-declared fields plumbed through ScoringPlayground.tsx.
// Not wired into scoring; ScoringRequestDto on platform-core is the source of truth for validation.
// Extracted from ScoringPlayground.tsx into its own module purely because the full field set
// (visually extracted from the real Meezan Car Ijarah form, page by page) made the inline version
// unwieldy — the rendering still lives in the component, this file only holds shape + conversion.
import type { CarLoanExtras } from "@/lib/api";

export interface VehicleDetailsFormState {
  vehiclePrice: string;
  make: string;
  model: string;
  yearOfManufacture: string;
  downPaymentAmount: string;
  vehicleUse: "" | "personal" | "commercial";
  securityDepositAmount: string;
  chargeRecoveryMethod: "" | "amortized_in_rental" | "front_loaded";
  natureOfVehicle: "" | "new" | "used_old";
  engineSize: string;
  colour: string;
  vehicleStatus: "" | "ready" | "booking";
  securityDepositPercent: string;
  residualValuePercent: string;
  residualValueAmount: string;
  repaymentPeriodYears: string;
}

export interface ApplicantIdentityFormState {
  isPakistaniNational: boolean;
  fatherOrHusbandName: string;
  mothersMaidenName: string;
  educationalQualification: string;
  institute: string;
  dateOfBirth: string;
  gender: "" | "male" | "female";
  maritalStatus: "" | "single" | "married" | "other";
  numSchoolGoingChildren: string;
  otherDependants: string;
  nicOld: string;
  ntn: string;
  currentResidentialAddress: string;
  residentialPhone: string;
  cellNumber: string;
  residentialStatus: "" | "owned_goodwill" | "rented" | "parents" | "other";
  accommodationType: "" | "house" | "apartment" | "portion" | "other";
  monthlyRent: string;
  accommodationAreaSize: string;
  residingAtCurrentAddressSince: string;
  residingInCitySince: string;
  permanentResidentialAddress: string;
}

export type LegalEntityOption =
  | ""
  | "proprietorship"
  | "partnership"
  | "private_limited"
  | "public_limited"
  | "government"
  | "other";

export type BusinessNatureOption = "" | "manufacturing" | "services" | "trading";

export interface CurrentEmploymentFormState {
  companyName: string;
  companyAddress: string;
  companyPhone: string;
  companyFax: string;
  employedSince: string;
  designation: string;
  totalCareerYears: string;
  employmentRangeFrom: string;
  employmentRangeTo: string;
  employmentStatus: "" | "permanent" | "contractual";
  legalEntity: LegalEntityOption;
  natureOfBusiness: BusinessNatureOption;
  grossSalary: string;
  netTakeHomeIncome: string;
  otherIncome: string;
  otherIncomeSource: string;
  spouseIncome: string;
}

export interface PreviousEmploymentFormState {
  companyName: string;
  address: string;
  phone: string;
  fax: string;
  employedFrom: string;
  employedTo: string;
  designation: string;
}

export interface BusinessDetailsFormState {
  companyName: string;
  address: string;
  phone: string;
  fax: string;
  natureOfBusinessPremises: "" | "shared" | "owned_goodwill" | "rented";
  rentPerMonth: string;
  legalEntity: LegalEntityOption;
  natureOfBusiness: BusinessNatureOption;
  businessDetails: string;
  overallBusinessExperienceYears: string;
  yearsInCurrentBusiness: string;
  ntn: string;
  netTakeHomeIncome: string;
  otherIncome: string;
  sourcesOfOtherIncome: string;
}

export interface EmploymentFormState {
  employmentType: "" | "salaried" | "self_employed" | "business";
  currentEmployment: CurrentEmploymentFormState;
  previousEmployer: PreviousEmploymentFormState;
  business: BusinessDetailsFormState;
}

export interface AcquisitionChannelFormState {
  howHeardAboutProduct: string;
  branchName: string;
  salesPersonName: string;
  salesPersonCode: string;
  directSalesPersonName: string;
  directSalesPersonCode: string;
  dealerName: string;
  other: string;
}

export interface RelatedPartyFormState {
  hasRelatedPartyAtBank: boolean;
  relationDescription: string;
}

export interface BankAccountFormState {
  bankName: string;
  branch: string;
  accountNumber: string;
  accountSince: string;
  hasCreditCard: boolean;
  issuingBank: string;
  creditLimit: string;
}

export interface LiabilityRowFormState {
  type: "" | "loan" | "lease" | "mortgage";
  lenderName: string;
  loanAmount: string;
  periodFrom: string;
  periodTo: string;
  outstandingAmount: string;
  installmentAmount: string;
}

export interface OtherAssetsAndLiabilitiesFormState {
  otherAssetsOwned: boolean;
  assetsDescription: string;
  hasDrivingLicense: boolean;
  drivingLicenseNumber: string;
  existingLiabilities: LiabilityRowFormState[];
}

export interface ReferenceFormState {
  name: string;
  fatherOrHusbandName: string;
  relationshipWithApplicant: string;
  cnic: string;
  residentialAddress: string;
  phone: string;
  cellNumber: string;
  businessNameAndAddress: string;
  businessPhone: string;
  businessFax: string;
}

export interface CarLoanDetailsFormState {
  vehicle: VehicleDetailsFormState;
  identity: ApplicantIdentityFormState;
  employment: EmploymentFormState;
  acquisitionChannel: AcquisitionChannelFormState;
  relatedParty: RelatedPartyFormState;
  bankAccount: BankAccountFormState;
  otherAssetsAndLiabilities: OtherAssetsAndLiabilitiesFormState;
  // The real form has exactly two fixed reference blocks — not a dynamic list.
  references: [ReferenceFormState, ReferenceFormState];
}

export const EMPTY_REFERENCE: ReferenceFormState = {
  name: "",
  fatherOrHusbandName: "",
  relationshipWithApplicant: "",
  cnic: "",
  residentialAddress: "",
  phone: "",
  cellNumber: "",
  businessNameAndAddress: "",
  businessPhone: "",
  businessFax: "",
};

export const EMPTY_LIABILITY_ROW: LiabilityRowFormState = {
  type: "",
  lenderName: "",
  loanAmount: "",
  periodFrom: "",
  periodTo: "",
  outstandingAmount: "",
  installmentAmount: "",
};

export const DEFAULT_CAR_LOAN_DETAILS: CarLoanDetailsFormState = {
  vehicle: {
    vehiclePrice: "",
    make: "",
    model: "",
    yearOfManufacture: "",
    downPaymentAmount: "",
    vehicleUse: "",
    securityDepositAmount: "",
    chargeRecoveryMethod: "",
    natureOfVehicle: "",
    engineSize: "",
    colour: "",
    vehicleStatus: "",
    securityDepositPercent: "",
    residualValuePercent: "",
    residualValueAmount: "",
    repaymentPeriodYears: "",
  },
  identity: {
    isPakistaniNational: false,
    fatherOrHusbandName: "",
    mothersMaidenName: "",
    educationalQualification: "",
    institute: "",
    dateOfBirth: "",
    gender: "",
    maritalStatus: "",
    numSchoolGoingChildren: "",
    otherDependants: "",
    nicOld: "",
    ntn: "",
    currentResidentialAddress: "",
    residentialPhone: "",
    cellNumber: "",
    residentialStatus: "",
    accommodationType: "",
    monthlyRent: "",
    accommodationAreaSize: "",
    residingAtCurrentAddressSince: "",
    residingInCitySince: "",
    permanentResidentialAddress: "",
  },
  employment: {
    employmentType: "",
    currentEmployment: {
      companyName: "",
      companyAddress: "",
      companyPhone: "",
      companyFax: "",
      employedSince: "",
      designation: "",
      totalCareerYears: "",
      employmentRangeFrom: "",
      employmentRangeTo: "",
      employmentStatus: "",
      legalEntity: "",
      natureOfBusiness: "",
      grossSalary: "",
      netTakeHomeIncome: "",
      otherIncome: "",
      otherIncomeSource: "",
      spouseIncome: "",
    },
    previousEmployer: {
      companyName: "",
      address: "",
      phone: "",
      fax: "",
      employedFrom: "",
      employedTo: "",
      designation: "",
    },
    business: {
      companyName: "",
      address: "",
      phone: "",
      fax: "",
      natureOfBusinessPremises: "",
      rentPerMonth: "",
      legalEntity: "",
      natureOfBusiness: "",
      businessDetails: "",
      overallBusinessExperienceYears: "",
      yearsInCurrentBusiness: "",
      ntn: "",
      netTakeHomeIncome: "",
      otherIncome: "",
      sourcesOfOtherIncome: "",
    },
  },
  acquisitionChannel: {
    howHeardAboutProduct: "",
    branchName: "",
    salesPersonName: "",
    salesPersonCode: "",
    directSalesPersonName: "",
    directSalesPersonCode: "",
    dealerName: "",
    other: "",
  },
  relatedParty: {
    hasRelatedPartyAtBank: false,
    relationDescription: "",
  },
  bankAccount: {
    bankName: "",
    branch: "",
    accountNumber: "",
    accountSince: "",
    hasCreditCard: false,
    issuingBank: "",
    creditLimit: "",
  },
  otherAssetsAndLiabilities: {
    otherAssetsOwned: false,
    assetsDescription: "",
    hasDrivingLicense: false,
    drivingLicenseNumber: "",
    existingLiabilities: [],
  },
  references: [{ ...EMPTY_REFERENCE }, { ...EMPTY_REFERENCE }],
};

function numberOrUndefined(v: string): number | undefined {
  if (v.trim() === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function compact(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== "") out[k] = v;
  }
  return out;
}

function isRowEmpty(row: Record<string, string>): boolean {
  return Object.values(row).every((v) => v.trim() === "");
}

// Converts sparse form state into the payload shape ScoringRequestDto expects. vehicleDetails
// is only emitted once every pre-existing required field (vehiclePrice/make/model/
// yearOfManufacture/downPaymentAmount) is filled — those fields were already required on
// VehicleDetailsDto before the fields were exposed in the UI, so a half-filled vehicle section
// is omitted entirely rather than sent and rejected by nested validation. Every other section is
// fully optional, so partial entries are sent as-is.
export function buildCarLoanExtras(details: CarLoanDetailsFormState): CarLoanExtras {
  const v = details.vehicle;
  const vehicleCoreFilled =
    numberOrUndefined(v.vehiclePrice) !== undefined &&
    v.make.trim() !== "" &&
    v.model.trim() !== "" &&
    numberOrUndefined(v.yearOfManufacture) !== undefined &&
    numberOrUndefined(v.downPaymentAmount) !== undefined;

  const vehicleDetails = vehicleCoreFilled
    ? compact({
        vehiclePrice: numberOrUndefined(v.vehiclePrice),
        make: v.make.trim(),
        model: v.model.trim(),
        yearOfManufacture: numberOrUndefined(v.yearOfManufacture),
        downPaymentAmount: numberOrUndefined(v.downPaymentAmount),
        vehicleUse: v.vehicleUse || undefined,
        securityDepositAmount: numberOrUndefined(v.securityDepositAmount),
        chargeRecoveryMethod: v.chargeRecoveryMethod || undefined,
        natureOfVehicle: v.natureOfVehicle || undefined,
        engineSize: v.engineSize.trim() || undefined,
        colour: v.colour.trim() || undefined,
        vehicleStatus: v.vehicleStatus || undefined,
        securityDepositPercent: numberOrUndefined(v.securityDepositPercent),
        residualValuePercent: numberOrUndefined(v.residualValuePercent),
        residualValueAmount: numberOrUndefined(v.residualValueAmount),
        repaymentPeriodYears: numberOrUndefined(v.repaymentPeriodYears),
      })
    : undefined;

  const i = details.identity;
  const applicantIdentity: Record<string, unknown> = {
    isPakistaniNational: i.isPakistaniNational,
    ...compact({
      fatherOrHusbandName: i.fatherOrHusbandName.trim() || undefined,
      mothersMaidenName: i.mothersMaidenName.trim() || undefined,
      educationalQualification: i.educationalQualification.trim() || undefined,
      institute: i.institute.trim() || undefined,
      dateOfBirth: i.dateOfBirth || undefined,
      gender: i.gender || undefined,
      maritalStatus: i.maritalStatus || undefined,
      numSchoolGoingChildren: numberOrUndefined(i.numSchoolGoingChildren),
      otherDependants: numberOrUndefined(i.otherDependants),
      nicOld: i.nicOld.trim() || undefined,
      ntn: i.ntn.trim() || undefined,
      currentResidentialAddress: i.currentResidentialAddress.trim() || undefined,
      residentialPhone: i.residentialPhone.trim() || undefined,
      cellNumber: i.cellNumber.trim() || undefined,
      residentialStatus: i.residentialStatus || undefined,
      accommodationType: i.accommodationType || undefined,
      accommodationAreaSize: numberOrUndefined(i.accommodationAreaSize),
      residingAtCurrentAddressSince: i.residingAtCurrentAddressSince || undefined,
      residingInCitySince: i.residingInCitySince || undefined,
      permanentResidentialAddress: i.permanentResidentialAddress.trim() || undefined,
    }),
  };
  if (i.residentialStatus === "rented") {
    const rent = numberOrUndefined(i.monthlyRent);
    if (rent !== undefined) applicantIdentity.monthlyRent = rent;
  }

  const e = details.employment;
  const employment: Record<string, unknown> = {};
  if (e.employmentType) employment.employmentType = e.employmentType;

  const isSalariedFlow = e.employmentType !== "self_employed" && e.employmentType !== "business";

  if (isSalariedFlow) {
    const ce = e.currentEmployment;
    const currentEmployment = compact({
      companyName: ce.companyName.trim() || undefined,
      companyAddress: ce.companyAddress.trim() || undefined,
      companyPhone: ce.companyPhone.trim() || undefined,
      companyFax: ce.companyFax.trim() || undefined,
      employedSince: ce.employedSince || undefined,
      designation: ce.designation.trim() || undefined,
      totalCareerYears: numberOrUndefined(ce.totalCareerYears),
      employmentRangeFrom: ce.employmentRangeFrom || undefined,
      employmentRangeTo: ce.employmentRangeTo || undefined,
      employmentStatus: ce.employmentStatus || undefined,
      legalEntity: ce.legalEntity || undefined,
      natureOfBusiness: ce.natureOfBusiness || undefined,
      grossSalary: numberOrUndefined(ce.grossSalary),
      netTakeHomeIncome: numberOrUndefined(ce.netTakeHomeIncome),
      otherIncome: numberOrUndefined(ce.otherIncome),
      spouseIncome: numberOrUndefined(ce.spouseIncome),
    });
    if (numberOrUndefined(ce.otherIncome) !== undefined && ce.otherIncomeSource.trim()) {
      currentEmployment.otherIncomeSource = ce.otherIncomeSource.trim();
    }
    if (Object.keys(currentEmployment).length) employment.currentEmployment = currentEmployment;

    const pe = e.previousEmployer;
    const previousEmployer = compact({
      companyName: pe.companyName.trim() || undefined,
      address: pe.address.trim() || undefined,
      phone: pe.phone.trim() || undefined,
      fax: pe.fax.trim() || undefined,
      employedFrom: pe.employedFrom || undefined,
      employedTo: pe.employedTo || undefined,
      designation: pe.designation.trim() || undefined,
    });
    if (Object.keys(previousEmployer).length) employment.previousEmployer = previousEmployer;
  } else {
    const b = e.business;
    const business = compact({
      companyName: b.companyName.trim() || undefined,
      address: b.address.trim() || undefined,
      phone: b.phone.trim() || undefined,
      fax: b.fax.trim() || undefined,
      natureOfBusinessPremises: b.natureOfBusinessPremises || undefined,
      legalEntity: b.legalEntity || undefined,
      natureOfBusiness: b.natureOfBusiness || undefined,
      businessDetails: b.businessDetails.trim() || undefined,
      overallBusinessExperienceYears: numberOrUndefined(b.overallBusinessExperienceYears),
      yearsInCurrentBusiness: numberOrUndefined(b.yearsInCurrentBusiness),
      ntn: b.ntn.trim() || undefined,
      netTakeHomeIncome: numberOrUndefined(b.netTakeHomeIncome),
      otherIncome: numberOrUndefined(b.otherIncome),
    });
    if (b.natureOfBusinessPremises === "rented") {
      const rent = numberOrUndefined(b.rentPerMonth);
      if (rent !== undefined) business.rentPerMonth = rent;
    }
    if (numberOrUndefined(b.otherIncome) !== undefined && b.sourcesOfOtherIncome.trim()) {
      business.sourcesOfOtherIncome = b.sourcesOfOtherIncome.trim();
    }
    if (Object.keys(business).length) employment.business = business;
  }

  const c = details.acquisitionChannel;
  const acquisitionChannel = compact({
    howHeardAboutProduct: c.howHeardAboutProduct.trim() || undefined,
    branchName: c.branchName.trim() || undefined,
    salesPersonName: c.salesPersonName.trim() || undefined,
    salesPersonCode: c.salesPersonCode.trim() || undefined,
    directSalesPersonName: c.directSalesPersonName.trim() || undefined,
    directSalesPersonCode: c.directSalesPersonCode.trim() || undefined,
    dealerName: c.dealerName.trim() || undefined,
    other: c.other.trim() || undefined,
  });

  const relatedPartyDeclaration: Record<string, unknown> = {
    hasRelatedPartyAtBank: details.relatedParty.hasRelatedPartyAtBank,
  };
  if (details.relatedParty.hasRelatedPartyAtBank && details.relatedParty.relationDescription.trim()) {
    relatedPartyDeclaration.relationDescription = details.relatedParty.relationDescription.trim();
  }

  const ba = details.bankAccount;
  const bankAccountInformation: Record<string, unknown> = {
    hasCreditCard: ba.hasCreditCard,
    ...compact({
      bankName: ba.bankName.trim() || undefined,
      branch: ba.branch.trim() || undefined,
      accountNumber: ba.accountNumber.trim() || undefined,
      accountSince: ba.accountSince || undefined,
    }),
  };
  if (ba.hasCreditCard) {
    if (ba.issuingBank.trim()) bankAccountInformation.issuingBank = ba.issuingBank.trim();
    const limit = numberOrUndefined(ba.creditLimit);
    if (limit !== undefined) bankAccountInformation.creditLimit = limit;
  }

  const oal = details.otherAssetsAndLiabilities;
  const otherAssetsAndLiabilities: Record<string, unknown> = {
    otherAssetsOwned: oal.otherAssetsOwned,
    hasDrivingLicense: oal.hasDrivingLicense,
  };
  if (oal.otherAssetsOwned && oal.assetsDescription.trim()) {
    otherAssetsAndLiabilities.assetsDescription = oal.assetsDescription.trim();
  }
  if (oal.hasDrivingLicense && oal.drivingLicenseNumber.trim()) {
    otherAssetsAndLiabilities.drivingLicenseNumber = oal.drivingLicenseNumber.trim();
  }
  const liabilities = oal.existingLiabilities
    .filter((row) => !isRowEmpty({ ...row }))
    .map((row) =>
      compact({
        type: row.type || undefined,
        lenderName: row.lenderName.trim() || undefined,
        loanAmount: numberOrUndefined(row.loanAmount),
        periodFrom: row.periodFrom || undefined,
        periodTo: row.periodTo || undefined,
        outstandingAmount: numberOrUndefined(row.outstandingAmount),
        installmentAmount: numberOrUndefined(row.installmentAmount),
      })
    );
  if (liabilities.length) otherAssetsAndLiabilities.existingLiabilities = liabilities;

  const references = details.references
    .map((r) =>
      compact({
        name: r.name.trim() || undefined,
        fatherOrHusbandName: r.fatherOrHusbandName.trim() || undefined,
        relationshipWithApplicant: r.relationshipWithApplicant.trim() || undefined,
        cnic: r.cnic.trim() || undefined,
        residentialAddress: r.residentialAddress.trim() || undefined,
        phone: r.phone.trim() || undefined,
        cellNumber: r.cellNumber.trim() || undefined,
        businessNameAndAddress: r.businessNameAndAddress.trim() || undefined,
        businessPhone: r.businessPhone.trim() || undefined,
        businessFax: r.businessFax.trim() || undefined,
      })
    );
  const referencesHaveData = references.some((r) => Object.keys(r).length > 0);

  return {
    ...(vehicleDetails ? { vehicleDetails } : {}),
    applicantIdentity,
    ...(Object.keys(employment).length ? { employment } : {}),
    ...(Object.keys(acquisitionChannel).length ? { acquisitionChannel } : {}),
    relatedPartyDeclaration,
    bankAccountInformation,
    otherAssetsAndLiabilities,
    ...(referencesHaveData ? { references } : {}),
  };
}
