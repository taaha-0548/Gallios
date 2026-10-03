import { Injectable, Module, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  assertHasIdentity,
  wantsInclude,
  BaseExportQueryDto,
  BorrowerEntity,
  CreditAccountEntity,
  RepaymentHistoryEntity,
  DefaultEntity,
  CreditInquiryEntity,
  TEST_CNIC,
  TEST_BRN,
  DomainExportService,
  seedBureauPersonas,
  generatePersonas,
  personaCountFromEnv,
} from '@gallio/provider-common';

@Injectable()
export class ExportService extends DomainExportService {
  constructor(
    @InjectRepository(BorrowerEntity)
    private readonly borrowers: Repository<BorrowerEntity>,
    @InjectRepository(CreditAccountEntity)
    private readonly creditAccounts: Repository<CreditAccountEntity>,
    @InjectRepository(RepaymentHistoryEntity)
    private readonly repaymentHistory: Repository<RepaymentHistoryEntity>,
    @InjectRepository(DefaultEntity)
    private readonly defaults: Repository<DefaultEntity>,
    @InjectRepository(CreditInquiryEntity)
    private readonly inquiries: Repository<CreditInquiryEntity>,
  ) {
    super();
  }

  async export(dto: BaseExportQueryDto) {
    assertHasIdentity(dto);
    const where = dto.cnic
      ? { cnic: dto.cnic }
      : { business_registration_number: dto.brn! };
    const borrower = await this.borrowers.findOne({ where });
    if (!borrower) throw new Error('NOT_FOUND');

    const result: Record<string, unknown> = {
      provider_id: process.env.PROVIDER_ID ?? 'CB001',
      provider_name: process.env.PROVIDER_NAME ?? 'National Credit Bureau',
      identity: { cnic: borrower.cnic, brn: borrower.business_registration_number },
    };

    if (wantsInclude(dto, 'credit_accounts')) {
      const accounts = await this.creditAccounts.find({
        where: { borrower_id: borrower.borrower_id },
      });
      result.credit_accounts = accounts;
    }
    if (wantsInclude(dto, 'repayment_history')) {
      result.repayment_history = await this.repaymentHistory
        .createQueryBuilder('r')
        .innerJoin(CreditAccountEntity, 'c', 'c.credit_account_id = r.credit_account_id')
        .where('c.borrower_id = :id', { id: borrower.borrower_id })
        .getMany();
    }
    if (wantsInclude(dto, 'defaults')) {
      result.defaults = await this.defaults
        .createQueryBuilder('d')
        .innerJoin(CreditAccountEntity, 'c', 'c.credit_account_id = d.credit_account_id')
        .where('c.borrower_id = :id', { id: borrower.borrower_id })
        .getMany();
    }
    if (wantsInclude(dto, 'credit_inquiries')) {
      result.credit_inquiries = await this.inquiries.find({
        where: { borrower_id: borrower.borrower_id },
      });
    }
    return result;
  }
}

@Injectable()
class BureauSeedRunner implements OnModuleInit {
  constructor(
    @InjectRepository(BorrowerEntity) private readonly borrowers: Repository<BorrowerEntity>,
    @InjectRepository(CreditAccountEntity) private readonly accounts: Repository<CreditAccountEntity>,
    private readonly dataSource: DataSource,
  ) {}

  /** SEED_PERSONAS=100 adds the synthetic applicants (see seed/personas.ts); unset leaves only the original identity. */
  private async seedPersonas() {
    const count = personaCountFromEnv();
    if (count === 0) return;
    const ds = this.dataSource;
    await seedBureauPersonas({ borrowers: ds.getRepository(BorrowerEntity), accounts: ds.getRepository(CreditAccountEntity), repayments: ds.getRepository(RepaymentHistoryEntity), defaults: ds.getRepository(DefaultEntity), inquiries: ds.getRepository(CreditInquiryEntity) }, generatePersonas(count));
  }

  async onModuleInit() {
    if (process.env.SEED_ON_STARTUP !== 'true') return;
    await this.seedPersonas();
    const cnic = TEST_CNIC;
    let b = await this.borrowers.findOne({ where: { cnic } });
    if (!b) {
      b = await this.borrowers.save(
        this.borrowers.create({
          cnic,
          first_reported_date: '2020-01-01',
          last_updated_date: '2026-06-01',
        }),
      );
    }
    if ((await this.accounts.count({ where: { borrower_id: b.borrower_id } })) === 0) {
      await this.accounts.save(
        this.accounts.create({
          borrower_id: b.borrower_id,
          account_number: 'HBL-LOAN-001',
          loan_type: 'personal',
          secured_flag: false,
          approved_amount: '500000',
          outstanding_balance: '890000',
          monthly_installment: '22000',
          account_status: 'Active',
          opened_date: '2021-01-01',
        }),
      );
    }

    // SME Lending (Ch.12A): seed a business borrower so the bureau provider
    // can serve BRN exports — otherwise the bureau domain degrades for SME
    // scoring requests.
    const brn = TEST_BRN;
    let biz = await this.borrowers.findOne({
      where: { business_registration_number: brn },
    });
    if (!biz) {
      biz = await this.borrowers.save(
        this.borrowers.create({
          business_registration_number: brn,
          first_reported_date: '2018-05-01',
          last_updated_date: '2026-06-01',
        }),
      );
      await this.accounts.save(
        this.accounts.create({
          borrower_id: biz.borrower_id,
          account_number: 'KHANTEX-BIZ-001',
          loan_type: 'business',
          secured_flag: true,
          approved_amount: '8000000',
          outstanding_balance: '3200000',
          monthly_installment: '150000',
          account_status: 'Active',
          opened_date: '2019-02-01',
        }),
      );
    }
  }
}

export { BureauSeedRunner };
