const { Client } = require('pg');
const fs = require('fs');
const path = require('path');
const { projectForDomain } = require('./loader_projection.js');

const OUTPUT_DIR = path.join(__dirname, '../output');

// FK-safe insert order for the CURRENT slim entity schema.
const INSERT_ORDER = [
  // Profiles / parents first
  'customers', 'businesses', 'wallet_customers', 'utility_customers',
  'borrowers', 'taxpayers', 'subscribers', 'investors', 'merchants',
  'ecommerce_customers',
  // Accounts / children
  'accounts', 'wallets', 'utility_accounts', 'credit_accounts',
  'mobile_connections', 'investment_accounts', 'stores', 'products',
  // Leaf / transaction tables
  'cards', 'loans', 'fixed_deposits', 'account_daily_balances',
  'transactions', 'wallet_transactions', 'repayment_history', 'defaults',
  'credit_inquiries', 'monthly_bills', 'bill_payments', 'tax_returns',
  'tax_payments', 'recharge_history', 'monthly_postpaid_bills',
  'investment_holdings', 'orders',
];

async function loadData() {
    const files = fs.readdirSync(OUTPUT_DIR).filter(f => f.endsWith('_data.json'));

    for (const file of files) {
        // e.g., bank001_data.json -> bank001_db
        const dbName = file.split('_')[0] + '_db';
        console.log(`\n==============================================`);
        console.log(`Processing ${file} -> Database: ${dbName}`);
        console.log(`==============================================`);

        const dataPath = path.join(OUTPUT_DIR, file);
        const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));

        // Project generator rows onto the current entity schema.
        const projected = projectForDomain(dbName, data);
        const keysToInsert = Object.keys(projected)
            .filter(k => projected[k].length > 0)
            .sort((a, b) => {
                const ia = INSERT_ORDER.indexOf(a);
                const ib = INSERT_ORDER.indexOf(b);
                if (ia === -1 && ib === -1) return a.localeCompare(b);
                if (ia === -1) return 1;
                if (ib === -1) return -1;
                return ia - ib;
            });

        // Connect to the specific database
        const client = new Client({
            host: process.env.DB_HOST || 'localhost',
            port: Number(process.env.DB_PORT || 5434),
            user: process.env.DB_USER || 'gallio',
            password: process.env.DB_PASSWORD || 'gallio',
            database: dbName
        });

        try {
            await client.connect();
            console.log(`Connected to ${dbName}`);

            await client.query('BEGIN');

            for (const key of keysToInsert) {
                const records = projected[key];
                if (records.length === 0) continue;
                const tableName = key;

                console.log(`  -> Inserting ${records.length} records into "${tableName}"`);

                // We assume all objects in the array have the same keys (projection guarantees it).
                const columns = Object.keys(records[0]);
                const colNamesStr = columns.map(c => `"${c}"`).join(', ');

                const CHUNK_SIZE = 500;
                for (let i = 0; i < records.length; i += CHUNK_SIZE) {
                    const chunk = records.slice(i, i + CHUNK_SIZE);
                    const values = [];
                    let placeholders = [];
                    let paramIndex = 1;

                    for (const row of chunk) {
                        const rowPlaceholders = [];
                        for (const col of columns) {
                            values.push(row[col]);
                            rowPlaceholders.push(`$${paramIndex++}`);
                        }
                        placeholders.push(`(${rowPlaceholders.join(', ')})`);
                    }

                    const query = `INSERT INTO "${tableName}" (${colNamesStr}) VALUES ${placeholders.join(', ')}`;

                    try {
                        await client.query(query, values);
                    } catch (insertError) {
                        console.error(`     [ERROR] Failed to insert into "${tableName}": ${insertError.message}`);
                        throw insertError;
                    }
                }
            }

            await client.query('COMMIT');
            console.log(`Successfully committed all data for ${dbName}`);

        } catch (err) {
            console.error(`[FATAL] Error processing ${dbName}. Rolling back.`);
            console.error(err);
            if (client) await client.query('ROLLBACK').catch(() => {});
        } finally {
            await client.end();
        }
    }
}

loadData().catch(console.error);
