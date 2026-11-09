import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { demoFintechToSeed } from './demo-fintech';
import { FintechEntity } from './fintech.entity';
import { hashSecret, secretMatchesHash } from './secret-hash';

export type FintechIdentity = { id: string; clientId: string };

// Checked against when the client ID is unknown, so an unknown ID costs the same as a wrong secret.
const NO_SUCH_FINTECH_HASH = hashSecret('no-such-fintech');

@Injectable()
export class FintechAccountsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(FintechAccountsService.name);

  constructor(@InjectRepository(FintechEntity) private readonly fintechs: Repository<FintechEntity>) {}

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
}
