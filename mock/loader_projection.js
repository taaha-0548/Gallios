/**
 * loader_projection.js
 * =====================
 * Maps the mock generator output (rich/legacy shape) onto the CURRENT slim
 * @gallio/provider-common entity schema so load_data_to_pg.js can bulk-insert.
 *
 * For each generator table, rows are projected to exactly the columns the
 * TypeORM entities define. Extra generator tables that don't exist in the
 * current schema (merchants/counterparties lookups, device_history,
 * order_items, payments, refunds, business_registrations, etc.) are dropped.
 *
 * Usage:
 *   const { projectForDomain, DROPPED_TABLES } = require('./loader_projection.js');
 *   const projected = projectForDomain(dbName, data); // { tableName: [rows] }
 */

const DROPPED_TABLES = new Set([
  // Lookup / reference tables absent from the current entity schema.
  // NOTE: 'merchants' is a real ecommerce table — dropped only for non-eco.
  'merchant_categories',
  'counterparties',
  'lending_institutions',
  'utility_services',
  'wallet_merchants',
  'investment_products',
  'investment_transactions',
  'dividend_payments',
  'device_history',
  'business_registrations',
  'sales_tax_profiles',
  'order_items',
  'payments',
  'refunds',
]);

// Tables that only exist for some domains (e.g. merchants is a real ecommerce
// table but a generator lookup for bank/wallet/etc.).
const DROPPED_BY_DOMAIN = {
  bank: new Set(['merchants']),
  cb: new Set(['merchants']),
  wal: new Set(['merchants']),
  utl: new Set(['merchants']),
  fbr: new Set(['merchants']),
  tel: new Set(['merchants']),
  inv: new Set(['merchants']),
};

const TABLE_ALIASES = {
  account_daily_balance: 'account_daily_balances',
  monthly_postpaid_bills: 'monthly_postpaid_bills',
};

const pick = (row, cols) => {
  const out = {};
  for (const c of cols) {
    if (row[c] !== undefined) out[c] = row[c];
  }
  return out;
};

/** Map generator column names to the current schema names for a row. */
const rename = (row, map) => {
  const out = {};
  for (const [from, to] of Object.entries(map)) {
    if (row[from] !== undefined) out[to] = row[from];
  }
  return out;
};

