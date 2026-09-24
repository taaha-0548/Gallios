import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  assertHasIdentity,
  wantsInclude,
  BaseExportQueryDto,
  SubscriberEntity,
  MobileConnectionEntity,
  PostpaidBillEntity,
  RechargeHistoryEntity,
  DomainExportService,
} from '@gallio/provider-common';

@Injectable()
export class ExportService extends DomainExportService {
  constructor(
    @InjectRepository(SubscriberEntity)
    private readonly subscribers: Repository<SubscriberEntity>,
    @InjectRepository(MobileConnectionEntity)
    private readonly connections: Repository<MobileConnectionEntity>,
    @InjectRepository(PostpaidBillEntity)
    private readonly postpaidBills: Repository<PostpaidBillEntity>,
    @InjectRepository(RechargeHistoryEntity)
    private readonly recharges: Repository<RechargeHistoryEntity>,
  ) {
    super();
  }

  async export(dto: BaseExportQueryDto) {
    assertHasIdentity(dto);
    const subscriber = await this.findSubscriber(dto);
    if (!subscriber) throw new Error('NOT_FOUND');

    const result: Record<string, unknown> = {
      provider_id: process.env.PROVIDER_ID ?? 'TEL001',
      provider_name: process.env.PROVIDER_NAME ?? 'Telco Provider',
      identity: {
        cnic: subscriber.cnic,
        mobile_number: subscriber.mobile_number,
        registration_date: subscriber.registration_date,
        subscriber_status: subscriber.subscriber_status,
      },
    };

    if (
      wantsInclude(dto, 'connections') ||
      wantsInclude(dto, 'postpaid_bills') ||
      wantsInclude(dto, 'recharge_history')
    ) {
      const conns = await this.connections.find({
        where: { subscriber_id: subscriber.subscriber_id },
      });
      const out = [];
      for (const c of conns) {
        const row: Record<string, unknown> = {
          connection_id: c.connection_id,
          sim_number: c.sim_number,
          connection_type: c.connection_type,
          activation_date: c.activation_date,
          status: c.status,
        };
        if (wantsInclude(dto, 'postpaid_bills')) {
          const qb = this.postpaidBills
            .createQueryBuilder('b')
            .where('b.connection_id = :id', { id: c.connection_id });
          if (dto.start_date) {
            qb.andWhere('b.bill_month >= :start', { start: dto.start_date });
          }
          if (dto.end_date) {
            qb.andWhere('b.bill_month <= :end', { end: dto.end_date });
          }
          row.postpaid_bills = await qb.getMany();
        }
        if (wantsInclude(dto, 'recharge_history')) {
          const qb = this.recharges
            .createQueryBuilder('r')
            .where('r.connection_id = :id', { id: c.connection_id });
          if (dto.start_date) {
            qb.andWhere('r.recharge_date >= :start', { start: dto.start_date });
          }
          if (dto.end_date) {
            qb.andWhere('r.recharge_date <= :end', { end: dto.end_date });
          }
          row.recharge_history = await qb.getMany();
        }
        out.push(row);
      }
      result.connections = out;
    }

    return result;
  }

  private findSubscriber(dto: BaseExportQueryDto) {
    if (dto.cnic) {
      return this.subscribers.findOne({ where: { cnic: dto.cnic } });
    }
    if (dto.mobile_number) {
      return this.subscribers.findOne({
        where: { mobile_number: dto.mobile_number },
      });
    }
    return null;
  }
}
