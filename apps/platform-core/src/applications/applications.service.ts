import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { StaffIdentity } from '../staff-auth/staff-auth.service';
import { ApplicationEntity, type ApplicationUseCase } from './application.entity';
import type { CreateApplicationDto, UpdateApplicationDto } from './dto/create-application.dto';

export interface ApplicationView {
  id: string;
  reference: string;
  useCase: ApplicationUseCase;
  status: string;
  applicantName: string;
  customerId: string;
  segment: string;
  amountPKR: number;
  tenureMonths: number;
  assignedTo: string | null;
  createdByName: string;
  payload: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

/** What each product's scoring request needs beyond the common loan context (see ScoringRequestDto). */
const REQUIRED_PRODUCT_DETAILS: Record<ApplicationUseCase, { section: string; fields: string[] } | null> = {
  bnpl: null,
  car_loan: { section: 'vehicleDetails', fields: ['vehiclePrice', 'make', 'model', 'yearOfManufacture', 'downPaymentAmount'] },
  home_loan: { section: 'propertyDetails', fields: ['propertyValue', 'propertyType', 'location', 'propertyArea', 'ownershipType'] },
  sme_lending: {
    section: 'applicantFinancials',
    fields: ['totalAssets', 'currentAssets', 'totalLiabilities', 'currentLiabilities', 'shareholderEquity', 'totalRevenue', 'netProfit', 'operatingCashFlow'],
  },
};

const isPresent = (v: unknown) => v !== undefined && v !== null && v !== '';

@Injectable()
export class ApplicationsService {
  constructor(@InjectRepository(ApplicationEntity) private readonly applications: Repository<ApplicationEntity>) {}

  async create(dto: CreateApplicationDto, staff: StaffIdentity): Promise<ApplicationView> {
    this.assertProductDetails(dto);
    const saved = await this.applications.save(
      this.applications.create({
        useCase: dto.useCase,
        status: 'new',
        applicantName: dto.applicantName.trim(),
        customerId: dto.customerId.trim(),
        segment: dto.segment,
        amountPKR: dto.amountPKR,
        tenureMonths: dto.tenureMonths,
        assignedTo: staff.displayName,
        createdByStaffId: staff.id,
        createdByName: staff.displayName,
        payload: dto.payload,
      }),
    );
    // The reference is derived from the database counter, so two requests can never be handed the same one.
    saved.reference = `APP-${new Date().getUTCFullYear()}-${String(1000 + saved.seq).padStart(5, '0')}`;
    return this.toView(await this.applications.save(saved));
  }

  async list(): Promise<ApplicationView[]> {
    const rows = await this.applications.find({ order: { createdAt: 'DESC' }, take: 500 });
    return rows.map((r) => this.toView(r));
  }

  async get(idOrReference: string): Promise<ApplicationView> {
    return this.toView(await this.require(idOrReference));
  }

  async update(idOrReference: string, dto: UpdateApplicationDto): Promise<ApplicationView> {
    const row = await this.require(idOrReference);
    if (dto.status !== undefined) row.status = dto.status;
    if (dto.assignedTo !== undefined) row.assignedTo = dto.assignedTo;
    return this.toView(await this.applications.save(row));
  }

  private async require(idOrReference: string): Promise<ApplicationEntity> {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrReference);
    const row = await this.applications.findOne({ where: isUuid ? { id: idOrReference } : { reference: idOrReference } });
    if (!row) throw new NotFoundException({ code: 'APPLICATION_NOT_FOUND', message: `No application '${idOrReference}'` });
    return row;
  }

  private assertProductDetails(dto: CreateApplicationDto) {
    const rule = REQUIRED_PRODUCT_DETAILS[dto.useCase];
    if (!rule) return;
    const details = (dto.payload.productDetails ?? {}) as Record<string, Record<string, unknown> | undefined>;
    const section = details[rule.section] ?? {};
    const missing = rule.fields.filter((f) => !isPresent(section[f]));
    if (missing.length) {
      throw new BadRequestException({
        code: 'INVALID_REQUEST',
        message: `${dto.useCase} needs productDetails.${rule.section}: missing ${missing.join(', ')}`,
      });
    }
  }

  private toView(row: ApplicationEntity): ApplicationView {
    return {
      id: row.id,
      reference: row.reference ?? row.id,
      useCase: row.useCase,
      status: row.status,
      applicantName: row.applicantName,
      customerId: row.customerId,
      segment: row.segment,
      amountPKR: row.amountPKR,
      tenureMonths: row.tenureMonths,
      assignedTo: row.assignedTo,
      createdByName: row.createdByName,
      payload: row.payload,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
