import { Injectable } from '@nestjs/common';
import type {
  AggregatedData,
  ApplicantFinancials,
  DataDomainKey,
  DomainAggregate,
  LoanContext,
  NormalizedFragment,
  PropertyDetails,
  UseCaseKey,
  VehicleDetails,
} from '@gallio/connector-contracts';
import { getDomains } from '@gallio/use-case-config';

export interface FetchResultItem {
  domain: DataDomainKey;
  institutionId: string;
  fragment: NormalizedFragment | null;
}

/**
 * Non-provider, application-time data (providers.md Ch.12) passed through from
 * the scoring request verbatim — none of the 8 providers can supply it.
 */
export interface ApplicationData {
  loanContext?: LoanContext;
  applicantFinancials?: ApplicantFinancials;
  vehicleDetails?: VehicleDetails;
  propertyDetails?: PropertyDetails;
}

@Injectable()
export class AggregationService {
  aggregate(
    useCase: UseCaseKey,
    customerId: string,
    correlationId: string,
    results: FetchResultItem[],
    applicationData?: ApplicationData,
  ): AggregatedData {
    const required = getDomains(useCase);
    const degraded: DataDomainKey[] = [];
    const out: AggregatedData = {
      schemaVersion: 1,
      correlationId,
      useCase,
      fetchedAt: new Date().toISOString(),
      subjectContext: {
        customerId,
        subjectType: customerId.startsWith('NTN-') ? 'business' : 'individual',
      },
      degraded_domains: [],
    };

    if (applicationData?.loanContext) {
      out.loanContext = applicationData.loanContext;
    }
    if (applicationData?.applicantFinancials) {
      out.applicantFinancials = applicationData.applicantFinancials;
    }
    if (applicationData?.vehicleDetails) {
      out.vehicleDetails = applicationData.vehicleDetails;
    }
    if (applicationData?.propertyDetails) {
      out.propertyDetails = applicationData.propertyDetails;
    }

    for (const domain of required) {
      const domainResults = results.filter(
        (r) => r.domain === domain && r.fragment,
      );
      const successful = domainResults.filter(
        (r) =>
          r.fragment &&
          r.fragment.holderStatus.sharingAllowed &&
          r.fragment.holderStatus.accountMatch,
      );
      if (successful.length === 0) {
        degraded.push(domain);
        continue;
      }
      const institutions = successful
        .map((r) => ({
          institutionId: r.institutionId,
          holderStatus: r.fragment!.holderStatus,
          features: r.fragment!.features,
        }))
        .sort((a, b) => a.institutionId.localeCompare(b.institutionId));
      const aggregate: DomainAggregate = { institutions };
      aggregate.rollup = this.rollup(domain, institutions);
      (out as Record<string, unknown>)[domain] = aggregate;
    }
    out.degraded_domains = degraded;
    return out;
  }

  private rollup(
    domain: DataDomainKey,
    institutions: DomainAggregate['institutions'],
  ): Record<string, unknown> | undefined {
    if (domain === 'banking') {
      let totalBalance = 0;
      let monthlyIncomeEstimate = 0;
      let monthlyDebtService = 0;
      for (const i of institutions) {
        const f = i.features;
        totalBalance += Number(f.totalBalance ?? this.sumAccounts(f, 'currentBalance'));
        monthlyIncomeEstimate += Number(f.monthlyIncomeEstimate ?? 0);
        monthlyDebtService += Number(f.monthlyDebtService ?? 0);
      }
      return {
        institutionCount: institutions.length,
        totalBalance,
        monthlyIncomeEstimate,
        monthlyDebtService,
      };
    }
    if (domain === 'wallet') {
      let totalAvgBalance = 0;
      let totalAvgMonthlyInflow = 0;
      let totalAvgMonthlyOutflow = 0;
      for (const i of institutions) {
        const wallets = (i.features.wallets as Record<string, unknown>[]) ?? [];
        for (const w of wallets) {
          totalAvgBalance += Number(w.avgBalance ?? 0);
          totalAvgMonthlyInflow += Number(w.avgMonthlyInflow ?? 0);
          totalAvgMonthlyOutflow += Number(w.avgMonthlyOutflow ?? 0);
        }
      }
      return {
        institutionCount: institutions.length,
        totalAvgBalance,
        totalAvgMonthlyInflow,
        totalAvgMonthlyOutflow,
      };
    }
    if (institutions.length === 1) {
      return { institutionCount: 1 };
    }
    return { institutionCount: institutions.length };
  }

  private sumAccounts(
    features: Record<string, unknown>,
    field: string,
  ): number {
    const accounts = (features.accounts as Record<string, unknown>[]) ?? [];
    return accounts.reduce((s, a) => s + Number(a[field] ?? 0), 0);
  }
}
