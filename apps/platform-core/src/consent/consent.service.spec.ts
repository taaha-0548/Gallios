import { BadRequestException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConsentService } from './consent.service';
import { ConsentReceiptJwtService } from './consent-receipt-jwt.service';
import type { ConsentEntity } from './consent.entity';
import type { GrantEventEntity } from './grant-event.entity';
import type { AccessReceiptEntity } from './access-receipt.entity';
import type { InstitutionRegistryReader } from './institution-registry.reader';
import type { BankConsentClient } from './bank-consent.client';
import { GRANT_METHOD_STUB_BANK_OTP } from './consent-status';

function memoryRepo<T extends { id: string }>(idFn = () => crypto.randomUUID()) {
  const rows: T[] = [];
  return {
    rows,
    create: (x: Partial<T>) => ({ ...x }) as T,
    save: async (x: T) => {
      if (!x.id) (x as T).id = idFn() as T['id'];
      const now = new Date();
      const anyX = x as T & { createdAt?: Date; updatedAt?: Date; issuedAt?: Date };
      anyX.createdAt ??= now;
      anyX.updatedAt = now;
      anyX.issuedAt ??= now;
      const idx = rows.findIndex((r) => r.id === x.id);
      if (idx >= 0) rows[idx] = x;
      else rows.push(x);
      return x;
    },
    findOne: async ({ where }: { where: Partial<T> }) => {
      return (
        rows.find((r) =>
          Object.entries(where).every(([k, v]) => (r as Record<string, unknown>)[k] === v),
        ) ?? null
      );
    },
    find: async ({
      where,
      order,
    }: {
      where: Partial<T>;
      order?: Record<string, 'ASC' | 'DESC'>;
    }) => {
      let out = rows.filter((r) =>
        Object.entries(where).every(([k, v]) => (r as Record<string, unknown>)[k] === v),
      );
      if (order) {
        const [key, dir] = Object.entries(order)[0]!;
        out = [...out].sort((a, b) => {
          const av = (a as Record<string, unknown>)[key] as Date;
          const bv = (b as Record<string, unknown>)[key] as Date;
          return dir === 'DESC'
            ? bv.valueOf() - av.valueOf()
            : av.valueOf() - bv.valueOf();
        });
      }
      return out;
    },
    delete: async (id: string) => {
      const i = rows.findIndex((r) => r.id === id);
      if (i >= 0) rows.splice(i, 1);
    },
  };
}

