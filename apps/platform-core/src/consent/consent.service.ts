import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { DataHolderConnection, ScoringConsentRef } from '@gallio/connector-contracts';
import { ConsentEntity } from './consent.entity';
import { GrantEventEntity } from './grant-event.entity';
import { AccessReceiptEntity } from './access-receipt.entity';
import { GRANT_METHOD_STUB_BANK_OTP } from './consent-status';
import type { ConsentStatus } from './consent-status';
import { resolvePendingTtlSeconds } from './consent.constants';
import { InstitutionRegistryReader } from './institution-registry.reader';
import { BankConsentClient } from './bank-consent.client';
import { ConsentReceiptJwtService } from './consent-receipt-jwt.service';
import type { CreateConsentDto } from './dto/create-consent.dto';
import type { AuthorizeConsentDto } from './dto/authorize-consent.dto';

export interface ConsentView {
  consentId: string;
  customerId: string;
  institutionId: string;
  domain: string;
  useCase: string;
  scopes: string[];
  purpose: string;
  status: ConsentStatus;
  pendingExpiresAt: string;
  createdAt: string;
  updatedAt: string;
  hasLiveReceipt: boolean;
  authorizeUrl: string | null;
}

@Injectable()
export class ConsentService {
  constructor(
    @InjectRepository(ConsentEntity)
    private readonly consents: Repository<ConsentEntity>,
    @InjectRepository(GrantEventEntity)
    private readonly grants: Repository<GrantEventEntity>,
    @InjectRepository(AccessReceiptEntity)
    private readonly receipts: Repository<AccessReceiptEntity>,
    private readonly registry: InstitutionRegistryReader,
    private readonly bankClient: BankConsentClient,
    private readonly receiptJwt: ConsentReceiptJwtService,
  ) {}

  async create(dto: CreateConsentDto, requestedByStaffId?: string): Promise<{
    consentId: string;
    status: ConsentStatus;
    authorizeUrl: string;
    expiresAt: string;
  }> {
    if (dto.domain !== 'banking') {
      throw new BadRequestException({
        code: 'INVALID_REQUEST',
        message: 'Consent is only supported for domain=banking in this cut',
      });
    }

    const entry = this.registry.resolve(dto.domain, dto.institutionId);
    if (!entry) {
      throw new BadRequestException({
        code: 'INVALID_REQUEST',
        message: `Unknown institutionId '${dto.institutionId}' for domain '${dto.domain}'`,
      });
    }
    if (!entry.publicBaseUrl) {
      throw new BadRequestException({
        code: 'INVALID_REQUEST',
        message: `Institution '${dto.institutionId}' is missing publicBaseUrl in the registry`,
      });
    }

    const ttl = dto.pendingTtlSeconds ?? resolvePendingTtlSeconds();
    const pendingExpiresAt = new Date(Date.now() + ttl * 1000);

    const saved = await this.consents.save(
      this.consents.create({
        customerId: dto.customerId,
        institutionId: dto.institutionId,
        domain: dto.domain,
        useCase: dto.useCase,
        scopes: dto.scopes,
        purpose: dto.purpose,
        status: 'pending',
        pendingExpiresAt,
        requestedByStaffId: requestedByStaffId ?? null,
      }),
    );

    const startBase = this.resolveStartBaseUrl(entry.baseUrl, entry.publicBaseUrl);
    try {
      await this.bankClient.startStubOtp(startBase, saved.id, dto.customerId);
    } catch {
      await this.consents.delete(saved.id);
      throw new BadRequestException({
        code: 'BANK_UNAVAILABLE',
        message: 'Could not start the stub bank authorization flow',
      });
    }

    const authorizeUrl = this.buildAuthorizeUrl(entry.publicBaseUrl, saved.id);
    return {
      consentId: saved.id,
      status: saved.status,
      authorizeUrl,
      expiresAt: pendingExpiresAt.toISOString(),
    };
  }

  async getById(id: string): Promise<ConsentView> {
    const consent = await this.requireConsent(id);
    await this.lazyExpire(consent);
    return await this.toView(consent);
  }

