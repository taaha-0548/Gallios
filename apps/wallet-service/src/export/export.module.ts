import { Injectable, Module, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  WALLET_ENTITIES,
  DatabaseModule,
  WalletCustomerEntity,
  WalletEntity,
  WalletTransactionEntity,
  TEST_CNIC,
  TEST_MOBILE,
  DomainExportService,
  ExportController,
  seedWalletPersonas,
  generatePersonas,
  personaCountFromEnv,
} from '@gallio/provider-common';
import { ExportService } from './export.service.js';

@Injectable()
class WalletSeedRunner implements OnModuleInit {
  constructor(
    @InjectRepository(WalletCustomerEntity)
    private readonly customers: Repository<WalletCustomerEntity>,
    @InjectRepository(WalletEntity)
    private readonly wallets: Repository<WalletEntity>,
    @InjectRepository(WalletTransactionEntity)
    private readonly transactions: Repository<WalletTransactionEntity>,
    private readonly dataSource: DataSource,
  ) {}

  /** SEED_PERSONAS=100 adds the synthetic applicants (see seed/personas.ts); unset leaves only the original identity. */
  private async seedPersonas() {
    const count = personaCountFromEnv();
    if (count === 0) return;
    const ds = this.dataSource;
    await seedWalletPersonas({ customers: ds.getRepository(WalletCustomerEntity), wallets: ds.getRepository(WalletEntity), transactions: ds.getRepository(WalletTransactionEntity) }, generatePersonas(count));
  }

  async onModuleInit() {
    if (process.env.SEED_ON_STARTUP !== 'true') return;
    await this.seedPersonas();
    let customer = await this.customers.findOne({
      where: { cnic: TEST_CNIC },
    });
    if (!customer) {
      customer = await this.customers.save(
        this.customers.create({
          cnic: TEST_CNIC,
          mobile_number: TEST_MOBILE,
          registration_date: '2020-06-01',
          kyc_level: 'full',
        }),
      );
    }
    let wallet = await this.wallets.findOne({
      where: { wallet_customer_id: customer.wallet_customer_id },
    });
    if (!wallet) {
      wallet = await this.wallets.save(
        this.wallets.create({
          wallet_customer_id: customer.wallet_customer_id,
          wallet_type: 'consumer',
          currency: 'PKR',
          opened_date: '2020-06-01',
          wallet_status: 'active',
        }),
      );
    }
    if (
      (await this.transactions.count({ where: { wallet_id: wallet.wallet_id } })) ===
      0
    ) {
      await this.transactions.save(
        this.transactions.create({
          wallet_id: wallet.wallet_id,
          transaction_date: new Date('2026-01-15T10:00:00Z'),
          amount: '95000',
          direction: 'credit',
          transaction_type: 'salary_in',
          status: 'completed',
        }),
      );
    }
  }
}

@Module({
  imports: [DatabaseModule.forFeature(WALLET_ENTITIES)],
  controllers: [ExportController],
  providers: [
    ExportService,
    { provide: DomainExportService, useExisting: ExportService },
    WalletSeedRunner,
  ],
})
export class ExportModule {}
