// apps/gallio-web/lib/intake/validation.ts — brief §7.5: "Validate on blur,
// not on every keystroke; show errors inline with how to fix them." Plus
// the live consistency checks (non-blocking warnings), which are the part
// of the intake flow that's real and useful regardless of the missing ABL
// form (see lib/intake/types.ts's module comment).
//
// Steps: 1 product · 2 applicant · 3 residence · 4 employment · 5 income · 6 existing exposure · 7 financing request ·
// 8 product details · 9 bank accounts & consent · 10 documents · 11 review & submit.
import { productInfo } from './products';
import type { IntakeFormState } from './types';

export type StepErrors = Record<string, string>;

export const STEP_PRODUCT = 1;
export const STEP_APPLICANT = 2;
export const STEP_RESIDENCE = 3;
export const STEP_EMPLOYMENT = 4;
export const STEP_INCOME = 5;
export const STEP_FINANCING = 7;
export const STEP_PRODUCT_DETAILS = 8;
export const STEP_REVIEW = 11;

const money = (n: number) => `Rs ${n.toLocaleString()}`;

export function validateStep(step: number, form: IntakeFormState): StepErrors {
  const errors: StepErrors = {};

  if (step === STEP_PRODUCT) {
    if (!form.useCase) errors.useCase = 'Choose what the loan is for.';
  }

  if (step === STEP_APPLICANT) {
    if (!form.fullName.trim()) errors.fullName = 'Enter the applicant’s full name.';
    if (!/^\d{5}-\d{7}-\d$/.test(form.cnic)) errors.cnic = 'Enter a CNIC in the format 12345-1234567-1.';
    if (!form.dateOfBirth) errors.dateOfBirth = 'Enter a date of birth.';
    if (!/^0\d{3}-\d{7}$/.test(form.phone)) errors.phone = 'Enter a mobile number in the format 0390-1234567.';
  }

  if (step === STEP_RESIDENCE) {
    if (!form.currentAddress.trim()) errors.currentAddress = 'Enter the current address.';
    if (form.residentialStatus === 'rented' && form.monthlyRentPKR <= 0) {
      errors.monthlyRentPKR = 'Enter the monthly rent for a rented residence.';
    }
  }

  if (step === STEP_EMPLOYMENT) {
    if (!form.employerName.trim()) errors.employerName = form.employmentType === 'salaried' ? 'Enter the employer name.' : 'Enter the business name.';
    if (!form.employmentStartDate) errors.employmentStartDate = 'Enter the employment start date.';
  }

  if (step === STEP_INCOME) {
    if (form.grossMonthlyIncomePKR <= 0) errors.grossMonthlyIncomePKR = 'Enter a gross monthly income greater than zero.';
    if (form.monthlyDeductionsPKR > form.grossMonthlyIncomePKR) {
      errors.monthlyDeductionsPKR = 'Deductions cannot exceed gross income.';
    }
  }

  if (step === STEP_FINANCING) {
    const product = productInfo(form.useCase);
    const min = product?.minAmountPKR ?? 50_000;
    const max = product?.maxAmountPKR ?? 5_000_000;
    if (form.requestedAmountPKR < min) errors.requestedAmountPKR = `Minimum is ${money(min)}.`;
    if (form.requestedAmountPKR > max) errors.requestedAmountPKR = `Maximum is ${money(max)}.`;
    if (product && !product.tenureOptionsMonths.includes(form.tenureMonths)) errors.tenureMonths = 'Choose one of the tenures offered for this product.';
    if (!form.purpose.trim()) errors.purpose = 'Enter the purpose of financing.';
  }

  if (step === STEP_PRODUCT_DETAILS) {
    if (form.useCase === 'car_loan') {
      const v = form.vehicle;
      if (!v.make.trim()) errors.vehicleMake = 'Enter the vehicle make.';
      if (!v.model.trim()) errors.vehicleModel = 'Enter the vehicle model.';
      if (!Number.isInteger(v.yearOfManufacture) || v.yearOfManufacture < 1990 || v.yearOfManufacture > new Date().getFullYear() + 1) {
        errors.vehicleYear = 'Enter a model year between 1990 and next year.';
      }
      if (v.vehiclePricePKR <= 0) errors.vehiclePrice = 'Enter the vehicle price.';
      if (v.downPaymentPKR < 0 || v.downPaymentPKR >= v.vehiclePricePKR) errors.downPayment = 'The down payment must be less than the vehicle price.';
    }
    if (form.useCase === 'home_loan') {
      const p = form.property;
      if (p.propertyValuePKR <= 0) errors.propertyValue = 'Enter the property value.';
      if (!p.location.trim()) errors.propertyLocation = 'Enter where the property is.';
      if (p.areaSqYd <= 0) errors.propertyArea = 'Enter the property area in square yards.';
    }
    if (form.useCase === 'sme_lending') {
      const b = form.business;
      if (!/^BRN-[A-Za-z0-9]{6,}$/.test(b.brn.trim())) errors.brn = 'Enter the business registration number, for example BRN-424012222224.';
      if (b.totalRevenuePKR <= 0) errors.totalRevenue = 'Enter the annual revenue.';
      if (b.totalAssetsPKR <= 0) errors.totalAssets = 'Enter the total assets.';
      if (b.currentAssetsPKR > b.totalAssetsPKR) errors.currentAssets = 'Current assets cannot exceed total assets.';
      if (b.currentLiabilitiesPKR > b.totalLiabilitiesPKR) errors.currentLiabilities = 'Current liabilities cannot exceed total liabilities.';
    }
  }

  if (step === STEP_REVIEW) {
    if (!form.declarationInfoAccurate) errors.declarationInfoAccurate = 'Confirm the information provided is accurate.';
    if (!form.declarationConsentToShare) errors.declarationConsentToShare = 'Confirm consent to share data with ABL.';
  }

  return errors;
}

