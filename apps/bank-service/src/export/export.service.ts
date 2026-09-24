import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  assertHasIdentity,
  wantsInclude,
  BaseExportQueryDto,
  CustomerEntity,
  BusinessEntity,
  AccountEntity,
  TransactionEntity,
  LoanEntity,
  LoanRepaymentEntity,
  CardEntity,
  FixedDepositEntity,
  AccountDailyBalanceEntity,
  DomainExportService,
} from '@gallio/provider-common';

@Injectable()
export class ExportService extends DomainExportService {
  constructor(
    @InjectRepository(CustomerEntity)
    private readonly customers: Repository<CustomerEntity>,
    @InjectRepository(BusinessEntity)
    private readonly businesses: Repository<BusinessEntity>,
    @InjectRepository(AccountEntity)
    private readonly accounts: Repository<AccountEntity>,
    @InjectRepository(TransactionEntity)
    private readonly transactions: Repository<TransactionEntity>,
    @InjectRepository(LoanEntity)
    private readonly loans: Repository<LoanEntity>,
    @InjectRepository(LoanRepaymentEntity)
    private readonly loanRepayments: Repository<LoanRepaymentEntity>,
    @InjectRepository(CardEntity)
    private readonly cards: Repository<CardEntity>,
    @InjectRepository(FixedDepositEntity)
    private readonly fixedDeposits: Repository<FixedDepositEntity>,
    @InjectRepository(AccountDailyBalanceEntity)
    private readonly dailyBalances: Repository<AccountDailyBalanceEntity>,
  ) {
    super();
  }

  async export(dto: BaseExportQueryDto) {
    assertHasIdentity(dto);
    const providerId = process.env.PROVIDER_ID ?? 'BANK001';
    const providerName = process.env.PROVIDER_NAME ?? 'HBL';

    if (dto.brn) {
      const business = await this.businesses.findOne({
        where: { business_registration_number: dto.brn },
        select: ['business_id', 'business_name', 'business_registration_number', 'annual_turnover_declared', 'incorporation_date', 'industry', 'legal_structure'],
      });
      if (!business) throw new Error('NOT_FOUND');
      const accounts = await this.loadAccounts(null, business.business_id, dto);
      return {
        provider_id: providerId,
        provider_name: providerName,
        identity: {
          type: 'business',
          brn: dto.brn,
          business_name: business.business_name,
          annual_turnover_declared: business.annual_turnover_declared,
          incorporation_date: business.incorporation_date,
          industry: business.industry,
          legal_structure: business.legal_structure,
        },
        accounts,
      };
    }

    const cnic = dto.cnic!;
    const customer = await this.customers.findOne({
      where: { cnic },
      select: ['customer_id', 'cnic', 'first_name', 'last_name', 'phone_number', 'email', 'annual_income_declared', 'employment_type', 'employment_start_date', 'occupation', 'employer_name', 'marital_status'],
    });
    if (!customer) throw new Error('NOT_FOUND');

    const accounts = await this.loadAccounts(customer.customer_id, null, dto);
    const result: Record<string, unknown> = {
      provider_id: providerId,
      provider_name: providerName,
      identity: {
        type: 'individual',
        cnic: customer.cnic,
        first_name: customer.first_name,
        last_name: customer.last_name,
        phone_number: customer.phone_number,
        email: customer.email,
        annual_income_declared: customer.annual_income_declared,
        employment_type: customer.employment_type,
        employment_start_date: customer.employment_start_date,
        occupation: customer.occupation,
        employer_name: customer.employer_name,
        marital_status: customer.marital_status,
      },
    };

    if (wantsInclude(dto, 'accounts') || accounts.length) {
      result.accounts = accounts;
    }
    if (wantsInclude(dto, 'loans')) {
      result.loans = await this.loans.find({
        where: { customer_id: customer.customer_id },
        select: ['loan_id', 'loan_type', 'outstanding_balance', 'monthly_installment', 'status'],
      });
    }
    if (wantsInclude(dto, 'cards')) {
      result.cards = await this.cards.find({
        where: { customer_id: customer.customer_id },
        select: ['card_id', 'card_type', 'card_network', 'last_four_digits', 'expiry_date', 'status'],
      });
    }
    if (wantsInclude(dto, 'fixed_deposits')) {
      result.fixed_deposits = await this.fixedDeposits.find({
        where: { customer_id: customer.customer_id },
        select: ['deposit_id', 'deposit_amount', 'interest_rate', 'start_date', 'maturity_date', 'status'],
      });
    }
    return result;
  }

  private async loadAccounts(
    customerId: string | null,
    businessId: string | null,
    dto: BaseExportQueryDto,
  ) {
    const where = customerId
      ? { customer_id: customerId }
      : { business_id: businessId! };
    const accounts = await this.accounts.find({
      where,
      select: ['account_id', 'account_number', 'account_type', 'currency', 'opened_date', 'status'],
    });
    const out = [];
    for (const a of accounts) {
      const row: Record<string, unknown> = {
        account_id: a.account_id,
        account_number: a.account_number,
        account_type: a.account_type,
        currency: a.currency,
        opened_date: a.opened_date,
        status: a.status,
      };
      if (wantsInclude(dto, 'transactions')) {
        const qb = this.transactions
          .createQueryBuilder('t')
          .select(['t.transaction_id', 't.amount', 't.direction', 't.transaction_type', 't.transaction_date', 't.payment_channel', 't.running_balance'])
          .where('t.account_id = :id', { id: a.account_id });
        if (dto.start_date) {
          qb.andWhere('t.transaction_date >= :start', { start: dto.start_date });
        }
        if (dto.end_date) {
          qb.andWhere('t.transaction_date <= :end', { end: dto.end_date });
        }
        row.transactions = await qb.getMany();
      }
      if (wantsInclude(dto, 'daily_balances')) {
        row.daily_balances = await this.dailyBalances.find({
          where: { account_id: a.account_id },
          select: ['id', 'closing_balance', 'balance_date', 'currency'],
        });
      }
      out.push(row);
    }
    return out;
  }
}