  /**
   * Rediscovers the most recent consent for a customer+institution+domain.
   * consentId is otherwise only known transiently (from the create() response),
   * so without this lookup the frontend loses track of a consent on any page
   * refresh — losing the polling state and letting staff fire a duplicate
   * create() against the bank for a flow already in flight or granted.
   */
  async findLatest(
    customerId: string,
    institutionId: string,
    domain: string,
  ): Promise<ConsentView | null> {
    const rows = await this.consents.find({
      where: { customerId, institutionId, domain },
      order: { createdAt: 'DESC' },
    });
    const consent = rows[0];
    if (!consent) return null;
    await this.lazyExpire(consent);
    return await this.toView(consent);
  }

  async authorize(
    id: string,
    dto: AuthorizeConsentDto,
  ): Promise<
    | ConsentView
    | (ConsentView & {
        receipt: { id: string; token: string; expiresAt: string };
      })
  > {
    const consent = await this.requireConsent(id);
    await this.lazyExpire(consent);

    if (consent.status === 'revoked') {
      throw new BadRequestException({
        code: 'CONSENT_REVOKED',
        message: 'Consent is revoked',
      });
    }
    if (consent.status === 'expired') {
      throw new BadRequestException({
        code: 'CONSENT_EXPIRED',
        message: 'Pending consent has expired',
      });
    }

    if (consent.status === 'granted' && dto.verified) {
      const existing = await this.findLiveReceipt(consent.id);
      if (existing) {
        return {
          ...(await this.toView(consent)),
          receipt: {
            id: existing.id,
            token: existing.token,
            expiresAt: existing.expiresAt.toISOString(),
          },
        };
      }
    }

    if (consent.status !== 'pending') {
      throw new BadRequestException({
        code: 'INVALID_REQUEST',
        message: `Consent cannot be authorized from status=${consent.status}`,
      });
    }

    if (!dto.verified) {
      consent.status = 'denied';
      await this.consents.save(consent);
      return await this.toView(consent);
    }

    consent.status = 'granted';
    await this.consents.save(consent);

    const minted = this.receiptJwt.mint({
      consentId: consent.id,
      customerId: consent.customerId,
      institutionId: consent.institutionId,
      domain: consent.domain,
    });

    const grant = await this.grants.save(
      this.grants.create({
        consentId: consent.id,
        method: GRANT_METHOD_STUB_BANK_OTP,
        metadata: {
          ...(dto.metadata ?? {}),
          otpVerifiedAt:
            (dto.metadata?.otpVerifiedAt as string | undefined) ??
            new Date().toISOString(),
          initiatedBy: consent.requestedByStaffId ?? undefined,
        },
      }),
    );
    void grant;

    const receipt = await this.receipts.save(
      this.receipts.create({
        consentId: consent.id,
        token: minted.token,
        jti: minted.jti,
        issuedAt: minted.issuedAt,
        expiresAt: minted.expiresAt,
        used: false,
      }),
    );

    return {
      ...(await this.toView(consent)),
      receipt: {
        id: receipt.id,
        token: receipt.token,
        expiresAt: receipt.expiresAt.toISOString(),
      },
    };
  }

  async revoke(id: string): Promise<ConsentView> {
    const consent = await this.requireConsent(id);
    if (consent.status !== 'revoked') {
      consent.status = 'revoked';
      await this.consents.save(consent);
    }
    return await this.toView(consent);
  }

