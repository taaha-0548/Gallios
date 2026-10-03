import { describe, it, expect } from 'vitest';
import {
  validateStep,
  getConsistencyWarnings,
  netMonthlyIncome,
  STEP_APPLICANT,
  STEP_EMPLOYMENT,
  STEP_FINANCING,
  STEP_INCOME,
  STEP_PRODUCT,
  STEP_PRODUCT_DETAILS,
  STEP_RESIDENCE,
  STEP_REVIEW,
} from './validation';
import { DEFAULT_INTAKE_FORM } from './types';
import { buildCreateRequest, customerIdFor, productDetailsFromForm } from './products';

describe('validateStep', () => {
  it('requires a loan product', () => {
    expect(validateStep(STEP_PRODUCT, DEFAULT_INTAKE_FORM).useCase).toBeDefined();
    expect(validateStep(STEP_PRODUCT, { ...DEFAULT_INTAKE_FORM, useCase: 'car_loan' }).useCase).toBeUndefined();
  });

  it('rejects a CNIC that does not match the required format', () => {
    const errors = validateStep(STEP_APPLICANT, { ...DEFAULT_INTAKE_FORM, fullName: 'Test', dateOfBirth: '1990-01-01', phone: '0300-1234567', cnic: '12345' });
    expect(errors.cnic).toBeDefined();
  });

  it('accepts a correctly-formatted CNIC', () => {
    const errors = validateStep(STEP_APPLICANT, {
      ...DEFAULT_INTAKE_FORM,
      fullName: 'Test',
      dateOfBirth: '1990-01-01',
      phone: '0300-1234567',
      cnic: '42101-1234567-1',
    });
    expect(errors.cnic).toBeUndefined();
  });

  it('requires monthly rent when residential status is rented', () => {
    const errors = validateStep(STEP_RESIDENCE, { ...DEFAULT_INTAKE_FORM, currentAddress: '123 Main St', residentialStatus: 'rented', monthlyRentPKR: 0 });
    expect(errors.monthlyRentPKR).toBeDefined();
  });

  it('does not require rent when residential status is owned', () => {
    const errors = validateStep(STEP_RESIDENCE, { ...DEFAULT_INTAKE_FORM, currentAddress: '123 Main St', residentialStatus: 'owned', monthlyRentPKR: 0 });
    expect(errors.monthlyRentPKR).toBeUndefined();
  });

  it('requires an employer name', () => {
    expect(validateStep(STEP_EMPLOYMENT, { ...DEFAULT_INTAKE_FORM, employerName: '' }).employerName).toBeDefined();
  });

  it('rejects deductions greater than gross income', () => {
    const errors = validateStep(STEP_INCOME, { ...DEFAULT_INTAKE_FORM, grossMonthlyIncomePKR: 100000, monthlyDeductionsPKR: 150000 });
    expect(errors.monthlyDeductionsPKR).toBeDefined();
  });

  it('rejects a requested amount below the product minimum', () => {
    const errors = validateStep(STEP_FINANCING, { ...DEFAULT_INTAKE_FORM, useCase: 'car_loan', requestedAmountPKR: 10000, purpose: 'Commute' });
    expect(errors.requestedAmountPKR).toBeDefined();
  });

  it('allows a home-loan amount that would be far too large for BNPL', () => {
    const form = { ...DEFAULT_INTAKE_FORM, requestedAmountPKR: 20_000_000, tenureMonths: 240, purpose: 'Home' };
    expect(validateStep(STEP_FINANCING, { ...form, useCase: 'home_loan' }).requestedAmountPKR).toBeUndefined();
    expect(validateStep(STEP_FINANCING, { ...form, useCase: 'bnpl', tenureMonths: 12 }).requestedAmountPKR).toBeDefined();
  });

  it('only accepts a tenure the product offers', () => {
    const form = { ...DEFAULT_INTAKE_FORM, useCase: 'home_loan' as const, requestedAmountPKR: 5_000_000, purpose: 'Home' };
    expect(validateStep(STEP_FINANCING, { ...form, tenureMonths: 24 }).tenureMonths).toBeDefined();
    expect(validateStep(STEP_FINANCING, { ...form, tenureMonths: 240 }).tenureMonths).toBeUndefined();
  });

  it('asks a car loan for the vehicle, a home loan for the property and an SME for the business', () => {
    expect(Object.keys(validateStep(STEP_PRODUCT_DETAILS, { ...DEFAULT_INTAKE_FORM, useCase: 'car_loan' }))).toEqual(
      expect.arrayContaining(['vehicleMake', 'vehicleModel', 'vehiclePrice']),
    );
    expect(Object.keys(validateStep(STEP_PRODUCT_DETAILS, { ...DEFAULT_INTAKE_FORM, useCase: 'home_loan' }))).toEqual(
      expect.arrayContaining(['propertyValue', 'propertyLocation', 'propertyArea']),
    );
    expect(Object.keys(validateStep(STEP_PRODUCT_DETAILS, { ...DEFAULT_INTAKE_FORM, useCase: 'sme_lending' }))).toEqual(
      expect.arrayContaining(['brn', 'totalRevenue', 'totalAssets']),
    );
    expect(validateStep(STEP_PRODUCT_DETAILS, { ...DEFAULT_INTAKE_FORM, useCase: 'bnpl' })).toEqual({});
  });

  it('rejects a down payment that is not less than the vehicle price', () => {
    const form = { ...DEFAULT_INTAKE_FORM, useCase: 'car_loan' as const, vehicle: { ...DEFAULT_INTAKE_FORM.vehicle, make: 'Toyota', model: 'Corolla', vehiclePricePKR: 3_000_000, downPaymentPKR: 3_000_000 } };
    expect(validateStep(STEP_PRODUCT_DETAILS, form).downPayment).toBeDefined();
  });

  it('requires both declarations on the final step', () => {
    const errors = validateStep(STEP_REVIEW, { ...DEFAULT_INTAKE_FORM, declarationInfoAccurate: false, declarationConsentToShare: false });
    expect(errors.declarationInfoAccurate).toBeDefined();
    expect(errors.declarationConsentToShare).toBeDefined();
  });
});

