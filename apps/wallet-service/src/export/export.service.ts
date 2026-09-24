import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  assertHasIdentity,
  wantsInclude,
  BaseExportQueryDto,
  WalletCustomerEntity,
  WalletEntity,
  WalletTransactionEntity,
  DomainExportService,
} from '@gallio/provider-common';

@Injectable()
export class ExportService extends DomainExportService {
  constructor(
    @InjectRepository(WalletCustomerEntity)
    private readonly customers: Repository<WalletCustomerEntity>,
    @InjectRepository(WalletEntity)
    private readonly wallets: Repository<WalletEntity>,
    @InjectRepository(WalletTransactionEntity)
    private readonly transactions: Repository<WalletTransactionEntity>,
  ) {
    super();
  }

  async export(dto: BaseExportQueryDto) {
    assertHasIdentity(dto);
    const customer = await this.findCustomer(dto);
    if (!customer) throw new Error('NOT_FOUND');

    const result: Record<string, unknown> = {
      provider_id: process.env.PROVIDER_ID ?? 'WAL001',
      provider_name: process.env.PROVIDER_NAME ?? 'Wallet Provider',
      identity: {
        cnic: customer.cnic,
        mobile_number: customer.mobile_number,
        kyc_level: customer.kyc_level,
        registration_date: customer.registration_date,
      },
    };

    if (wantsInclude(dto, 'wallets') || wantsInclude(dto, 'transactions')) {
      const walletRows = await this.wallets.find({
        where: { wallet_customer_id: customer.wallet_customer_id },
      });
      const out = [];
      for (const w of walletRows) {
        const row: Record<string, unknown> = {
          wallet_id: w.wallet_id,
          wallet_type: w.wallet_type,
          currency: w.currency,
          opened_date: w.opened_date,
          wallet_status: w.wallet_status,
        };
        if (wantsInclude(dto, 'transactions')) {
          const qb = this.transactions
            .createQueryBuilder('t')
            .where('t.wallet_id = :id', { id: w.wallet_id });
          if (dto.start_date) {
            qb.andWhere('t.transaction_date >= :start', {
              start: dto.start_date,
            });
          }
          if (dto.end_date) {
            qb.andWhere('t.transaction_date <= :end', { end: dto.end_date });
          }
          row.transactions = await qb.getMany();
        }
        out.push(row);
      }
      result.wallets = out;
    }

    return result;
  }

  private findCustomer(dto: BaseExportQueryDto) {
    if (dto.cnic) {
      return this.customers.findOne({ where: { cnic: dto.cnic } });
    }
    if (dto.mobile_number) {
      return this.customers.findOne({
        where: { mobile_number: dto.mobile_number },
      });
    }
    return null;
  }
}