  /**
   * For each banking dataHolderConnection, require a matching granted consent
   * with an unused, unexpired AccessReceipt. Returns institutionId → token.
   */
  async assertBankingReceipts(
    customerId: string,
    connections: DataHolderConnection[],
    consents: ScoringConsentRef[] | undefined,
  ): Promise<Map<string, string>> {
    const banking = connections.filter((c) => c.domain === 'banking');
    const tokens = new Map<string, string>();
    if (banking.length === 0) {
      return tokens;
    }

    const refs = consents ?? [];
    for (const conn of banking) {
      const ref = refs.find((r) => r.institutionId === conn.institutionId);
      if (!ref) {
        throw this.consentRequired(
          `Missing consents[] entry for banking institution '${conn.institutionId}'`,
        );
      }
      const consent = await this.consents.findOne({ where: { id: ref.consentId } });
      if (!consent) {
        throw this.consentRequired(`Unknown consentId '${ref.consentId}'`);
      }
      await this.lazyExpire(consent);

      if (consent.customerId !== customerId) {
        throw this.consentRequired('consentId does not match customerId');
      }
      if (consent.institutionId !== conn.institutionId || consent.domain !== 'banking') {
        throw this.consentRequired(
          'consentId does not match the banking dataHolderConnection',
        );
      }
      if (consent.status !== 'granted') {
        throw this.consentRequired(
          `Consent for '${conn.institutionId}' is ${consent.status}, not granted`,
        );
      }

      const receipt = await this.findLiveReceipt(consent.id);
      if (!receipt) {
        throw this.consentRequired(
          `No unexpired unused access receipt for consent '${consent.id}'`,
        );
      }
      tokens.set(conn.institutionId, receipt.token);
    }
    return tokens;
  }

  async markReceiptUsed(token: string): Promise<void> {
    const receipt = await this.receipts.findOne({ where: { token, used: false } });
    if (!receipt) return;
    receipt.used = true;
    await this.receipts.save(receipt);
  }

  private async findLiveReceipt(
    consentId: string,
  ): Promise<AccessReceiptEntity | null> {
    const now = new Date();
    const rows = await this.receipts.find({
      where: { consentId, used: false },
      order: { issuedAt: 'DESC' },
    });
    return rows.find((r) => r.expiresAt > now) ?? null;
  }

  private async requireConsent(id: string): Promise<ConsentEntity> {
    const consent = await this.consents.findOne({ where: { id } });
    if (!consent) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Consent not found',
      });
    }
    return consent;
  }

  private async lazyExpire(consent: ConsentEntity): Promise<void> {
    if (
      consent.status === 'pending' &&
      consent.pendingExpiresAt.getTime() < Date.now()
    ) {
      consent.status = 'expired';
      await this.consents.save(consent);
    }
  }

  private async toView(consent: ConsentEntity): Promise<ConsentView> {
    const liveReceipt = await this.findLiveReceipt(consent.id);
    // Only meaningful while pending — once granted/denied/expired/revoked the bank's
    // OTP page no longer accepts this consentId, so there's nothing useful to link to.
    const registryEntry =
      consent.status === 'pending' ? this.registry.resolve(consent.domain, consent.institutionId) : undefined;
    const authorizeUrl = registryEntry?.publicBaseUrl
      ? this.buildAuthorizeUrl(registryEntry.publicBaseUrl, consent.id)
      : null;
    return {
      consentId: consent.id,
      customerId: consent.customerId,
      institutionId: consent.institutionId,
      domain: consent.domain,
      useCase: consent.useCase,
      scopes: consent.scopes,
      purpose: consent.purpose,
      status: consent.status,
      pendingExpiresAt: consent.pendingExpiresAt.toISOString(),
      createdAt: consent.createdAt.toISOString(),
      updatedAt: consent.updatedAt.toISOString(),
      hasLiveReceipt: liveReceipt !== null,
      authorizeUrl,
    };
  }

  private buildAuthorizeUrl(publicBaseUrl: string, consentId: string): string {
    return `${publicBaseUrl.replace(/\/$/, '')}/consent/authorize?consentId=${consentId}`;
  }

  private consentRequired(message: string): BadRequestException {
    return new BadRequestException({
      code: 'CONSENT_REQUIRED',
      message,
    });
  }

  /**
   * Server-to-server start uses Docker DNS (`baseUrl`) unless the platform is
   * running on the host, in which case CONSENT_BANK_START_USE_PUBLIC_URL=true
   * selects `publicBaseUrl` (localhost:3001).
   */
  private resolveStartBaseUrl(baseUrl: string, publicBaseUrl: string): string {
    if (process.env.CONSENT_BANK_START_USE_PUBLIC_URL === 'true') {
      return publicBaseUrl;
    }
    return baseUrl;
  }
}