const PROJECTIONS = {
  // ── Bank domain ──────────────────────────────────────────────────────────
  customers: (r) =>
    pick(r, [
      'customer_id', 'cnic', 'first_name', 'last_name', 'date_of_birth',
      'gender', 'marital_status', 'phone_number', 'email', 'address',
      'occupation', 'employer_name', 'employment_type',
      'employment_start_date', 'annual_income_declared', 'created_at',
    ]),
  businesses: (r) =>
    pick(r, [
      'business_id', 'ntn', 'business_registration_number', 'business_name',
      'incorporation_date', 'legal_structure', 'industry', 'phone_number',
      'email', 'registered_address', 'annual_turnover_declared', 'created_at',
    ]),
  accounts: (r) =>
    pick(r, [
      'account_id', 'customer_id', 'business_id', 'account_number',
      'account_type', 'currency', 'opened_date', 'status',
    ]),
  account_daily_balances: (r) => {
    // Generator: balance_id + end_of_day_balance  →  schema: id + closing_balance
    const o = { ...r, ...rename(r, {
      balance_id: 'id',
      end_of_day_balance: 'closing_balance',
    }) };
    if (o.id === undefined) o.id = r.id ?? r.balance_id;
    o.currency = r.currency ?? 'PKR';
    return pick(o, ['id', 'account_id', 'balance_date', 'closing_balance', 'currency']);
  },
  cards: (r) => {
    const o = { ...r, ...rename(r, { card_status: 'status' }) };
    // Schema has no credit_limit / issued_date / minimum_due / due_date.
    o.card_network = r.card_network ?? (r.card_type === 'Credit' ? 'Visa' : 'PayPak');
    o.last_four_digits = String(r.last_four_digits ?? r.account_number ?? r.card_id ?? '').slice(-4) || '0000';
    o.status = o.status ?? r.status ?? 'Active';
    o.expiry_date = o.expiry_date ?? r.expiry_date;
    return pick(o, [
      'card_id', 'customer_id', 'card_type', 'card_network',
      'last_four_digits', 'expiry_date', 'status',
    ]);
  },
  loans: (r) =>
    pick(r, [
      'loan_id', 'customer_id', 'loan_type', 'approved_amount',
      'outstanding_balance', 'interest_rate', 'monthly_installment',
      'start_date', 'maturity_date', 'status',
    ]),
  loan_repayments: (r) => {
    // Generator: installment_date + due_amount + paid_amount + days_late
    // Schema: payment_date + amount_paid + payment_method
    const o = { ...r, ...rename(r, {
      installment_date: 'payment_date',
      paid_amount: 'amount_paid',
    }) };
    if (o.amount_paid === undefined) o.amount_paid = r.due_amount;
    o.payment_method = r.payment_method ?? 'bank_transfer';
    return pick(o, ['repayment_id', 'loan_id', 'payment_date', 'amount_paid', 'payment_method']);
  },
  transactions: (r) =>
    pick(r, [
      'transaction_id', 'account_id', 'transaction_date', 'amount', 'direction',
      'transaction_type', 'payment_channel', 'description', 'running_balance',
    ]),
  fixed_deposits: (r) => {
    const o = { ...r, ...rename(r, {
      principal_amount: 'deposit_amount',
      maturity_amount: 'maturity_amount',
    }) };
    o.deposit_amount = r.deposit_amount ?? r.principal_amount;
    o.maturity_amount = r.maturity_amount ?? r.maturity_amount;
    o.status = r.status ?? 'Active';
    return pick(o, [
      'deposit_id', 'customer_id', 'deposit_amount', 'interest_rate',
      'start_date', 'maturity_date', 'status',
    ]);
  },

  // ── Bureau domain ────────────────────────────────────────────────────────
  borrowers: (r) =>
    pick(r, [
      'borrower_id', 'cnic', 'business_registration_number',
      'first_reported_date', 'last_updated_date',
    ]),
  credit_accounts: (r) =>
    pick(r, [
      'credit_account_id', 'borrower_id', 'account_number', 'loan_type',
      'secured_flag', 'approved_amount', 'outstanding_balance', 'credit_limit',
      'monthly_installment', 'account_status', 'opened_date',
    ]),
  repayment_history: (r) =>
    pick(r, [
      'repayment_id', 'credit_account_id', 'installment_due_date',
      'installment_amount', 'payment_date', 'paid_amount', 'days_past_due',
    ]),
  defaults: (r) =>
    pick(r, [
      'default_id', 'credit_account_id', 'default_date', 'default_amount',
      'default_status',
    ]),
  credit_inquiries: (r) =>
    pick(r, [
      'inquiry_id', 'borrower_id', 'inquiry_date', 'inquiry_type', 'product_type',
    ]),

  // ── Wallet domain ────────────────────────────────────────────────────────
  wallet_customers: (r) =>
    pick(r, [
      'wallet_customer_id', 'cnic', 'mobile_number', 'registration_date', 'kyc_level',
    ]),
  wallets: (r) =>
    pick(r, [
      'wallet_id', 'wallet_customer_id', 'wallet_type', 'currency',
      'opened_date', 'wallet_status',
    ]),
  wallet_transactions: (r) => {
    // Generator omits `status`; schema requires it.
    const o = { ...r };
    o.status = r.status ?? 'completed';
    return pick(o, [
      'transaction_id', 'wallet_id', 'transaction_date', 'amount', 'direction',
      'transaction_type', 'status',
    ]);
  },

  // ── Utility domain ───────────────────────────────────────────────────────
  utility_customers: (r) =>
    pick(r, [
      'utility_customer_id', 'cnic', 'business_registration_number',
      'customer_name', 'registration_date',
    ]),
  utility_accounts: (r) => {
    // Generator: account_status → schema: status; address/connection_type not emitted.
    const o = { ...r, ...rename(r, { account_status: 'status' }) };
    o.address = r.address ?? 'Karachi';
    o.connection_type = r.connection_type ?? 'electricity';
    o.status = o.status ?? r.status ?? 'active';
    return pick(o, [
      'utility_account_id', 'utility_customer_id', 'account_number', 'address',
      'connection_type', 'connection_date', 'status',
    ]);
  },
  monthly_bills: (r) => {
    // Generator: billing_month + bill_issue_date + units_consumed + arrears_amount
    // Schema: bill_month + bill_amount + due_date + bill_status
    const o = { ...r, ...rename(r, { billing_month: 'bill_month' }) };
    o.bill_status = r.bill_status ?? (r.arrears_amount > 0 ? 'unpaid' : 'paid');
    return pick(o, [
      'bill_id', 'utility_account_id', 'bill_month', 'bill_amount', 'due_date', 'bill_status',
    ]);
  },
  bill_payments: (r) => {
    // Generator: payment_channel → schema: payment_method; paid_amount → amount_paid
    const o = { ...r, ...rename(r, {
      payment_channel: 'payment_method',
      paid_amount: 'amount_paid',
    }) };
    o.payment_method = r.payment_method ?? r.payment_channel ?? 'bank_transfer';
    o.amount_paid = o.amount_paid ?? r.amount_paid;
    return pick(o, [
      'payment_id', 'bill_id', 'payment_date', 'amount_paid', 'payment_method',
    ]);
  },

  // ── FBR domain ───────────────────────────────────────────────────────────
  taxpayers: (r) =>
    pick(r, [
      'taxpayer_id', 'cnic', 'business_registration_number', 'ntn',
      'taxpayer_type', 'registration_date', 'tax_status',
    ]),
  tax_returns: (r) => {
    // Generator: declared_income + taxable_income + tax_payable + tax_paid + filing_status
    // Schema: gross_income + tax_payable + tax_paid + return_status
    const o = { ...r, ...rename(r, {
      declared_income: 'gross_income',
      taxable_income: 'gross_income',
      filing_status: 'return_status',
    }) };
    o.gross_income = r.gross_income ?? r.declared_income ?? r.taxable_income;
    o.return_status = r.return_status ?? r.filing_status ?? 'Filed';
    return pick(o, [
      'return_id', 'taxpayer_id', 'tax_year', 'filing_date', 'gross_income',
      'tax_payable', 'tax_paid', 'return_status',
    ]);
  },
  tax_payments: (r) => {
    // Generator: return_id + payment_amount + payment_method
    // Schema: taxpayer_id + tax_year + amount + payment_type.
    // taxpayer_id cannot be derived per-row here (FK to taxpayers); skip
    // rows without it rather than insert nulls.
    if (!r.taxpayer_id && r.return_id) return null;
    const o = { ...r, ...rename(r, {
      payment_amount: 'amount',
      payment_method: 'payment_type',
    }) };
    return pick(o, [
      'payment_id', 'taxpayer_id', 'payment_date', 'tax_year', 'amount', 'payment_type',
    ]);
  },

  // ── Telco domain ─────────────────────────────────────────────────────────
  subscribers: (r) => {
    const o = { ...r, ...rename(r, { subscriber_status: 'subscriber_status' }) };
    return pick(o, [
      'subscriber_id', 'cnic', 'mobile_number', 'registration_date', 'subscriber_status',
    ]);
  },
  mobile_connections: (r) => {
    // Generator lacks sim_number + status; schema requires them.
    const o = pick(r, [
      'connection_id', 'subscriber_id', 'connection_type', 'activation_date',
    ]);
    o.sim_number = r.sim_number ?? String(r.connection_id).slice(0, 20);
    o.status = r.status ?? 'active';
    return pick(o, [
      'connection_id', 'subscriber_id', 'sim_number', 'connection_type',
      'activation_date', 'status',
    ]);
  },
  monthly_postpaid_bills: (r) => {
    // Generator: billing_month + bill_amount + paid_amount + outstanding_amount
    // Schema: bill_month + total_bill + bill_status
    const o = { ...r, ...rename(r, {
      billing_month: 'bill_month',
      bill_amount: 'total_bill',
    }) };
    o.bill_status = r.bill_status ?? (Number(r.paid_amount) > 0 ? 'paid' : 'unpaid');
    return pick(o, [
      'bill_id', 'connection_id', 'bill_month', 'total_bill', 'due_date', 'bill_status',
    ]);
  },
  recharge_history: (r) => {
    // Generator: recharge_amount + recharge_channel → schema: amount + channel
    const o = { ...r, ...rename(r, {
      recharge_amount: 'amount',
      recharge_channel: 'channel',
    }) };
    return pick(o, [
      'recharge_id', 'connection_id', 'recharge_date', 'amount', 'channel',
    ]);
  },

  // ── Investment domain ────────────────────────────────────────────────────
  investors: (r) => {
    const o = { ...r, ...rename(r, { investor_status: 'investor_status' }) };
    return pick(o, [
      'investor_id', 'cnic', 'business_registration_number',
      'registration_date', 'investor_status',
    ]);
  },
  investment_accounts: (r) =>
    pick(r, [
      'investment_account_id', 'investor_id', 'account_number', 'account_type',
      'opened_date', 'account_status',
    ]),
  investment_holdings: (r) => {
    // Generator: units_owned + average_purchase_price (+ product_id)
    // Schema: quantity + current_value
    const o = { ...r, ...rename(r, { units_owned: 'quantity' }) };
    o.current_value = r.current_value ?? r.average_purchase_price;
    o.product_name = r.product_name ?? 'Mutual Fund';
    return pick(o, [
      'holding_id', 'investment_account_id', 'product_name', 'quantity', 'current_value',
    ]);
  },

  // ── Ecommerce domain ─────────────────────────────────────────────────────
  merchants: (r) =>
    pick(r, [
      'merchant_id', 'business_registration_number', 'merchant_name',
      'registration_date', 'merchant_status',
    ]),
  stores: (r) => {
    const o = pick(r, ['store_id', 'merchant_id', 'store_name']);
    o.store_category = r.store_category ?? 'general';
    o.city = r.city ?? 'Lahore';
    return pick(o, [
      'store_id', 'merchant_id', 'store_name', 'store_category', 'city',
    ]);
  },
  products: (r) => {
    // Generator: unit_price → schema: price
    const o = { ...r, ...rename(r, { unit_price: 'price' }) };
    o.price = o.price ?? r.price;
    return pick(o, ['product_id', 'store_id', 'product_name', 'price']);
  },
  ecommerce_customers: (r) => {
    // Generator emits "customers" for ecommerce (phone_number + first_order_date).
    return pick(r, ['customer_id', 'phone_number', 'first_order_date']);
  },
  orders: (r) =>
    pick(r, [
      'order_id', 'store_id', 'customer_id', 'order_date', 'order_status', 'total_amount',
    ]),
};