export interface ConsistencyWarning {
  step: number;
  message: string;
}

/** Non-blocking — shown as warning Callouts on the relevant step (brief §7.5). */
export function getConsistencyWarnings(form: IntakeFormState): ConsistencyWarning[] {
  const warnings: ConsistencyWarning[] = [];

  if (form.dateOfBirth) {
    const age = Math.floor((Date.now() - new Date(form.dateOfBirth).getTime()) / (365.25 * 24 * 60 * 60 * 1000));
    if (age < 18 || age > 70) {
      warnings.push({ step: STEP_APPLICANT, message: `Declared date of birth implies age ${age}, outside the usual 18–70 range for this product.` });
    }
  }

  if (form.employmentStartDate) {
    const years = (Date.now() - new Date(form.employmentStartDate).getTime()) / (365.25 * 24 * 60 * 60 * 1000);
    if (years < 0) warnings.push({ step: STEP_EMPLOYMENT, message: 'Employment start date is in the future.' });
  }

  const net = form.grossMonthlyIncomePKR - form.monthlyDeductionsPKR;
  if (form.grossMonthlyIncomePKR > 0 && net < form.grossMonthlyIncomePKR * 0.4) {
    warnings.push({ step: STEP_INCOME, message: `Net income (Rs ${net.toLocaleString()}) is unusually low relative to gross income, check deductions.` });
  }

  if (form.residentialStatus === 'rented' && form.monthlyRentPKR === 0) {
    warnings.push({ step: STEP_RESIDENCE, message: 'Residential status is "Rented" but no monthly rent was declared.' });
  }

  if (form.useCase === 'car_loan' && form.vehicle.vehiclePricePKR > 0 && form.requestedAmountPKR > form.vehicle.vehiclePricePKR - form.vehicle.downPaymentPKR) {
    warnings.push({ step: STEP_PRODUCT_DETAILS, message: `The requested ${money(form.requestedAmountPKR)} is more than the vehicle price less the down payment (${money(form.vehicle.vehiclePricePKR - form.vehicle.downPaymentPKR)}).` });
  }
  if (form.useCase === 'home_loan' && form.property.propertyValuePKR > 0 && form.requestedAmountPKR > form.property.propertyValuePKR) {
    warnings.push({ step: STEP_PRODUCT_DETAILS, message: 'The requested amount is more than the property value.' });
  }

  return warnings;
}

export function netMonthlyIncome(form: IntakeFormState): number {
  return Math.max(0, form.grossMonthlyIncomePKR - form.monthlyDeductionsPKR) + form.otherIncomePKR;
}
