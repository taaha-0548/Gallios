import { Injectable, Module, OnModuleInit } from '@nestjs/common';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  BANK_ENTITIES,
  CustomerEntity,
  AccountEntity,
  LoanEntity,
  BusinessEntity,
  DatabaseModule,
  TEST_CNIC,
  TEST_MOBILE,
  TEST_BRN,
  DomainExportService,
  ExportController,
  seedBankPersonas,
  generatePersonas,
  personaCountFromEnv,
  TransactionEntity,
  CardEntity,
  FixedDepositEntity,
} from '@gallio/provider-common';
import { ExportService } from './export.service.js';

@Injectable()
class BankSeedRunner implements OnModuleInit {
  constructor(
    @InjectRepository(CustomerEntity)
    private readonly customers: Repository<CustomerEntity>,
    @InjectRepository(AccountEntity)
    private readonly accounts: Repository<AccountEntity>,
    @InjectRepository(LoanEntity)
    private readonly loans: Repository<LoanEntity>,
    @InjectRepository(BusinessEntity)
    private readonly businesses: Repository<BusinessEntity>,
    private readonly dataSource: DataSource,
  ) {}

  /** SEED_PERSONAS=100 adds the synthetic applicants (see seed/personas.ts); unset leaves only the original identity. */
  private async seedPersonas() {
    const count = personaCountFromEnv();
    if (count === 0) return;
    const ds = this.dataSource;
    await seedBankPersonas({ customers: ds.getRepository(CustomerEntity), businesses: ds.getRepository(BusinessEntity), accounts: ds.getRepository(AccountEntity), transactions: ds.getRepository(TransactionEntity), loans: ds.getRepository(LoanEntity), cards: ds.getRepository(CardEntity), fixedDeposits: ds.getRepository(FixedDepositEntity) }, generatePersonas(count));
  }

  async onModuleInit() {
    if (process.env.SEED_ON_STARTUP !== 'true') return;
    await this.seedPersonas();
    const cnic = TEST_CNIC;
    let customer = await this.customers.findOne({ where: { cnic } });
    if (!customer) {
      customer = await this.customers.save(
        this.customers.create({
          cnic,
          first_name: 'Ali',
          last_name: 'Khan',
          date_of_birth: '1990-01-15',
          gender: 'male',
          marital_status: 'married',
          phone_number: TEST_MOBILE,
          email: 'ali@example.com',
          address: 'Karachi',
          employment_type: 'salaried',
          annual_income_declared: '4800000',
        }),
      );
    }
    if (
      (await this.accounts.count({
        where: { customer_id: customer.customer_id },
      })) === 0
    ) {
      await this.accounts.save(
        this.accounts.create({
          customer_id: customer.customer_id,
          account_number: `PK-${cnic}-001`,
          account_type: 'salary',
          currency: 'PKR',
          opened_date: '2019-07-01',
          status: 'Active',
        }),
      );
      await this.loans.save(
        this.loans.create({
          customer_id: customer.customer_id,
          loan_type: 'personal',
          approved_amount: '250000',
          outstanding_balance: '180000',
          interest_rate: '18',
          monthly_installment: '22000',
          start_date: '2022-01-01',
          maturity_date: '2027-01-01',
          status: 'Active',
        }),
      );
    }

    // SME Lending (Ch.12A): seed a business so the bank provider can serve
    // business BRN exports — otherwise the banking domain degrades for SME
    // scoring requests and the whole use case hard-stops.
    const brn = TEST_BRN;
    let business = await this.businesses.findOne({
      where: { business_registration_number: brn },
    });
    if (!business) {
      business = await this.businesses.save(
        this.businesses.create({
          ntn: '4210112345671',
          business_registration_number: brn,
          business_name: 'Khan Textiles (Pvt) Ltd',
          incorporation_date: '2015-03-10',
          legal_structure: 'private_limited',
          industry: 'textiles',
          phone_number: '021-111222333',
          email: 'info@khantextiles.com',
          registered_address: 'SITE Industrial Area, Karachi',
          annual_turnover_declared: '44000000',
        }),
      );
    }
    if (
      (await this.accounts.count({
        where: { business_id: business.business_id },
      })) === 0
    ) {
      await this.accounts.save(
        this.accounts.create({
          business_id: business.business_id,
          account_number: `PK-${brn}-001`,
          account_type: 'business_current',
          currency: 'PKR',
          opened_date: '2015-03-15',
          status: 'Active',
        }),
      );
    }
  }
}

@Module({
  imports: [DatabaseModule.forFeature(BANK_ENTITIES)],
  controllers: [ExportController],
  providers: [
    ExportService,
    { provide: DomainExportService, useExisting: ExportService },
    BankSeedRunner,
  ],
})
export class ExportModule {}
