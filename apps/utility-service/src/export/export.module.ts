import { Injectable, Module, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  UTILITY_ENTITIES,
  DatabaseModule,
  UtilityCustomerEntity,
  UtilityAccountEntity,
  MonthlyBillEntity,
  BillPaymentEntity,
  TEST_CNIC,
  TEST_BRN,
  DomainExportService,
  ExportController,
  seedUtilityPersonas,
  generatePersonas,
  personaCountFromEnv,
} from '@gallio/provider-common';
import { ExportService } from './export.service.js';

@Injectable()
class UtilitySeedRunner implements OnModuleInit {
  constructor(
    @InjectRepository(UtilityCustomerEntity)
    private readonly customers: Repository<UtilityCustomerEntity>,
    @InjectRepository(UtilityAccountEntity)
    private readonly accounts: Repository<UtilityAccountEntity>,
    @InjectRepository(MonthlyBillEntity)
    private readonly bills: Repository<MonthlyBillEntity>,
    @InjectRepository(BillPaymentEntity)
    private readonly payments: Repository<BillPaymentEntity>,
    private readonly dataSource: DataSource,
  ) {}

  /** SEED_PERSONAS=100 adds the synthetic applicants (see seed/personas.ts); unset leaves only the original identity. */
  private async seedPersonas() {
    const count = personaCountFromEnv();
    if (count === 0) return;
    const ds = this.dataSource;
    await seedUtilityPersonas({ customers: ds.getRepository(UtilityCustomerEntity), accounts: ds.getRepository(UtilityAccountEntity), bills: ds.getRepository(MonthlyBillEntity), payments: ds.getRepository(BillPaymentEntity) }, generatePersonas(count));
  }

  async onModuleInit() {
    if (process.env.SEED_ON_STARTUP !== 'true') return;
    await this.seedPersonas();
    let customer = await this.customers.findOne({ where: { cnic: TEST_CNIC } });
    if (!customer) {
      customer = await this.customers.save(
        this.customers.create({
          cnic: TEST_CNIC,
          customer_name: 'Ali Khan',
          registration_date: '2019-01-01',
        }),
      );
    }
    let account = await this.accounts.findOne({
      where: { utility_customer_id: customer.utility_customer_id },
    });
    if (!account) {
      account = await this.accounts.save(
        this.accounts.create({
          utility_customer_id: customer.utility_customer_id,
          account_number: 'LESCO-001',
          address: 'Karachi',
          connection_type: 'electricity',
          connection_date: '2019-02-01',
          status: 'active',
        }),
      );
    }
    if (
      (await this.bills.count({ where: { utility_account_id: account.utility_account_id } })) ===
      0
    ) {
      const bill = await this.bills.save(
        this.bills.create({
          utility_account_id: account.utility_account_id,
          bill_month: '2026-06-01',
          bill_amount: '8500',
          due_date: '2026-06-15',
          bill_status: 'paid',
        }),
      );
      await this.payments.save(
        this.payments.create({
          bill_id: bill.bill_id,
          payment_date: '2026-06-10',
          amount_paid: '8500',
          payment_method: 'bank_transfer',
        }),
      );
    }

    // SME Lending (Ch.12A): seed a business utility customer keyed by the BRN
    // so the utility domain does not degrade for SME scoring requests.
    const brn = TEST_BRN;
    let biz = await this.customers.findOne({
      where: { business_registration_number: brn },
    });
    if (!biz) {
      biz = await this.customers.save(
        this.customers.create({
          cnic: null,
          business_registration_number: brn,
          customer_name: 'Khan Textiles (Pvt) Ltd',
          registration_date: '2015-04-01',
        }),
      );
      const bizAccount = await this.accounts.save(
        this.accounts.create({
          utility_customer_id: biz.utility_customer_id,
          account_number: 'K-Electric-SSGC-001',
          address: 'SITE Industrial Area, Karachi',
          connection_type: 'electricity',
          connection_date: '2015-04-10',
          status: 'active',
        }),
      );
      const bizBill = await this.bills.save(
        this.bills.create({
          utility_account_id: bizAccount.utility_account_id,
          bill_month: '2026-06-01',
          bill_amount: '185000',
          due_date: '2026-06-15',
          bill_status: 'paid',
        }),
      );
      await this.payments.save(
        this.payments.create({
          bill_id: bizBill.bill_id,
          payment_date: '2026-06-12',
          amount_paid: '185000',
          payment_method: 'bank_transfer',
        }),
      );
    }
  }
}

@Module({
  imports: [DatabaseModule.forFeature(UTILITY_ENTITIES)],
  controllers: [ExportController],
  providers: [
    ExportService,
    { provide: DomainExportService, useExisting: ExportService },
    UtilitySeedRunner,
  ],
})
export class ExportModule {}
