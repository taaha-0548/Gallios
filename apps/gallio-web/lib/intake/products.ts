// apps/gallio-web/lib/intake/products.ts — the four loan products an application can be for, what each one needs from
// the applicant, and how the intake form maps onto what the backend stores and what scoring expects.
import type { BackendUseCase, ProductDetails } from '@/lib/types/case';
import type { IntakeFormState } from './types';

export interface ProductInfo {
  key: BackendUseCase;
  label: string;
  summary: string;
  /** Plain statement of what the extra step collects, shown on the product card. */
  needs: string;
  minAmountPKR: number;
  maxAmountPKR: number;
  tenureOptionsMonths: number[];
  /** Segment tenure caps are a Personal Finance policy; the long-term home loan is outside it. */
  segmentTenureCap: boolean;
}

export const PRODUCTS: ProductInfo[] = [
  {
    key: 'bnpl',
    label: 'BNPL',
    summary: 'Buy now, pay later: a short instalment plan for a purchase.',
    needs: 'Scored on bank, wallet, bureau and telco data. Optionally note the merchant and the item.',
    minAmountPKR: 10_000,
    maxAmountPKR: 1_000_000,
    tenureOptionsMonths: [3, 6, 9, 12, 18, 24],
    segmentTenureCap: true,
  },
  {
    key: 'car_loan',
    label: 'Car loan',
    summary: 'Financing for a new or used vehicle.',
    needs: 'Vehicle make, model, year, price and down payment.',
    minAmountPKR: 300_000,
    maxAmountPKR: 15_000_000,
    tenureOptionsMonths: [12, 24, 36, 48, 60, 84],
    segmentTenureCap: true,
  },
  {
    key: 'home_loan',
    label: 'Home loan',
    summary: 'Long-term financing to buy a house, apartment or plot.',
    needs: 'Property type, location, area, ownership and value.',
    minAmountPKR: 1_000_000,
    maxAmountPKR: 100_000_000,
    tenureOptionsMonths: [60, 120, 180, 240],
    segmentTenureCap: false,
  },
  {
    key: 'sme_lending',
    label: 'SME lending',
    summary: 'Working-capital or term finance for a registered business.',
    needs: 'Business registration number and the business financials (revenue, profit, assets, liabilities).',
    minAmountPKR: 500_000,
    maxAmountPKR: 100_000_000,
    tenureOptionsMonths: [12, 24, 36, 48, 60],
    segmentTenureCap: true,
  },
];

export function productInfo(useCase: BackendUseCase | null): ProductInfo | null {
  return PRODUCTS.find((p) => p.key === useCase) ?? null;
}

/** What scoring and consent identify the applicant by: the business registration number for SME lending, else the CNIC. */
export function customerIdFor(form: IntakeFormState): string {
  return form.useCase === 'sme_lending' ? form.business.brn.trim() : form.cnic.trim();
}

const ZERO_AGING = { current: 0, days30: 0, days60: 0, days90Plus: 0 };

/** The product's scoring inputs, in the shape platform-core's scoring request takes. */
export function productDetailsFromForm(form: IntakeFormState): ProductDetails {
  if (form.useCase === 'car_loan') {
    const v = form.vehicle;
    return {
      vehicleDetails: {
        vehiclePrice: v.vehiclePricePKR,
        make: v.make.trim(),
        model: v.model.trim(),
        yearOfManufacture: v.yearOfManufacture,
        downPaymentAmount: v.downPaymentPKR,
        vehicleUse: v.vehicleUse,
        natureOfVehicle: v.natureOfVehicle,
      },
    };
  }
  if (form.useCase === 'home_loan') {
    const p = form.property;
    return {
      propertyDetails: {
        propertyValue: p.propertyValuePKR,
        propertyType: p.propertyType,
        location: p.location.trim(),
        propertyArea: p.areaSqYd,
        ownershipType: p.ownershipType,
      },
    };
  }
  if (form.useCase === 'sme_lending') {
    const b = form.business;
    return {
      applicantFinancials: {
        totalAssets: b.totalAssetsPKR,
        currentAssets: b.currentAssetsPKR,
        totalLiabilities: b.totalLiabilitiesPKR,
        currentLiabilities: b.currentLiabilitiesPKR,
        shareholderEquity: b.shareholderEquityPKR,
        totalRevenue: b.totalRevenuePKR,
        netProfit: b.netProfitPKR,
        operatingCashFlow: b.operatingCashFlowPKR,
        // Receivable and payable ageing is not asked at intake (it comes from the borrower's ledgers): neutral zeros.
        arAging: { ...ZERO_AGING },
        apAging: { ...ZERO_AGING },
      },
    };
  }
  return {};
}

/** The body of POST /v1/applications. */
export function buildCreateRequest(form: IntakeFormState) {
  if (!form.useCase) throw new Error('Choose a loan product first.');
  return {
    useCase: form.useCase,
    applicantName: form.fullName.trim(),
    customerId: customerIdFor(form),
    segment: form.segment,
    amountPKR: Math.round(form.requestedAmountPKR),
    tenureMonths: form.tenureMonths,
    payload: { form, productDetails: productDetailsFromForm(form) },
  };
}
