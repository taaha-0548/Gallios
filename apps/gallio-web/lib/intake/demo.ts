// apps/gallio-web/lib/intake/demo.ts — fill the intake form from one of the people the provider databases are seeded with
// (lib/demoApplicants.ts), so an application created in a demo can actually be scored against real provider data.
import { DEMO_APPLICANTS, type DemoApplicant } from '@/lib/demoApplicants';
import type { IntakeFormState } from './types';

export function findDemoApplicant(cnic: string): DemoApplicant | undefined {
  return DEMO_APPLICANTS.find((a) => a.cnic === cnic);
}

/** The form fields a demo applicant fills in. For SME lending it also fills the business, when that person owns one. */
export function demoApplicantPatch(applicant: DemoApplicant, form: IntakeFormState): Partial<IntakeFormState> {
  const patch: Partial<IntakeFormState> = {
    fullName: applicant.name,
    cnic: applicant.cnic,
    dateOfBirth: applicant.dateOfBirth,
    phone: applicant.phone,
    email: applicant.email,
    segment: applicant.segment,
    currentAddress: `${applicant.city}, Pakistan`,
    employmentType: applicant.employmentType,
    employerName: applicant.employer,
    employmentStartDate: applicant.employmentStart,
    grossMonthlyIncomePKR: applicant.monthlyIncome,
    monthlyDeductionsPKR: 0,
  };
  const biz = applicant.business;
  if (biz) {
    // Plausible financials scaled from the declared turnover: demo data, not the borrower's accounts.
    const revenue = biz.annualTurnover;
    patch.business = {
      ...form.business,
      brn: biz.brn,
      companyName: biz.name,
      totalRevenuePKR: revenue,
      netProfitPKR: Math.round(revenue * 0.11),
      operatingCashFlowPKR: Math.round(revenue * 0.1),
      totalAssetsPKR: Math.round(revenue * 0.8),
      currentAssetsPKR: Math.round(revenue * 0.5),
      totalLiabilitiesPKR: Math.round(revenue * 0.35),
      currentLiabilitiesPKR: Math.round(revenue * 0.25),
      shareholderEquityPKR: Math.round(revenue * 0.45),
    };
  }
  return patch;
}
