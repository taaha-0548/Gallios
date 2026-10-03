import { BadRequestException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { ApplicationEntity } from './application.entity';
import { ApplicationsService } from './applications.service';
import type { CreateApplicationDto } from './dto/create-application.dto';

const staff = { id: 'staff-1', displayName: 'Aisha K.', role: 'underwriter' as const };

function service() {
  let seq = 0;
  const repo = {
    create: (v: Partial<ApplicationEntity>) => ({ ...v }) as ApplicationEntity,
    save: jest.fn(async (v: ApplicationEntity) => ({ ...v, id: v.id ?? 'id-1', createdAt: v.createdAt ?? new Date(), updatedAt: v.updatedAt ?? new Date(), seq: v.seq ?? ++seq })),
    find: jest.fn(),
    findOne: jest.fn(),
  } as unknown as Repository<ApplicationEntity>;
  return { svc: new ApplicationsService(repo), repo };
}

const base: Omit<CreateApplicationDto, 'useCase' | 'payload'> = {
  applicantName: 'Kashif Iqbal',
  customerId: '99969-9939104-4',
  segment: 'cross_sell',
  amountPKR: 1_500_000,
  tenureMonths: 36,
};

describe('ApplicationsService.create', () => {
  it('stores a BNPL application, which needs no product details', async () => {
    const { svc } = service();
    const created = await svc.create({ ...base, useCase: 'bnpl', payload: { form: {} } }, staff);
    expect(created.reference).toMatch(/^APP-\d{4}-\d{5}$/);
    expect(created.status).toBe('new');
    expect(created.assignedTo).toBe('Aisha K.');
  });

  it('rejects a car loan without vehicle details, naming what is missing', async () => {
    const { svc } = service();
    await expect(svc.create({ ...base, useCase: 'car_loan', payload: { productDetails: { vehicleDetails: { make: 'Toyota' } } } }, staff)).rejects.toThrow(
      /vehiclePrice, model, yearOfManufacture, downPaymentAmount/,
    );
  });

  it('accepts a car loan with complete vehicle details', async () => {
    const { svc } = service();
    const vehicleDetails = { vehiclePrice: 4_200_000, make: 'Toyota', model: 'Corolla', yearOfManufacture: 2022, downPaymentAmount: 900_000 };
    await expect(svc.create({ ...base, useCase: 'car_loan', payload: { productDetails: { vehicleDetails } } }, staff)).resolves.toBeDefined();
  });

  it('requires property details for a home loan and business financials for SME lending', async () => {
    const { svc } = service();
    await expect(svc.create({ ...base, useCase: 'home_loan', payload: {} }, staff)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.create({ ...base, useCase: 'sme_lending', payload: {} }, staff)).rejects.toThrow(/applicantFinancials/);
  });

  it('treats zero as a provided value but an empty string as missing', async () => {
    const { svc } = service();
    const financials = { totalAssets: 0, currentAssets: 0, totalLiabilities: 0, currentLiabilities: 0, shareholderEquity: 0, totalRevenue: 0, netProfit: 0, operatingCashFlow: 0 };
    await expect(svc.create({ ...base, useCase: 'sme_lending', payload: { productDetails: { applicantFinancials: financials } } }, staff)).resolves.toBeDefined();
    await expect(svc.create({ ...base, useCase: 'sme_lending', payload: { productDetails: { applicantFinancials: { ...financials, netProfit: '' } } } }, staff)).rejects.toThrow(/netProfit/);
  });
});
