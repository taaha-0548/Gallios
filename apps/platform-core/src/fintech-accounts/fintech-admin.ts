import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { FintechEntity, FintechStatus } from './fintech.entity';

/**
 * The operator's tool for fintech accounts (OPS-4): list them, and disable or re-enable one.
 *
 *   pnpm --filter @gallio/platform-core fintechs list
 *   pnpm --filter @gallio/platform-core fintechs disable <client ID or developer email>
 *   pnpm --filter @gallio/platform-core fintechs enable  <client ID or developer email>
 *
 * It talks to the platform database directly (DB_* settings, as the app does), and the API honours a change on the
 * next call, so there is no restart.
 */

const USAGE = `Usage:
  fintechs list
  fintechs disable <client ID or developer email>
  fintechs enable  <client ID or developer email>`;

class UsageError extends Error {}

function pad(cells: string[], widths: number[]): string {
  return cells.map((cell, i) => cell.padEnd(widths[i])).join('  ').trimEnd();
}

function table(fintechs: FintechEntity[]): string {
  if (fintechs.length === 0) return 'No fintechs.';
  const header = ['NAME', 'CLIENT ID', 'STATUS'];
  const rows = fintechs.map((f) => [f.name, f.clientId, f.status]);
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((row) => row[i].length)));
  return [pad(header, widths), ...rows.map((row) => pad(row, widths))].join('\n');
}

/** A client ID, or the email a developer signed the fintech up with (any case). */
async function findFintech(dataSource: DataSource, identifier: string): Promise<FintechEntity | null> {
  const fintechs = dataSource.getRepository(FintechEntity);
  if (!identifier.includes('@')) return fintechs.findOne({ where: { clientId: identifier } });

  // The developer table exists once developers can sign up, so look for it rather than assume it.
  const [{ present }] = await dataSource.query(`SELECT to_regclass('developer') IS NOT NULL AS present`);
  if (!present) return null;
  const [developer] = await dataSource.query(`SELECT fintech_id FROM developer WHERE email = $1`, [
    identifier.toLowerCase(),
  ]);
  return developer ? fintechs.findOne({ where: { id: developer.fintech_id } }) : null;
}

async function setStatus(dataSource: DataSource, identifier: string, status: FintechStatus): Promise<string> {
  const fintech = await findFintech(dataSource, identifier);
  if (!fintech) throw new Error(`No fintech found for ${identifier}`);
  await dataSource.getRepository(FintechEntity).update({ id: fintech.id }, { status });
  return `${fintech.name} (${fintech.clientId}) is now ${status}`;
}

async function run(args: string[], dataSource: DataSource): Promise<string> {
  const [command, identifier, ...extra] = args;
  if (command === 'list' && !identifier) {
    return table(await dataSource.getRepository(FintechEntity).find({ order: { createdAt: 'ASC' } }));
  }
  if ((command === 'disable' || command === 'enable') && identifier && extra.length === 0) {
    return setStatus(dataSource, identifier, command === 'disable' ? 'disabled' : 'active');
  }
  throw new UsageError(USAGE);
}

async function main() {
  const args = process.argv.slice(2);
  const dataSource = new DataSource({
    type: 'postgres',
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? '5432'),
    username: process.env.DB_USER ?? 'postgres',
    password: process.env.DB_PASSWORD ?? 'postgres',
    database: process.env.DB_NAME ?? 'platform_core_db',
    entities: [FintechEntity],
    synchronize: true, // adds the status column when this runs before the app has started on this database
  });
  try {
    // Check usage before touching the database, so a typo never needs a connection.
    if (!['list', 'disable', 'enable'].includes(args[0] ?? '')) throw new UsageError(USAGE);
    await dataSource.initialize();
    console.log(await run(args, dataSource));
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  } finally {
    if (dataSource.isInitialized) await dataSource.destroy();
  }
}

void main();
