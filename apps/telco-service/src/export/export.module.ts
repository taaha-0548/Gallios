import { Injectable, Module, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  TELCO_ENTITIES,
  DatabaseModule,
  SubscriberEntity,
  MobileConnectionEntity,
  PostpaidBillEntity,
  TEST_CNIC,
  TEST_MOBILE,
  DomainExportService,
  ExportController,
  seedTelcoPersonas,
  generatePersonas,
  personaCountFromEnv,
  RechargeHistoryEntity,
} from '@gallio/provider-common';
import { ExportService } from './export.service.js';

@Injectable()
class TelcoSeedRunner implements OnModuleInit {
  constructor(
    @InjectRepository(SubscriberEntity)
    private readonly subscribers: Repository<SubscriberEntity>,
    @InjectRepository(MobileConnectionEntity)
    private readonly connections: Repository<MobileConnectionEntity>,
    @InjectRepository(PostpaidBillEntity)
    private readonly bills: Repository<PostpaidBillEntity>,
    private readonly dataSource: DataSource,
  ) {}

  /** SEED_PERSONAS=100 adds the synthetic applicants (see seed/personas.ts); unset leaves only the original identity. */
  private async seedPersonas() {
    const count = personaCountFromEnv();
    if (count === 0) return;
    const ds = this.dataSource;
    await seedTelcoPersonas({ subscribers: ds.getRepository(SubscriberEntity), connections: ds.getRepository(MobileConnectionEntity), bills: ds.getRepository(PostpaidBillEntity), recharges: ds.getRepository(RechargeHistoryEntity) }, generatePersonas(count));
  }

  async onModuleInit() {
    if (process.env.SEED_ON_STARTUP !== 'true') return;
    await this.seedPersonas();
    let sub = await this.subscribers.findOne({ where: { cnic: TEST_CNIC } });
    if (!sub) {
      sub = await this.subscribers.save(
        this.subscribers.create({
          cnic: TEST_CNIC,
          mobile_number: TEST_MOBILE,
          registration_date: '2018-01-01',
          subscriber_status: 'active',
        }),
      );
    }
    let conn = await this.connections.findOne({
      where: { subscriber_id: sub.subscriber_id },
    });
    if (!conn) {
      conn = await this.connections.save(
        this.connections.create({
          subscriber_id: sub.subscriber_id,
          sim_number: TEST_MOBILE,
          connection_type: 'postpaid',
          activation_date: '2018-01-15',
          status: 'active',
        }),
      );
    }
    if (
      (await this.bills.count({ where: { connection_id: conn.connection_id } })) ===
      0
    ) {
      await this.bills.save(
        this.bills.create({
          connection_id: conn.connection_id,
          bill_month: '2026-06-01',
          total_bill: '4500',
          due_date: '2026-06-20',
          bill_status: 'paid',
        }),
      );
    }
  }
}

@Module({
  imports: [DatabaseModule.forFeature(TELCO_ENTITIES)],
  controllers: [ExportController],
  providers: [
    ExportService,
    { provide: DomainExportService, useExisting: ExportService },
    TelcoSeedRunner,
  ],
})
export class ExportModule {}
