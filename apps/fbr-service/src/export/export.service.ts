import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  assertHasIdentity,
  wantsInclude,
  BaseExportQueryDto,
  TaxpayerEntity,
  TaxReturnEntity,
  TaxPaymentEntity,
  TEST_CNIC,
  TEST_NTN,
  TEST_BRN,
  DomainExportService,
  seedFbrPersonas,
  generatePersonas,
  personaCountFromEnv,
} from '@gallio/provider-common';

@Injectable()
export class ExportService extends DomainExportService {
  constructor(
    @InjectRepository(TaxpayerEntity)
    private readonly taxpayers: Repository<TaxpayerEntity>,
    @InjectRepository(TaxReturnEntity)
    private readonly taxReturns: Repository<TaxReturnEntity>,
    @InjectRepository(TaxPaymentEntity)
    private readonly taxPayments: Repository<TaxPaymentEntity>,
  ) {
    super();
  }

  async export(dto: BaseExportQueryDto) {
    assertHasIdentity(dto);
    const taxpayer = await this.findTaxpayer(dto);
    if (!taxpayer) throw new Error('NOT_FOUND');

    const result: Record<string, unknown> = {
      provider_id: process.env.PROVIDER_ID ?? 'FBR001',
      provider_name: process.env.PROVIDER_NAME ?? 'Federal Board of Revenue',
      identity: {
        cnic: taxpayer.cnic,
        ntn: taxpayer.ntn,
        brn: taxpayer.business_registration_number,
      },
    };
    if (wantsInclude(dto, 'tax_returns')) {
      result.tax_returns = await this.taxReturns.find({
        where: { taxpayer_id: taxpayer.taxpayer_id },
      });
    }
    if (wantsInclude(dto, 'tax_payments')) {
      result.tax_payments = await this.taxPayments.find({
        where: { taxpayer_id: taxpayer.taxpayer_id },
      });
    }
    return result;
  }

  private findTaxpayer(dto: BaseExportQueryDto) {
    if (dto.ntn) return this.taxpayers.findOne({ where: { ntn: dto.ntn } });
    if (dto.cnic) return this.taxpayers.findOne({ where: { cnic: dto.cnic } });
    if (dto.brn) {
      return this.taxpayers.findOne({
        where: { business_registration_number: dto.brn },
      });
    }
    return null;
  }
}

@Injectable()
export class FbrSeedRunner implements OnModuleInit {
  constructor(
    @InjectRepository(TaxpayerEntity) private readonly taxpayers: Repository<TaxpayerEntity>,
    @InjectRepository(TaxReturnEntity) private readonly returns: Repository<TaxReturnEntity>,
    private readonly dataSource: DataSource,
  ) {}

  /** SEED_PERSONAS=100 adds the synthetic applicants (see seed/personas.ts); unset leaves only the original identity. */
  private async seedPersonas() {
    const count = personaCountFromEnv();
    if (count === 0) return;
    const ds = this.dataSource;
    await seedFbrPersonas({ taxpayers: ds.getRepository(TaxpayerEntity), returns: ds.getRepository(TaxReturnEntity), payments: ds.getRepository(TaxPaymentEntity) }, generatePersonas(count));
  }

  async onModuleInit() {
    if (process.env.SEED_ON_STARTUP !== 'true') return;
    await this.seedPersonas();
    const cnic = TEST_CNIC;
    let t = await this.taxpayers.findOne({ where: { cnic } });
    if (!t) {
      t = await this.taxpayers.save(
        this.taxpayers.create({
          cnic,
          ntn: TEST_NTN,
          taxpayer_type: 'individual',
          registration_date: '2018-01-01',
          tax_status: 'Active Filer',
        }),
      );
    }
    if ((await this.returns.count({ where: { taxpayer_id: t.taxpayer_id } })) === 0) {
      await this.returns.save(
        this.returns.create({
          taxpayer_id: t.taxpayer_id,
          tax_year: 2025,
          filing_date: '2025-06-01',
          gross_income: '4650000',
          tax_payable: '420000',
          tax_paid: '420000',
          return_status: 'Filed',
        }),
      );
    }

    // SME Lending (Ch.12A): seed a business taxpayer keyed by the BRN so the
    // FBR provider can serve SME scoring (fbr domain would otherwise degrade).
    const brn = TEST_BRN;
    let biz = await this.taxpayers.findOne({
      where: { business_registration_number: brn },
    });
    if (!biz) {
      biz = await this.taxpayers.save(
        this.taxpayers.create({
          cnic: null,
          ntn: TEST_NTN,
          business_registration_number: brn,
          taxpayer_type: 'company',
          registration_date: '2016-01-01',
          tax_status: 'Active Filer',
        }),
      );
      await this.returns.save(
        this.returns.create({
          taxpayer_id: biz.taxpayer_id,
          tax_year: 2025,
          filing_date: '2025-06-15',
          gross_income: '44000000',
          tax_payable: '3850000',
          tax_paid: '3850000',
          return_status: 'Filed',
        }),
      );
    }
  }
}
