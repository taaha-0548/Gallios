import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  assertHasIdentity,
  wantsInclude,
  BaseExportQueryDto,
  UtilityCustomerEntity,
  UtilityAccountEntity,
  MonthlyBillEntity,
  BillPaymentEntity,
  DomainExportService,
} from '@gallio/provider-common';

@Injectable()
export class ExportService extends DomainExportService {
  constructor(
    @InjectRepository(UtilityCustomerEntity)
    private readonly customers: Repository<UtilityCustomerEntity>,
    @InjectRepository(UtilityAccountEntity)
    private readonly accounts: Repository<UtilityAccountEntity>,
    @InjectRepository(MonthlyBillEntity)
    private readonly bills: Repository<MonthlyBillEntity>,
    @InjectRepository(BillPaymentEntity)
    private readonly payments: Repository<BillPaymentEntity>,
  ) {
    super();
  }

  async export(dto: BaseExportQueryDto) {
    assertHasIdentity(dto);
    const customer = await this.findCustomer(dto);
    if (!customer) throw new Error('NOT_FOUND');

    const result: Record<string, unknown> = {
      provider_id: process.env.PROVIDER_ID ?? 'UTL001',
      provider_name: process.env.PROVIDER_NAME ?? 'Utility Provider',
      identity: {
        cnic: customer.cnic,
        brn: customer.business_registration_number,
        customer_name: customer.customer_name,
      },
    };

    if (
      wantsInclude(dto, 'utility_accounts') ||
      wantsInclude(dto, 'monthly_bills') ||
      wantsInclude(dto, 'bill_payments')
    ) {
      const accounts = await this.accounts.find({
        where: { utility_customer_id: customer.utility_customer_id },
      });
      const out = [];
      for (const a of accounts) {
        const row: Record<string, unknown> = {
          utility_account_id: a.utility_account_id,
          account_number: a.account_number,
          connection_type: a.connection_type,
          connection_date: a.connection_date,
          status: a.status,
          address: a.address,
        };
        if (wantsInclude(dto, 'monthly_bills') || wantsInclude(dto, 'bill_payments')) {
          const bills = await this.bills.find({
            where: { utility_account_id: a.utility_account_id },
          });
          const billOut = [];
          for (const b of bills) {
            const billRow: Record<string, unknown> = {
              bill_id: b.bill_id,
              bill_month: b.bill_month,
              bill_amount: b.bill_amount,
              due_date: b.due_date,
              bill_status: b.bill_status,
            };
            if (wantsInclude(dto, 'bill_payments')) {
              billRow.bill_payments = await this.payments.find({
                where: { bill_id: b.bill_id },
              });
            }
            billOut.push(billRow);
          }
          row.monthly_bills = billOut;
        }
        out.push(row);
      }
      result.utility_accounts = out;
    }

    return result;
  }

  private findCustomer(dto: BaseExportQueryDto) {
    if (dto.cnic) {
      return this.customers.findOne({ where: { cnic: dto.cnic } });
    }
    if (dto.brn) {
      return this.customers.findOne({
        where: { business_registration_number: dto.brn },
      });
    }
    return null;
  }
}
