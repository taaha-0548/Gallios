import { describe, it, expect } from 'vitest';
import { validateStep, getConsistencyWarnings, netMonthlyIncome } from './validation';
import { DEFAULT_INTAKE_FORM } from './types';

describe('validateStep', () => {
  it('rejects a CNIC that does not match the required format', () => {
    const errors = validateStep(1, { ...DEFAULT_INTAKE_FORM, fullName: 'Test', dateOfBirth: '1990-01-01', phone: '0300-1234567', cnic: '12345' });
    expect(errors.cnic).toBeDefined();
  });

  it('accepts a correctly-formatted CNIC', () => {
    const errors = validateStep(1, {
      ...DEFAULT_INTAKE_FORM,
      fullName: 'Test',
      dateOfBirth: '1990-01-01',
      phone: '0300-1234567',
      cnic: '42101-1234567-1',
    });
    expect(errors.cnic).toBeUndefined();
  });

  it('requires monthly rent when residential status is rented', () => {
    const errors = validateStep(2, { ...DEFAULT_INTAKE_FORM, currentAddress: '123 Main St', residentialStatus: 'rented', monthlyRentPKR: 0 });
    expect(errors.monthlyRentPKR).toBeDefined();
  });

  it('does not require rent when residential status is owned', () => {
    const errors = validateStep(2, { ...DEFAULT_INTAKE_FORM, currentAddress: '123 Main St', residentialStatus: 'owned', monthlyRentPKR: 0 });
    expect(errors.monthlyRentPKR).toBeUndefined();
  });

  it('rejects deductions greater than gross income', () => {
    const errors = validateStep(4, { ...DEFAULT_INTAKE_FORM, grossMonthlyIncomePKR: 100000, monthlyDeductionsPKR: 150000 });
    expect(errors.monthlyDeductionsPKR).toBeDefined();
  });

  it('rejects a requested amount below the minimum', () => {
    const errors = validateStep(6, { ...DEFAULT_INTAKE_FORM, requestedAmountPKR: 10000, purpose: 'Wedding' });
    expect(errors.requestedAmountPKR).toBeDefined();
  });

  it('requires both declarations on the final step', () => {
    const errors = validateStep(9, { ...DEFAULT_INTAKE_FORM, declarationInfoAccurate: false, declarationConsentToShare: false });
    expect(errors.declarationInfoAccurate).toBeDefined();
    expect(errors.declarationConsentToShare).toBeDefined();
  });
});

describe('getConsistencyWarnings', () => {
  it('warns when declared age falls outside the usual 18-70 range', () => {
    const warnings = getConsistencyWarnings({ ...DEFAULT_INTAKE_FORM, dateOfBirth: '2015-01-01' });
    expect(warnings.some((w) => w.step === 1)).toBe(true);
  });

  it('does not warn for a plausible working-age date of birth', () => {
    const warnings = getConsistencyWarnings({ ...DEFAULT_INTAKE_FORM, dateOfBirth: '1990-01-01' });
    expect(warnings.some((w) => w.step === 1)).toBe(false);
  });

  it('warns when rented but no rent declared', () => {
    const warnings = getConsistencyWarnings({ ...DEFAULT_INTAKE_FORM, residentialStatus: 'rented', monthlyRentPKR: 0 });
    expect(warnings.some((w) => w.step === 2)).toBe(true);
  });
});

describe('netMonthlyIncome', () => {
  it('subtracts deductions and adds other income', () => {
    expect(netMonthlyIncome({ ...DEFAULT_INTAKE_FORM, grossMonthlyIncomePKR: 100000, monthlyDeductionsPKR: 10000, otherIncomePKR: 5000 })).toBe(95000);
  });

  it('never goes negative even if deductions exceed gross', () => {
    expect(netMonthlyIncome({ ...DEFAULT_INTAKE_FORM, grossMonthlyIncomePKR: 50000, monthlyDeductionsPKR: 80000, otherIncomePKR: 0 })).toBe(0);
  });
});
