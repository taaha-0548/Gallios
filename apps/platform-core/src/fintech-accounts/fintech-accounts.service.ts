import { ConflictException, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { hashPassword } from '../staff-auth/password.util';
import { generateCredentials } from './credentials';
import { DeveloperEntity } from './developer.entity';
import { demoFintechToSeed } from './demo-fintech';
import { FintechEntity } from './fintech.entity';
import { hashSecret, secretMatchesHash } from './secret-hash';

export type FintechIdentity = { id: string; clientId: string };

export type SignUpInput = { name: string; email: string; password: string };
export type SignUpResult = { fintechId: string; clientId: string; clientSecret: string };

// Checked against when the client ID is unknown, so an unknown ID costs the same as a wrong secret.
const NO_SUCH_FINTECH_HASH = hashSecret('no-such-fintech');

/** Emails are compared case-insensitively and without surrounding spaces. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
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
    private readonly dataSource: DataSource,
  ) {}

  /** Seeds the demo fintech on start-up, so a fresh local stack works with no extra step. Never overwrites. */
  async onApplicationBootstrap(): Promise<void> {
    const demo = demoFintechToSeed(process.env);
    if (!demo) return;
    await this.fintechs
      .createQueryBuilder()
      .insert()
      .values({ name: demo.name, clientId: demo.clientId, secretHash: hashSecret(demo.clientSecret) })
      .orIgnore()
      .execute();
    this.logger.log(`demo fintech ready: ${demo.clientId}`);
  }

  /** The fintech these credentials belong to, or null. */
  async authenticate(clientId: unknown, clientSecret: unknown): Promise<FintechIdentity | null> {
    if (typeof clientId !== 'string' || typeof clientSecret !== 'string' || !clientId || !clientSecret) return null;
    const fintech = await this.fintechs.findOne({ where: { clientId } });
    const matches = secretMatchesHash(clientSecret, fintech?.secretHash ?? NO_SUCH_FINTECH_HASH);
    return fintech && matches ? { id: fintech.id, clientId: fintech.clientId } : null;
  }

  /** Creates a fintech with its developer and sandbox credentials. The secret is returned here and never again. */
  async signUp(input: SignUpInput): Promise<SignUpResult> {
    const { clientId, clientSecret } = generateCredentials();
    const passwordHash = await hashPassword(input.password);
    const email = normalizeEmail(input.email);
    let fintech: FintechEntity;
    try {
      fintech = await this.dataSource.transaction(async (manager) => {
        const created = await manager.save(
          manager.create(FintechEntity, { name: input.name, clientId, secretHash: hashSecret(clientSecret) }),
        );
        await manager.save(manager.create(DeveloperEntity, { email, passwordHash, fintech: created }));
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
