/**
 * truncate_all.js — wipe all data from every provider DB so a clean re-run of
 * load_data_to_pg.js can proceed (and seed runners can re-seed TEST identities).
 * Usage: node truncate_all.js
 */
const { Client } = require('pg');

const DBS = [
  'bank001_db','bank002_db','bank003_db','bank004_db','bank005_db',
  'cb001_db','wal001_db','wal002_db','wal003_db','wal004_db',
  'utl001_db','utl002_db','utl003_db','utl004_db','utl005_db',
  'fbr001_db','tel001_db','tel002_db','tel003_db','tel004_db',
  'inv001_db','inv002_db','inv003_db','inv004_db','inv005_db',
  'eco001_db','eco002_db','eco003_db',
];

async function truncateDb(name) {
  const client = new Client({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5434),
    user: process.env.DB_USER || 'gallio',
    password: process.env.DB_PASSWORD || 'gallio',
    database: name,
  });
  await client.connect();
  try {
    const res = await client.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema='public'`
    );
    const tables = res.rows.map(r => r.table_name);
    // TRUNCATE ... CASCADE in one statement handles FK order.
    if (tables.length) {
      await client.query(`TRUNCATE TABLE "${tables.join('", "')}" CASCADE`);
    }
    console.log(`Truncated ${tables.length} tables in ${name}`);
  } finally {
    await client.end();
  }
}

(async () => {
  for (const db of DBS) {
    await truncateDb(db);
  }
  console.log('All provider DBs truncated.');
})();
