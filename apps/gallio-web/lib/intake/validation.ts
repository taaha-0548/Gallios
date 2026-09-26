// apps/gallio-web/lib/intake/validation.ts — brief §7.5: "Validate on blur,
// not on every keystroke; show errors inline with how to fix them." Plus
// the live consistency checks (non-blocking warnings), which are the part
// of the intake flow that's real and useful regardless of the missing ABL
// form (see lib/intake/types.ts's module comment).
import type { IntakeFormState } from './types';

export type StepErrors = Record<string, string>;

export function validateStep(step: number, form: IntakeFormState): StepErrors {
  const errors: StepErrors = {};

  if (step === 1) {
    if (!form.fullName.trim()) errors.fullName = 'Enter the applicant’s full name.';
    if (!/^\d{5}-\d{7}-\d$/.test(form.cnic)) errors.cnic = 'Enter a CNIC in the format 12345-1234567-1.';
    if (!form.dateOfBirth) errors.dateOfBirth = 'Enter a date of birth.';
    if (!/^0\d{3}-\d{7}$/.test(form.phone)) errors.phone = 'Enter a mobile number in the format 0300-1234567.';
  }

  if (step === 2) {
    if (!form.currentAddress.trim()) errors.currentAddress = 'Enter the current address.';
    if (form.residentialStatus === 'rented' && form.monthlyRentPKR <= 0) {
      errors.monthlyRentPKR = 'Enter the monthly rent for a rented residence.';
    }
  }

  if (step === 3) {
    if (!form.employerName.trim()) errors.employerName = form.employmentType === 'salaried' ? 'Enter the employer name.' : 'Enter the business name.';
    if (!form.employmentStartDate) errors.employmentStartDate = 'Enter the employment start date.';
  }

  if (step === 4) {
    if (form.grossMonthlyIncomePKR <= 0) errors.grossMonthlyIncomePKR = 'Enter a gross monthly income greater than zero.';
    if (form.monthlyDeductionsPKR > form.grossMonthlyIncomePKR) {
      errors.monthlyDeductionsPKR = 'Deductions cannot exceed gross income.';
    }
  }

  if (step === 6) {
    if (form.requestedAmountPKR < 50000) errors.requestedAmountPKR = 'Minimum is Rs 50,000.';
    if (form.requestedAmountPKR > 5000000) errors.requestedAmountPKR = 'Maximum is Rs 5,000,000.';
    if (!form.purpose.trim()) errors.purpose = 'Enter the purpose of financing.';
  }

  if (step === 9) {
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
      warnings.push({ step: 1, message: `Declared date of birth implies age ${age}, outside the usual 18–70 range for this product.` });
    }
  }

  if (form.employmentStartDate) {
    const years = (Date.now() - new Date(form.employmentStartDate).getTime()) / (365.25 * 24 * 60 * 60 * 1000);
    if (years < 0) warnings.push({ step: 3, message: 'Employment start date is in the future.' });
  }

  const net = form.grossMonthlyIncomePKR - form.monthlyDeductionsPKR;
  if (form.grossMonthlyIncomePKR > 0 && net < form.grossMonthlyIncomePKR * 0.4) {
    warnings.push({ step: 4, message: `Net income (Rs ${net.toLocaleString()}) is unusually low relative to gross income — check deductions.` });
  }

  if (form.residentialStatus === 'rented' && form.monthlyRentPKR === 0) {
    warnings.push({ step: 2, message: 'Residential status is "Rented" but no monthly rent was declared.' });
  }

  return warnings;
}

export function netMonthlyIncome(form: IntakeFormState): number {
  return Math.max(0, form.grossMonthlyIncomePKR - form.monthlyDeductionsPKR) + form.otherIncomePKR;
}