// Ecommerce generator emits its buyer table under "customers"; the bank
// generator also emits "customers". Resolve per domain:
//   bank/cb → customers (bank customer)
//   eco     → customers → ecommerce_customers (buyer, see DOMAIN_TABLE_RENAMES)
const DOMAIN_TABLE_RENAMES = {
  eco: { customers: 'ecommerce_customers' },
};

// DB name prefix → domain key. bank001_db → bank, eco001_db → eco, etc.
const DOMAIN_BY_DB = {
  bank001: 'bank', bank002: 'bank', bank003: 'bank', bank004: 'bank', bank005: 'bank',
  cb001: 'cb',
  wal001: 'wal', wal002: 'wal', wal003: 'wal', wal004: 'wal',
  utl001: 'utl', utl002: 'utl', utl003: 'utl', utl004: 'utl', utl005: 'utl',
  fbr001: 'fbr',
  tel001: 'tel', tel002: 'tel', tel003: 'tel', tel004: 'tel',
  inv001: 'inv', inv002: 'inv', inv003: 'inv', inv004: 'inv', inv005: 'inv',
  eco001: 'eco', eco002: 'eco', eco003: 'eco',
};

function projectForDomain(dbName, data) {
  const prefix = dbName.split('_')[0];
  const domain = DOMAIN_BY_DB[prefix] || 'bank';
  const renames = DOMAIN_TABLE_RENAMES[domain] || {};
  const dropped = new Set(DROPPED_TABLES);
  for (const t of DROPPED_BY_DOMAIN[domain] || []) dropped.add(t);
  const out = {};
  for (const [table, rows] of Object.entries(data)) {
    if (!Array.isArray(rows) || rows.length === 0) continue;
    if (dropped.has(table)) continue;
    const renamed = renames[table] || table;
    const targetTable = TABLE_ALIASES[renamed] || renamed;
    const proj = PROJECTIONS[targetTable] || PROJECTIONS[table];
    if (!proj) continue; // unknown generator table — skip
    const projected = rows.map(proj).filter(Boolean); // drop null projections
    if (projected.length === 0) continue;
    out[targetTable] = projected;
  }
  return out;
}

module.exports = { projectForDomain, DROPPED_TABLES };
