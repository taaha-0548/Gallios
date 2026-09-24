import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { StaffUserEntity } from './staff-user.entity';
import { hashPassword } from './password.util';

const SEED_ACCOUNTS: Array<{
  email: string;
  password: string;
  displayName: string;
  role: 'underwriter' | 'ops_admin';
}> = [
  { email: 'aisha.k@gallio.dev', password: 'dev-staff-password', displayName: 'Aisha K.', role: 'underwriter' },
  { email: 'ops.admin@gallio.dev', password: 'dev-staff-password', displayName: 'Ops Admin', role: 'ops_admin' },
];

async function main() {
  const dataSource = new DataSource({
    type: 'postgres',
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? '5432'),
    username: process.env.DB_USER ?? 'postgres',
    password: process.env.DB_PASSWORD ?? 'postgres',
    database: process.env.DB_NAME ?? 'platform_core_db',
    entities: [StaffUserEntity],
  });
  await dataSource.initialize();
  const repo = dataSource.getRepository(StaffUserEntity);

  for (const account of SEED_ACCOUNTS) {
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
