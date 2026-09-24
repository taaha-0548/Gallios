const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const OUTPUT_DIR = path.join(__dirname, '../output');

function pgConfig(dbName) {
  return {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5434),
    user: process.env.DB_USER || 'gallio',
    password: process.env.DB_PASSWORD || 'gallio',
    database: dbName,
  };
}

(async () => {
  if (!fs.existsSync(OUTPUT_DIR)) {
    console.error(`Output directory not found: ${OUTPUT_DIR}. Run generate_all.py first.`);
    process.exit(1);
  }

  const files = fs.readdirSync(OUTPUT_DIR).filter((f) => f.endsWith('_data.json'));
  let successCount = 0;

  for (const file of files) {
    const dbName = file.split('_')[0] + '_db';
    const client = new Client(pgConfig(dbName));
    try {
      await client.connect();
      const res = await client.query(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'",
      );
      let totalRows = 0;
      for (const row of res.rows) {
        const countRes = await client.query(`SELECT COUNT(*) FROM "${row.table_name}"`);
        totalRows += parseInt(countRes.rows[0].count, 10);
      }
      console.log(`${dbName}: ${totalRows} total rows across ${res.rows.length} tables`);
      if (totalRows > 0) successCount++;
    } catch (e) {
      console.log(`${dbName}: ERROR - ${e.message}`);
    } finally {
      await client.end();
    }
  }
  console.log(`\nSuccessfully verified ${successCount} out of ${files.length} databases.`);
})();
