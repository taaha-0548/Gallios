import { Injectable } from '@nestjs/common';
import type {
  AggregatedData,
  PublicScoreResponse,
  UseCaseKey,
} from '@gallio/connector-contracts';
import type { AiCoreClientInterface } from './http-ai-core.client';

@Injectable()
export class StubAiCoreClient implements AiCoreClientInterface {
  async score(
    useCase: UseCaseKey,
    _aggregatedData: AggregatedData,
  ): Promise<Omit<PublicScoreResponse, 'correlationId'>> {
    const base = {
      explanation: `Stub assessment for ${useCase}.`,
      reason: 'stub_golden_mode',
    };
    switch (useCase) {
      case 'bnpl':
        return {
          ...base,
          riskAssessment: {
            recommendedCreditLimit: 75000,
            riskSegment: 'medium_risk',
            creditScore: 680,
            flags: [],
          },
        };
      case 'car_loan':
        return {
          ...base,
          riskAssessment: {
            creditScore: 720,
            recommendedLoanTenure: '48_months',
            riskSegment: 'low_risk',
            flags: [],
          },
        };
      case 'home_loan':
        return {
          ...base,
          riskAssessment: {
            creditScore: 750,
            recommendedLoanTenure: '240_months',
            debtBurdenRatio: 0.35,
            riskSegment: 'low_risk',
            flags: [],
          },
        };
      case 'sme_lending':
        return {
          ...base,
          riskAssessment: {
            smeCreditScore: 710,
            businessHealthScore: 85,
            riskSegment: 'low_risk',
            flags: [],
          },
        };
      default:
        return { ...base, riskAssessment: {} };
    }
  }
}
