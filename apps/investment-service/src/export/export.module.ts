import { Injectable, Module, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  INVESTMENT_ENTITIES,
  DatabaseModule,
  InvestorEntity,
  InvestmentAccountEntity,
  InvestmentHoldingEntity,
  TEST_CNIC,
  DomainExportService,
  ExportController,
  seedInvestmentPersonas,
  generatePersonas,
  personaCountFromEnv,
} from '@gallio/provider-common';
import { ExportService } from './export.service.js';

@Injectable()
class InvestmentSeedRunner implements OnModuleInit {
  constructor(
    @InjectRepository(InvestorEntity)
    private readonly investors: Repository<InvestorEntity>,
    @InjectRepository(InvestmentAccountEntity)
    private readonly accounts: Repository<InvestmentAccountEntity>,
    @InjectRepository(InvestmentHoldingEntity)
    private readonly holdings: Repository<InvestmentHoldingEntity>,
    private readonly dataSource: DataSource,
  ) {}

  /** SEED_PERSONAS=100 adds the synthetic applicants (see seed/personas.ts); unset leaves only the original identity. */
  private async seedPersonas() {
    const count = personaCountFromEnv();
    if (count === 0) return;
    const ds = this.dataSource;
    await seedInvestmentPersonas({ investors: ds.getRepository(InvestorEntity), accounts: ds.getRepository(InvestmentAccountEntity), holdings: ds.getRepository(InvestmentHoldingEntity) }, generatePersonas(count));
  }

  async onModuleInit() {
    if (process.env.SEED_ON_STARTUP !== 'true') return;
    await this.seedPersonas();
    let investor = await this.investors.findOne({ where: { cnic: TEST_CNIC } });
    if (!investor) {
      investor = await this.investors.save(
        this.investors.create({
          cnic: TEST_CNIC,
          registration_date: '2021-01-01',
          investor_status: 'active',
        }),
      );
    }
    let account = await this.accounts.findOne({
      where: { investor_id: investor.investor_id },
    });
    if (!account) {
      account = await this.accounts.save(
        this.accounts.create({
          investor_id: investor.investor_id,
          account_number: 'INV-42101',
          account_type: 'mutual_fund',
          opened_date: '2021-02-01',
          account_status: 'active',
        }),
      );
    }
    if (
      (await this.holdings.count({
        where: { investment_account_id: account.investment_account_id },
      })) === 0
    ) {
      await this.holdings.save(
        this.holdings.create({
          investment_account_id: account.investment_account_id,
          product_name: 'Money Market Fund',
          quantity: '1000',
          current_value: '250000',
        }),
      );
    }
  }
}

@Module({
  imports: [DatabaseModule.forFeature(INVESTMENT_ENTITIES)],
  controllers: [ExportController],
  providers: [
    ExportService,
    { provide: DomainExportService, useExisting: ExportService },
    InvestmentSeedRunner,
  ],
})
export class ExportModule {}
