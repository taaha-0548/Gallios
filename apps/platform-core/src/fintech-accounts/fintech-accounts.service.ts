import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { getUseCaseKeys } from '@gallio/use-case-config';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { hashPassword, verifyPassword } from '../staff-auth/password.util';
import { generateCredentials, generateSecret } from './credentials';
import type { SignUpInput } from './signup-validation';
import { DeveloperEntity } from './developer.entity';
import { demoDeveloperToSeed, demoFintechToSeed } from './demo-fintech';
import { FintechEntity } from './fintech.entity';
import { hashSecret, secretMatchesHash } from './secret-hash';

export type FintechIdentity = { id: string; clientId: string };

/** The operator has disabled this fintech: no new access tokens, and the ones it holds stop working. */
export function fintechDisabled(): ForbiddenException {
  return new ForbiddenException({
    code: 'FINTECH_DISABLED',
    message: 'This fintech has been disabled. Contact Gallios.',
  });
}

/** The fintech these credentials belong to, and the credentials version they hold now (an access token carries it). */
export type AuthenticatedFintech = FintechIdentity & { credentialsVersion: number };

export type DeveloperIdentity = { developerId: string; fintechId: string };

/** What a developer sees of their fintech. Never the secret. */
export type AccountView = {
  fintechId: string;
  name: string;
  clientId: string;
  status: string;
  subscriptions: string[];
  lastRotatedAt: string | null;
};

export type RotationResult = { clientId: string; clientSecret: string; rotatedAt: string };

export type SignUpResult = { fintechId: string; clientId: string; clientSecret: string };

// Checked against when the client ID is unknown, so an unknown ID costs the same as a wrong secret.
const NO_SUCH_FINTECH_HASH = hashSecret('no-such-fintech');

// Checked against when the email is unknown, so an unknown email costs the same as a wrong password.
let dummyHash: Promise<string> | undefined;
function dummyPasswordHash(): Promise<string> {
  dummyHash ??= hashPassword('no-such-developer');
  return dummyHash;
}

const PG_UNIQUE_VIOLATION = '23505';

function isEmailTaken(err: unknown): boolean {
  if (!(err instanceof QueryFailedError)) return false;
  const driver = err.driverError as { code?: string; detail?: string } | undefined;
  return driver?.code === PG_UNIQUE_VIOLATION && /\(email\)/.test(driver.detail ?? '');
}