describe('ConsentService', () => {
  let consents: ReturnType<typeof memoryRepo<ConsentEntity>>;
  let grants: ReturnType<typeof memoryRepo<GrantEventEntity>>;
  let receipts: ReturnType<typeof memoryRepo<AccessReceiptEntity>>;
  let service: ConsentService;
  let bankClient: { startStubOtp: jest.Mock };

  const dto = {
    customerId: '42101-1234567-1',
    institutionId: 'hbl',
    domain: 'banking' as const,
    useCase: 'car_loan',
    scopes: ['accounts.read', 'transactions.read'],
    purpose: 'credit_assessment',
  };

  beforeEach(() => {
    process.env.CONSENT_RECEIPT_SECRET = 'test-receipt-secret';
    process.env.CONSENT_RECEIPT_TTL_SECONDS = '1800';
    consents = memoryRepo<ConsentEntity>();
    grants = memoryRepo<GrantEventEntity>();
    receipts = memoryRepo<AccessReceiptEntity>();
    bankClient = { startStubOtp: jest.fn().mockResolvedValue(undefined) };
    const registry = {
      resolve: () => ({
        baseUrl: 'http://bank001-server:3000',
        publicBaseUrl: 'http://localhost:3001',
      }),
    } as unknown as InstitutionRegistryReader;
    service = new ConsentService(
      consents as never,
      grants as never,
      receipts as never,
      registry,
      bankClient as unknown as BankConsentClient,
      new ConsentReceiptJwtService(new JwtService({})),
    );
  });

  it('creates pending consent and returns host-reachable authorizeUrl', async () => {
    const created = await service.create(dto);
    expect(created.status).toBe('pending');
    expect(created.authorizeUrl).toBe(
      `http://localhost:3001/consent/authorize?consentId=${created.consentId}`,
    );
    expect(bankClient.startStubOtp).toHaveBeenCalled();
  });

  it('grants on verified authorize, writes GrantEvent and AccessReceipt', async () => {
    const created = await service.create(dto);
    const result = await service.authorize(created.consentId, {
      verified: true,
      metadata: { otpVerifiedAt: '2026-08-26T13:00:00.000Z' },
    });
    expect(result.status).toBe('granted');
    expect('receipt' in result && result.receipt.token).toBeTruthy();
    expect(grants.rows[0]?.method).toBe(GRANT_METHOD_STUB_BANK_OTP);
    expect(receipts.rows[0]?.used).toBe(false);
  });

  it('denies on verified=false', async () => {
    const created = await service.create(dto);
    const result = await service.authorize(created.consentId, { verified: false });
    expect(result.status).toBe('denied');
    expect(receipts.rows).toHaveLength(0);
  });

  it('threads requestedByStaffId from create() into the granted GrantEvent metadata', async () => {
    bankClient.startStubOtp.mockResolvedValue(undefined);
    const created = await service.create(dto, 'staff-42');

    const stored = consents.rows.find((c) => c.id === created.consentId)!;
    expect(stored.requestedByStaffId).toBe('staff-42');

    await service.authorize(created.consentId, { verified: true });

    const grant = grants.rows.find((g) => g.consentId === created.consentId)!;
    expect(grant.metadata!.initiatedBy).toBe('staff-42');
  });

  it('leaves requestedByStaffId null when create() is called without it', async () => {
    bankClient.startStubOtp.mockResolvedValue(undefined);
    const created = await service.create(dto);
    const stored = consents.rows.find((c) => c.id === created.consentId)!;
    expect(stored.requestedByStaffId).toBeNull();
  });

  it('reports hasLiveReceipt=true on a granted consent with an unexpired, unused receipt', async () => {
    bankClient.startStubOtp.mockResolvedValue(undefined);
    const created = await service.create(dto);
    await service.authorize(created.consentId, { verified: true });

    const view = await service.getById(created.consentId);
    expect(view.hasLiveReceipt).toBe(true);
  });

  it('reports hasLiveReceipt=false once the receipt is marked used', async () => {
    bankClient.startStubOtp.mockResolvedValue(undefined);
    const created = await service.create(dto);
    const authorized = await service.authorize(created.consentId, { verified: true });
    await service.markReceiptUsed((authorized as { receipt: { token: string } }).receipt.token);

    const view = await service.getById(created.consentId);
    expect(view.hasLiveReceipt).toBe(false);
  });

  it('reports hasLiveReceipt=false on a pending consent (no receipt exists yet)', async () => {
    bankClient.startStubOtp.mockResolvedValue(undefined);
    const created = await service.create(dto);

    const view = await service.getById(created.consentId);
    expect(view.hasLiveReceipt).toBe(false);
  });

  it('lazy-expires pending consents', async () => {
    const created = await service.create({ ...dto, pendingTtlSeconds: 1 });
    consents.rows[0]!.pendingExpiresAt = new Date(Date.now() - 1000);
    const view = await service.getById(created.consentId);
    expect(view.status).toBe('expired');
  });

  it('findLatest returns null when no consent has ever been requested', async () => {
    const view = await service.findLatest(dto.customerId, dto.institutionId, dto.domain);
    expect(view).toBeNull();
  });

  it('findLatest rediscovers a pending consentId by customer + institution + domain', async () => {
    const created = await service.create(dto);
    const view = await service.findLatest(dto.customerId, dto.institutionId, dto.domain);
    expect(view?.consentId).toBe(created.consentId);
    expect(view?.status).toBe('pending');
    expect(view?.authorizeUrl).toBe(created.authorizeUrl);
  });

  it('findLatest returns a null authorizeUrl once the consent is no longer pending', async () => {
    const created = await service.create(dto);
    await service.authorize(created.consentId, { verified: true });
    const view = await service.findLatest(dto.customerId, dto.institutionId, dto.domain);
    expect(view?.status).toBe('granted');
    expect(view?.authorizeUrl).toBeNull();
  });

  it('findLatest returns the most recently created consent when several exist', async () => {
    await service.create(dto);
    // Distinguish "most recent" from "first found" — insertion order alone
    // wouldn't catch a query that forgot ORDER BY createdAt DESC.
    await new Promise((r) => setTimeout(r, 2));
    const second = await service.create(dto);
    const view = await service.findLatest(dto.customerId, dto.institutionId, dto.domain);
    expect(view?.consentId).toBe(second.consentId);
  });

  it('revoke is idempotent and blocks scoring', async () => {
    const created = await service.create(dto);
    await service.authorize(created.consentId, { verified: true });
    const first = await service.revoke(created.consentId);
    const second = await service.revoke(created.consentId);
    expect(first.status).toBe('revoked');
    expect(second.status).toBe('revoked');
    await expect(
      service.assertBankingReceipts(
        dto.customerId,
        [{ domain: 'banking', institutionId: 'hbl' }],
        [{ consentId: created.consentId, institutionId: 'hbl' }],
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('expired receipt fails the scoring gate', async () => {
    const created = await service.create(dto);
    await service.authorize(created.consentId, { verified: true });
    receipts.rows[0]!.expiresAt = new Date(Date.now() - 1000);
    await expect(
      service.assertBankingReceipts(
        dto.customerId,
        [{ domain: 'banking', institutionId: 'hbl' }],
        [{ consentId: created.consentId, institutionId: 'hbl' }],
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('happy path scoring gate returns the receipt token', async () => {
    const created = await service.create(dto);
    const granted = await service.authorize(created.consentId, { verified: true });
    const map = await service.assertBankingReceipts(
      dto.customerId,
      [{ domain: 'banking', institutionId: 'hbl' }],
      [{ consentId: created.consentId, institutionId: 'hbl' }],
    );
    expect(map.get('hbl')).toBe(
      'receipt' in granted ? granted.receipt.token : undefined,
    );
  });
});
