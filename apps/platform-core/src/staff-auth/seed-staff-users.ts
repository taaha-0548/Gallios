import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { StaffUserEntity } from './staff-user.entity';
import { hashPassword } from './password.util';

type SeedAccount = {
  email: string;
  password: string;
  displayName: string;
  role: 'underwriter' | 'ops_admin';
};

// Local development accounts with well-known passwords: for a developer's machine only.
const DEV_ACCOUNTS: SeedAccount[] = [
  { email: 'aisha.k@gallio.dev', password: 'dev-staff-password', displayName: 'Aisha K.', role: 'underwriter' },
  { email: 'ops.admin@gallio.dev', password: 'dev-staff-password', displayName: 'Ops Admin', role: 'ops_admin' },
];

/**
 * Which accounts to seed:
 *   STAFF_SEED_ACCOUNTS  a JSON array of { email, password, displayName, role } (use this on a hosted environment)
 *   otherwise the dev accounts above, but never when NODE_ENV=production, because their passwords are public.
 *   (ALLOW_DEV_STAFF_SEED=true overrides that for a throwaway demo.)
 */
function accountsToSeed(): SeedAccount[] {
  const fromEnv = process.env.STAFF_SEED_ACCOUNTS?.trim();
  if (fromEnv) {
    const parsed = JSON.parse(fromEnv) as SeedAccount[];
    if (!Array.isArray(parsed) || parsed.some((a) => !a.email || !a.password || !a.displayName || !a.role)) {
      throw new Error('STAFF_SEED_ACCOUNTS must be a JSON array of { email, password, displayName, role }');
    }
    return parsed;
  }
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEV_STAFF_SEED !== 'true') {
    console.log('skip: no STAFF_SEED_ACCOUNTS set, and the dev accounts are not seeded in production');
    return [];
  }
  return DEV_ACCOUNTS;
}

async function main() {
  const dataSource = new DataSource({
    type: 'postgres',
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? '5432'),
    username: process.env.DB_USER ?? 'postgres',
    password: process.env.DB_PASSWORD ?? 'postgres',
    database: process.env.DB_NAME ?? 'platform_core_db',
    entities: [StaffUserEntity],
    synchronize: true,     // creates the staff table when this runs before the app's first start (a fresh hosted database)
  });
  await dataSource.initialize();
  const repo = dataSource.getRepository(StaffUserEntity);

  for (const account of accountsToSeed()) {
    const existing = await repo.findOne({ where: { email: account.email } });
    if (existing) {
      console.log(`skip (exists): ${account.email}`);
      continue;
    }
    const passwordHash = await hashPassword(account.password);
    await repo.save(
      repo.create({
        email: account.email,
        passwordHash,
        displayName: account.displayName,
        role: account.role,
        lastLoginAt: null,
      }),
    );
    console.log(`seeded: ${account.email} (${account.role})`);
  }

  await dataSource.destroy();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