@Injectable()
export class FintechAccountsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(FintechAccountsService.name);

  constructor(
    @InjectRepository(FintechEntity) private readonly fintechs: Repository<FintechEntity>,
    @InjectRepository(DeveloperEntity) private readonly developers: Repository<DeveloperEntity>,
    private readonly dataSource: DataSource,
  ) {}

  /** Seeds the demo fintech on start-up, so a fresh local stack works with no extra step. Never overwrites its credentials. */
  async onApplicationBootstrap(): Promise<void> {
    const demo = demoFintechToSeed(process.env);
    if (!demo) return;
    await this.fintechs
      .createQueryBuilder()
      .insert()
      .values({ name: demo.name, clientId: demo.clientId, secretHash: hashSecret(demo.clientSecret) })
      .orIgnore()
      .execute();
    // Subscribes the demo fintech to every product while it has none, so gallio-web works on a fresh stack and on a
    // database seeded before subscriptions existed. A demo fintech that keeps any subscription is left as it is.
    await this.fintechs
      .createQueryBuilder()
      .update()
      .set({ subscriptions: getUseCaseKeys() })
      .where('client_id = :clientId AND subscriptions = :none::jsonb', { clientId: demo.clientId, none: '[]' })
      .execute();
    this.logger.log(`demo fintech ready: ${demo.clientId}`);
    await this.seedDemoDeveloper(demo.clientId);
  }

  /** Gives the demo fintech its well-known developer login, locally only. Never overwrites. */
  private async seedDemoDeveloper(clientId: string): Promise<void> {
    const demo = demoDeveloperToSeed(process.env);
    if (!demo) return;
    const fintech = await this.fintechs.findOne({ where: { clientId } });
    if (!fintech || (await this.developers.exist({ where: { fintech: { id: fintech.id } } }))) return;
    await this.developers
      .createQueryBuilder()
      .insert()
      .values({ email: demo.email, passwordHash: await hashPassword(demo.password), fintech: { id: fintech.id } })
      .orIgnore()
      .execute();
    this.logger.log(`demo developer ready: ${demo.email}`);
  }

  /**
   * The fintech these credentials belong to, or null for wrong credentials. Throws FINTECH_DISABLED for a disabled
   * fintech, but only once the secret has matched, so a wrong guess learns nothing about the account.
   */
  async authenticate(clientId: unknown, clientSecret: unknown): Promise<AuthenticatedFintech | null> {
    if (typeof clientId !== 'string' || typeof clientSecret !== 'string' || !clientId || !clientSecret) return null;
    const fintech = await this.fintechs.findOne({ where: { clientId } });
    const matches = secretMatchesHash(clientSecret, fintech?.secretHash ?? NO_SUCH_FINTECH_HASH);
    if (!fintech || !matches) return null;
    if (fintech.status === 'disabled') throw fintechDisabled();
    return { id: fintech.id, clientId: fintech.clientId, credentialsVersion: fintech.credentialsVersion };
  }

  /** Checked on every call an access token makes, so a disable takes effect at once. */
  async assertActive(fintechId: string): Promise<void> {
    const fintech = await this.fintechs.findOne({ where: { id: fintechId }, select: { id: true, status: true } });
    if (!fintech) throw new UnauthorizedException();
    if (fintech.status === 'disabled') throw fintechDisabled();
  }

  /** Whether an access token issued under this credentials version still works, which is false once the secret is rotated. */
  async isCredentialsCurrent(fintechId: string, credentialsVersion: number): Promise<boolean> {
    const fintech = await this.fintechs.findOne({ where: { id: fintechId }, select: { id: true, credentialsVersion: true } });
    return fintech?.credentialsVersion === credentialsVersion;
  }

  /** Throws PRODUCT_NOT_SUBSCRIBED unless the fintech subscribes to this product. One read, and nothing is fetched before it. */
  async assertSubscribed(fintechId: string, product: string): Promise<void> {
    const fintech = await this.fintechs.findOne({ where: { id: fintechId }, select: { id: true, subscriptions: true } });
    if (!fintech?.subscriptions.includes(product)) {
      throw new ForbiddenException({
        code: 'PRODUCT_NOT_SUBSCRIBED',
        message: `This fintech does not subscribe to ${product}. Subscribe at PUT /v1/developer/fintech/subscriptions.`,
      });
    }
  }

  /** Replaces the fintech's subscribed products. `products` is already validated (see parseSubscriptions). Applies from the next call. */
  async setSubscriptions(fintechId: string, products: string[]): Promise<string[]> {
    const result = await this.fintechs.update({ id: fintechId }, { subscriptions: products });
    if (!result.affected) throw new UnauthorizedException();
    return products;
  }

  /** The developer with this email and password, or null. */
  async authenticateDeveloper(email: unknown, password: unknown): Promise<DeveloperIdentity | null> {
    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) return null;
    const developer = await this.developers.findOne({
      where: { email: email.trim().toLowerCase() },
      relations: { fintech: true },
    });
    const matches = await verifyPassword(password, developer?.passwordHash ?? (await dummyPasswordHash()));
    return developer && matches ? { developerId: developer.id, fintechId: developer.fintech.id } : null;
  }

  /** The account view for a developer's fintech. */
  async getAccount(fintechId: string): Promise<AccountView> {
    const fintech = await this.fintechs.findOne({ where: { id: fintechId } });
    if (!fintech) throw new UnauthorizedException();
    return {
      fintechId: fintech.id,
      name: fintech.name,
      clientId: fintech.clientId,
      status: fintech.status,
      subscriptions: fintech.subscriptions,
      lastRotatedAt: fintech.secretRotatedAt?.toISOString() ?? null,
    };
  }

  /**
   * Replaces the fintech's secret. The old secret stops working, and so does every access token issued before now,
   * because the credentials version goes up in the same statement. The new secret is returned here and never again.
   */
  async rotateSecret(fintechId: string): Promise<RotationResult> {
    const clientSecret = generateSecret();
    const rotatedAt = new Date();
    const result = await this.fintechs
      .createQueryBuilder()
      .update()
      .set({
        secretHash: hashSecret(clientSecret),
        secretRotatedAt: rotatedAt,
        credentialsVersion: () => 'credentials_version + 1',
      })
      .where('id = :fintechId', { fintechId })
      .returning('client_id AS "clientId"')
      .execute();
    const row = (result.raw as Array<{ clientId: string }>)[0];
    if (!row) throw new UnauthorizedException();
    return { clientId: row.clientId, clientSecret, rotatedAt: rotatedAt.toISOString() };
  }

  /** Creates a fintech with its developer and sandbox credentials. `input` is already validated (see parseSignUp). The secret is returned here and never again. */
  async signUp(input: SignUpInput): Promise<SignUpResult> {
    const { clientId, clientSecret } = generateCredentials();
    const passwordHash = await hashPassword(input.password);
    let fintech: FintechEntity;
    try {
      fintech = await this.dataSource.transaction(async (manager) => {
        const created = await manager.save(
          manager.create(FintechEntity, { name: input.name, clientId, secretHash: hashSecret(clientSecret) }),
        );
        await manager.save(manager.create(DeveloperEntity, { email: input.email, passwordHash, fintech: created }));
        return created;
      });
    } catch (err) {
      // The unique index decides, so two simultaneous sign-ups with one email can't both succeed.
      if (isEmailTaken(err)) {
        throw new ConflictException({ code: 'EMAIL_TAKEN', message: 'That email is already registered' });
      }
      throw err;
    }
    return { fintechId: fintech.id, clientId, clientSecret };
  }
}
