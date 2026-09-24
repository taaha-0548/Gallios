import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  assertHasIdentity,
  wantsInclude,
  BaseExportQueryDto,
  InvestorEntity,
  InvestmentAccountEntity,
  InvestmentHoldingEntity,
  DomainExportService,
} from '@gallio/provider-common';

@Injectable()
export class ExportService extends DomainExportService {
  constructor(
    @InjectRepository(InvestorEntity)
    private readonly investors: Repository<InvestorEntity>,
    @InjectRepository(InvestmentAccountEntity)
    private readonly accounts: Repository<InvestmentAccountEntity>,
    @InjectRepository(InvestmentHoldingEntity)
    private readonly holdings: Repository<InvestmentHoldingEntity>,
  ) {
    super();
  }

  async export(dto: BaseExportQueryDto) {
    assertHasIdentity(dto);
    const investor = await this.findInvestor(dto);
    if (!investor) throw new Error('NOT_FOUND');

    const result: Record<string, unknown> = {
      provider_id: process.env.PROVIDER_ID ?? 'INV001',
      provider_name: process.env.PROVIDER_NAME ?? 'Investment Provider',
      identity: {
        cnic: investor.cnic,
        brn: investor.business_registration_number,
        registration_date: investor.registration_date,
        investor_status: investor.investor_status,
      },
    };

    if (wantsInclude(dto, 'investment_accounts') || wantsInclude(dto, 'holdings')) {
      const accounts = await this.accounts.find({
        where: { investor_id: investor.investor_id },
      });
      const out = [];
      for (const a of accounts) {
        const row: Record<string, unknown> = {
          investment_account_id: a.investment_account_id,
          account_number: a.account_number,
          account_type: a.account_type,
          opened_date: a.opened_date,
          account_status: a.account_status,
        };
        if (wantsInclude(dto, 'holdings')) {
          row.holdings = await this.holdings.find({
            where: { investment_account_id: a.investment_account_id },
          });
          const holdings = row.holdings as InvestmentHoldingEntity[];
          row.portfolio_value = holdings.reduce(
            (s, h) => s + Number(h.current_value ?? 0),
            0,
          );
        }
        out.push(row);
      }
      result.investment_accounts = out;
    }

    return result;
  }

  private findInvestor(dto: BaseExportQueryDto) {
    if (dto.cnic) {
      return this.investors.findOne({ where: { cnic: dto.cnic } });
    }
    if (dto.brn) {
      return this.investors.findOne({
        where: { business_registration_number: dto.brn },
      });
    }
    return null;
  }
}