describe('getConsistencyWarnings', () => {
  it('warns when declared age falls outside the usual 18-70 range', () => {
    const warnings = getConsistencyWarnings({ ...DEFAULT_INTAKE_FORM, dateOfBirth: '2015-01-01' });
    expect(warnings.some((w) => w.step === STEP_APPLICANT)).toBe(true);
  });

  it('does not warn for a plausible working-age date of birth', () => {
    const warnings = getConsistencyWarnings({ ...DEFAULT_INTAKE_FORM, dateOfBirth: '1990-01-01' });
    expect(warnings.some((w) => w.step === STEP_APPLICANT)).toBe(false);
  });

  it('warns when rented but no rent declared', () => {
    const warnings = getConsistencyWarnings({ ...DEFAULT_INTAKE_FORM, residentialStatus: 'rented', monthlyRentPKR: 0 });
    expect(warnings.some((w) => w.step === STEP_RESIDENCE)).toBe(true);
  });

  it('warns when a car loan asks for more than the vehicle price less the down payment', () => {
    const form = { ...DEFAULT_INTAKE_FORM, useCase: 'car_loan' as const, requestedAmountPKR: 3_000_000, vehicle: { ...DEFAULT_INTAKE_FORM.vehicle, vehiclePricePKR: 3_000_000, downPaymentPKR: 600_000 } };
    expect(getConsistencyWarnings(form).some((w) => w.step === STEP_PRODUCT_DETAILS)).toBe(true);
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

describe('product payload', () => {
  it('scores a business by its registration number and a person by their CNIC', () => {
    const base = { ...DEFAULT_INTAKE_FORM, cnic: '42101-1234567-1', business: { ...DEFAULT_INTAKE_FORM.business, brn: 'BRN-424012222224' } };
    expect(customerIdFor({ ...base, useCase: 'sme_lending' })).toBe('BRN-424012222224');
    expect(customerIdFor({ ...base, useCase: 'car_loan' })).toBe('42101-1234567-1');
  });

  it('builds the vehicle, property or financials the backend scoring request expects', () => {
    const car = productDetailsFromForm({ ...DEFAULT_INTAKE_FORM, useCase: 'car_loan', vehicle: { ...DEFAULT_INTAKE_FORM.vehicle, make: 'Toyota', model: 'Corolla', vehiclePricePKR: 4_000_000, downPaymentPKR: 800_000 } });
    expect(car.vehicleDetails).toMatchObject({ make: 'Toyota', model: 'Corolla', vehiclePrice: 4_000_000, downPaymentAmount: 800_000 });
    expect(productDetailsFromForm({ ...DEFAULT_INTAKE_FORM, useCase: 'home_loan' }).propertyDetails?.propertyType).toBe('house');
    expect(productDetailsFromForm({ ...DEFAULT_INTAKE_FORM, useCase: 'sme_lending' }).applicantFinancials?.arAging).toEqual({ current: 0, days30: 0, days60: 0, days90Plus: 0 });
    expect(productDetailsFromForm({ ...DEFAULT_INTAKE_FORM, useCase: 'bnpl' })).toEqual({});
  });

  it('refuses to build a request without a product', () => {
    expect(() => buildCreateRequest(DEFAULT_INTAKE_FORM)).toThrow();
  });
});
