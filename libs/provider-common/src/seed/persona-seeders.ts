/**
 * One seeder per provider: turns the shared personas (./personas.ts) into rows in that provider's own tables.
 *
 * Each seeder is idempotent (a person who already exists is skipped), so it is safe on every start. They run from
 * the providers' existing SEED_ON_STARTUP hooks when SEED_PERSONAS is set (see personaCountFromEnv).
 *
 * Time series (transactions, bills, repayments) are dated back from "now", so the connector's 365-day lookback window
 * is always populated, whenever the database is seeded.
 */
import type { ObjectLiteral, Repository } from 'typeorm';
import { AccountEntity } from '../entities/bank/account.entity.js';
import { BusinessEntity, CustomerEntity } from '../entities/bank/customer.entity.js';
import { CardEntity, FixedDepositEntity, LoanEntity } from '../entities/bank/loan.entity.js';
import { TransactionEntity } from '../entities/bank/transaction.entity.js';
import {
  BorrowerEntity, CreditAccountEntity, CreditInquiryEntity, DefaultEntity, RepaymentHistoryEntity,
} from '../entities/bureau/bureau.entities.js';
import { TaxPaymentEntity, TaxReturnEntity, TaxpayerEntity } from '../entities/fbr/fbr.entities.js';
import { WalletCustomerEntity, WalletEntity, WalletTransactionEntity } from '../entities/wallet/wallet.entities.js';
import {
  MobileConnectionEntity, PostpaidBillEntity, RechargeHistoryEntity, SubscriberEntity,
} from '../entities/telco/telco.entities.js';
import {
  BillPaymentEntity, MonthlyBillEntity, UtilityAccountEntity, UtilityCustomerEntity,
} from '../entities/utility/utility.entities.js';
import { InvestmentAccountEntity, InvestmentHoldingEntity, InvestorEntity } from '../entities/investment/investment.entities.js';
import {
  EcommerceCustomerEntity, MerchantEntity, OrderEntity, ProductEntity, StoreEntity,
} from '../entities/ecommerce/ecommerce.entities.js';
import { INVESTMENT_PRODUCTS, isoDate, monthsAgo, type Persona } from './personas.js';

const money = (n: number) => n.toFixed(2);
const CHUNK = 800;

async function insertAll<T extends ObjectLiteral>(repo: Repository<T>, rows: Record<string, unknown>[]) {
  for (let i = 0; i < rows.length; i += CHUNK) await repo.insert(rows.slice(i, i + CHUNK) as never);
}

/** How many of the last 12 months were late, spread over the older months first. */
function lateMonths(onTimeRate: number): Set<number> {
  const late = Math.round((1 - Math.min(1, Math.max(0, onTimeRate))) * 12);
  return new Set(Array.from({ length: late }, (_, i) => 11 - i * 2 > 0 ? 11 - i * 2 : i));       // months-ago indexes, oldest-ish first
}

// ── banking ─────────────────────────────────────────────────────────────────────────────────────────────────────
export interface BankRepos {
  customers: Repository<CustomerEntity>;
  businesses: Repository<BusinessEntity>;
  accounts: Repository<AccountEntity>;
  transactions: Repository<TransactionEntity>;
  loans: Repository<LoanEntity>;
  cards: Repository<CardEntity>;
  fixedDeposits: Repository<FixedDepositEntity>;
}

function statement(accountId: string, months: number, openingBalance: number, credits: { amount: number; type: string; day: number }[], spend: number, spendCount: number) {
  const rows: Record<string, unknown>[] = [];
  let balance = openingBalance;
  for (let m = months - 1; m >= 0; m--) {
    const events: { day: number; amount: number; direction: 'CREDIT' | 'DEBIT'; type: string }[] = [
      ...credits.map((c) => ({ day: c.day, amount: c.amount, direction: 'CREDIT' as const, type: c.type })),
      ...Array.from({ length: spendCount }, (_, k) => ({ day: 4 + k * Math.floor(22 / spendCount), amount: spend / spendCount, direction: 'DEBIT' as const, type: ['UTILITY', 'RETAIL', 'TRANSFER', 'FOOD', 'FUEL'][k % 5] })),
    ].sort((a, b) => a.day - b.day);
    for (const e of events) {
      const amount = e.direction === 'DEBIT' ? Math.min(e.amount, Math.max(0, balance)) : e.amount;
      if (amount <= 0) continue;
      balance += e.direction === 'CREDIT' ? amount : -amount;
      rows.push({
        account_id: accountId, transaction_date: monthsAgo(m, e.day), amount: money(amount), direction: e.direction,
        transaction_type: e.type, payment_channel: e.direction === 'CREDIT' ? 'IBFT' : 'POS', description: null, running_balance: money(balance),
      });
    }
  }
  return rows;
}

export async function seedBankPersonas(r: BankRepos, personas: Persona[]) {
  for (const p of personas) {
    if (!(await r.customers.findOne({ where: { cnic: p.cnic } }))) {
      const customer = await r.customers.save(r.customers.create({
        cnic: p.cnic, first_name: p.firstName, last_name: p.lastName, date_of_birth: p.dateOfBirth, gender: p.gender,
        marital_status: p.maritalStatus, phone_number: p.mobile, email: p.email, address: p.city, occupation: p.occupation,
        employer_name: p.employer, employment_type: p.employmentType, employment_start_date: isoDate(monthsAgo(p.employmentMonths)),
        annual_income_declared: money(p.monthlyIncome * 12),
      }));
      const account = await r.accounts.save(r.accounts.create({
        customer_id: customer.customer_id, account_number: `PK-${p.cnic}-001`, account_type: p.employmentType === 'salaried' ? 'salary' : 'current',
        currency: 'PKR', opened_date: isoDate(monthsAgo(p.bank.historyMonths)), status: 'Active',
      }));
      const months = Math.min(12, p.bank.historyMonths);
      await insertAll(r.transactions, statement(
        account.account_id, months, p.bank.openingBalance,
        [{ amount: p.monthlyIncome, type: p.employmentType === 'salaried' ? 'SALARY' : 'BUSINESS_INCOME', day: 1 }],
        p.monthlyIncome * p.bank.outflowRatio, 5,
      ));
      for (const loan of p.loans.filter((l) => l.atThisBank)) {
        if (loan.type === 'credit_card') {
          await r.cards.save(r.cards.create({
            customer_id: customer.customer_id, card_type: 'credit', card_network: p.index % 2 ? 'Visa' : 'Mastercard',
            last_four_digits: String(1000 + ((p.index * 7919) % 9000)), expiry_date: isoDate(monthsAgo(-30)), status: 'Active',
          }));
        } else {
          await r.loans.save(r.loans.create({
            customer_id: customer.customer_id, loan_type: loan.type, approved_amount: money(loan.approved),
            outstanding_balance: money(loan.outstanding), interest_rate: money(loan.rate), monthly_installment: money(loan.installment),
            start_date: isoDate(monthsAgo(loan.startMonthsAgo)), maturity_date: isoDate(monthsAgo(loan.startMonthsAgo - loan.termMonths)), status: loan.status,
          }));
        }
      }
      if (p.bank.fixedDeposit > 0) {
        await r.fixedDeposits.save(r.fixedDeposits.create({
          customer_id: customer.customer_id, deposit_amount: money(p.bank.fixedDeposit), interest_rate: '15.50',
          start_date: isoDate(monthsAgo(8)), maturity_date: isoDate(monthsAgo(-4)), status: 'Active',
        }));
      }
    }

    const b = p.business;
    if (b && !(await r.businesses.findOne({ where: { business_registration_number: b.brn } }))) {
      const business = await r.businesses.save(r.businesses.create({
        ntn: b.ntn, business_registration_number: b.brn, business_name: b.name, incorporation_date: isoDate(monthsAgo(b.incorporatedMonthsAgo)),
        legal_structure: b.legalStructure, industry: b.industry, phone_number: p.mobile, email: `info.${p.index}@example.com`,
        registered_address: p.city, annual_turnover_declared: money(b.annualTurnover),
      }));
      const account = await r.accounts.save(r.accounts.create({
        business_id: business.business_id, account_number: `PK-${b.brn}-001`, account_type: 'business_current', currency: 'PKR',
        opened_date: isoDate(monthsAgo(Math.min(b.incorporatedMonthsAgo, 96))), status: 'Active',
      }));
      const monthly = b.annualTurnover / 12;
      await insertAll(r.transactions, statement(
        account.account_id, 12, monthly * 0.4,
        [{ amount: monthly * 0.45, type: 'SALES', day: 6 }, { amount: monthly * 0.35, type: 'SALES', day: 14 }, { amount: monthly * 0.2, type: 'SALES', day: 24 }],
        monthly * 0.88, 6,
      ));
    }
  }
}

// ── credit bureau ───────────────────────────────────────────────────────────────────────────────────────────────
export interface BureauRepos {
  borrowers: Repository<BorrowerEntity>;
  accounts: Repository<CreditAccountEntity>;
  repayments: Repository<RepaymentHistoryEntity>;
  defaults: Repository<DefaultEntity>;
  inquiries: Repository<CreditInquiryEntity>;
}

async function reportAccount(r: BureauRepos, borrowerId: string, number: string, spec: { type: string; secured: boolean; approved: number; outstanding: number; limit?: number; installment: number; status: string; openedMonthsAgo: number; dpd: number[] }) {
  const account = await r.accounts.save(r.accounts.create({
    borrower_id: borrowerId, account_number: number, loan_type: spec.type, secured_flag: spec.secured, approved_amount: money(spec.approved),
    outstanding_balance: money(spec.outstanding), credit_limit: spec.limit != null ? money(spec.limit) : null, monthly_installment: money(spec.installment),
    account_status: spec.status, opened_date: isoDate(monthsAgo(spec.openedMonthsAgo)),
  }));
  const rows: Record<string, unknown>[] = [];
  for (let i = 0; i < 12; i++) {
    const ago = 11 - i;
    if (ago > spec.openedMonthsAgo) continue;                                         // the account did not exist yet
    const due = monthsAgo(ago, 5);
    const dpd = spec.dpd[i] ?? 0;
    const paid = dpd < 90;
    rows.push({
      credit_account_id: account.credit_account_id, installment_due_date: isoDate(due), installment_amount: money(spec.installment),
      payment_date: paid ? isoDate(new Date(due.getTime() + dpd * 86_400_000)) : null, paid_amount: paid ? money(spec.installment) : null, days_past_due: dpd,
    });
  }
  await insertAll(r.repayments, rows);
  return account;
}

export async function seedBureauPersonas(r: BureauRepos, personas: Persona[]) {
  for (const p of personas) {
    if (!(await r.borrowers.findOne({ where: { cnic: p.cnic } }))) {
      const borrower = await r.borrowers.save(r.borrowers.create({
        cnic: p.cnic, first_reported_date: isoDate(monthsAgo(p.bureau.firstReportedMonthsAgo)), last_updated_date: isoDate(monthsAgo(0, 1)),
      }));
      let firstAccountId: string | null = null;
      let n = 0;
      for (const loan of p.loans) {
        const account = await reportAccount(r, borrower.borrower_id, `${loan.lender.replace(/\W/g, '').slice(0, 4).toUpperCase()}-${loan.type.toUpperCase()}-${p.index}-${++n}`, {
          type: loan.type, secured: loan.type === 'auto', approved: loan.approved, outstanding: loan.outstanding, limit: loan.limit,
          installment: loan.installment, status: loan.status, openedMonthsAgo: loan.startMonthsAgo, dpd: loan.dpd,
        });
        if (loan.status === 'Default') firstAccountId ??= account.credit_account_id;
      }
      if (p.defaults.length && firstAccountId) {
        await r.defaults.insert(p.defaults.map((d) => ({
          credit_account_id: firstAccountId, default_date: isoDate(monthsAgo(d.monthsAgo)), default_amount: money(d.amount), default_status: 'Active',
        })) as never);
      }
      await insertAll(r.inquiries, Array.from({ length: p.bureau.inquiries }, (_, i) => ({
        borrower_id: borrower.borrower_id, inquiry_date: isoDate(new Date(Date.now() - (6 + i * 11) * 86_400_000)),
        inquiry_type: 'Hard', product_type: i % 2 ? 'credit_card' : 'personal_loan',
      })));
    }

    const b = p.business;
    if (b && !(await r.borrowers.findOne({ where: { business_registration_number: b.brn } }))) {
      const biz = await r.borrowers.save(r.borrowers.create({
        business_registration_number: b.brn, first_reported_date: isoDate(monthsAgo(Math.min(b.incorporatedMonthsAgo, 72))), last_updated_date: isoDate(monthsAgo(0, 1)),
      }));
      if (b.loan) {
        await reportAccount(r, biz.borrower_id, `BIZ-${p.index}-001`, {
          type: 'business', secured: true, approved: b.loan.approved, outstanding: b.loan.outstanding, installment: b.loan.installment,
          status: 'Active', openedMonthsAgo: 30, dpd: b.loan.dpd,
        });
      }
    }
  }
}

// ── tax authority ───────────────────────────────────────────────────────────────────────────────────────────────
export interface FbrRepos {
  taxpayers: Repository<TaxpayerEntity>;
  returns: Repository<TaxReturnEntity>;
  payments: Repository<TaxPaymentEntity>;
}

/** A simplified progressive slab (not the statutory one): nothing under 600k, then 5 / 15 / 25 / 32 % bands. */
function taxPayable(gross: number): number {
  const bands: [number, number][] = [[600_000, 0], [1_200_000, 0.05], [2_200_000, 0.15], [3_200_000, 0.25], [Infinity, 0.32]];
  let tax = 0;
  let floor = 0;
  for (const [ceiling, rate] of bands) {
    if (gross > floor) tax += (Math.min(gross, ceiling) - floor) * rate;
    floor = ceiling;
  }
  return Math.round(tax);
}

export async function seedFbrPersonas(r: FbrRepos, personas: Persona[]) {
  const year = new Date().getUTCFullYear();
  for (const p of personas) {
    if (!(await r.taxpayers.findOne({ where: { cnic: p.cnic } }))) {
      const taxpayer = await r.taxpayers.save(r.taxpayers.create({
        cnic: p.cnic, ntn: p.ntn, taxpayer_type: 'individual', registration_date: isoDate(monthsAgo(Math.min(p.bank.historyMonths, 96))),
        tax_status: p.tax.filer ? 'Active Filer' : 'Non-Filer',
      }));
      if (p.tax.filer) {
        const paidRate = p.archetype === 'stretched' || p.archetype === 'delinquent' ? 0.85 : 1;
        for (let k = 1; k <= p.tax.years; k++) {
          const gross = Math.round(p.monthlyIncome * 12 * p.tax.declaredShare * (k === 1 ? 1 : 0.9));
          const payable = taxPayable(gross);
          const paid = Math.round(payable * paidRate);
          await r.returns.save(r.returns.create({
            taxpayer_id: taxpayer.taxpayer_id, tax_year: year - k, filing_date: `${year - k + 1}-0${1 + (p.index % 8)}-15`,
            gross_income: money(gross), tax_payable: money(payable), tax_paid: money(paid), return_status: 'Filed',
          }));
          await r.payments.save(r.payments.create({
            taxpayer_id: taxpayer.taxpayer_id, payment_date: `${year - k + 1}-0${1 + (p.index % 8)}-10`, tax_year: year - k, amount: money(paid), payment_type: 'Withholding + advance',
          }));
        }
      }
    }
    const b = p.business;
    if (b && !(await r.taxpayers.findOne({ where: { business_registration_number: b.brn } }))) {
      const taxpayer = await r.taxpayers.save(r.taxpayers.create({
        cnic: null, ntn: b.ntn, business_registration_number: b.brn, taxpayer_type: 'company',
        registration_date: isoDate(monthsAgo(Math.min(b.incorporatedMonthsAgo, 120))), tax_status: 'Active Filer',
      }));
      const payable = Math.round(b.annualTurnover * 0.085);
      await r.returns.save(r.returns.create({
        taxpayer_id: taxpayer.taxpayer_id, tax_year: year - 1, filing_date: `${year}-0${1 + (p.index % 8)}-20`, gross_income: money(b.annualTurnover),
        tax_payable: money(payable), tax_paid: money(Math.round(payable * b.taxPaidRate)), return_status: 'Filed',
      }));
    }
  }
}

// ── wallet ──────────────────────────────────────────────────────────────────────────────────────────────────────
export interface WalletRepos {
  customers: Repository<WalletCustomerEntity>;
  wallets: Repository<WalletEntity>;
  transactions: Repository<WalletTransactionEntity>;
}

export async function seedWalletPersonas(r: WalletRepos, personas: Persona[]) {
  for (const p of personas) {
    const w = p.wallet;
    if (!w || (await r.customers.findOne({ where: { cnic: p.cnic } }))) continue;
    const customer = await r.customers.save(r.customers.create({
      cnic: p.cnic, mobile_number: p.mobile, registration_date: isoDate(monthsAgo(w.activeMonths + 2)), kyc_level: w.kyc,
    }));
    const wallet = await r.wallets.save(r.wallets.create({
      wallet_customer_id: customer.wallet_customer_id, wallet_type: 'mobile_wallet', currency: 'PKR', opened_date: isoDate(monthsAgo(w.activeMonths + 2)), wallet_status: 'Active',
    }));
    const rows: Record<string, unknown>[] = [];
    for (let m = Math.min(12, w.activeMonths) - 1; m >= 0; m--) {
      for (let k = 0; k < 3; k++) rows.push({ wallet_id: wallet.wallet_id, transaction_date: monthsAgo(m, 3 + k * 9), amount: money(w.monthlyInflow / 3), direction: 'CREDIT', transaction_type: k ? 'transfer_in' : 'cash_in', status: 'Success' });
      for (let k = 0; k < 4; k++) rows.push({ wallet_id: wallet.wallet_id, transaction_date: monthsAgo(m, 5 + k * 6), amount: money(w.monthlyOutflow / 4), direction: 'DEBIT', transaction_type: ['bill_payment', 'p2p', 'merchant', 'airtime'][k], status: 'Success' });
    }
    await insertAll(r.transactions, rows);
  }
}

// ── telco ───────────────────────────────────────────────────────────────────────────────────────────────────────
export interface TelcoRepos {
  subscribers: Repository<SubscriberEntity>;
  connections: Repository<MobileConnectionEntity>;
  bills: Repository<PostpaidBillEntity>;
  recharges: Repository<RechargeHistoryEntity>;
}

export async function seedTelcoPersonas(r: TelcoRepos, personas: Persona[]) {
  for (const p of personas) {
    const t = p.telco;
    if (!t || (await r.subscribers.findOne({ where: { cnic: p.cnic } }))) continue;
    const subscriber = await r.subscribers.save(r.subscribers.create({
      cnic: p.cnic, mobile_number: p.mobile, registration_date: isoDate(monthsAgo(t.tenureMonths)), subscriber_status: 'Active',
    }));
    const connection = await r.connections.save(r.connections.create({
      subscriber_id: subscriber.subscriber_id, sim_number: `8992${String(1_000_000_000 + p.index * 104_729).slice(0, 10)}`,
      connection_type: t.postpaid ? 'postpaid' : 'prepaid', activation_date: isoDate(monthsAgo(t.tenureMonths)), status: 'Active',
    }));
    const late = lateMonths(t.onTimeRate);
    if (t.postpaid) {
      await insertAll(r.bills, Array.from({ length: Math.min(12, t.tenureMonths) }, (_, i) => ({
        connection_id: connection.connection_id, bill_month: isoDate(monthsAgo(11 - i, 1)), total_bill: money(t.monthlyBill * (0.85 + ((i * 7 + p.index) % 5) * 0.08)),
        due_date: isoDate(monthsAgo(11 - i, 20)), bill_status: late.has(11 - i) ? 'Overdue' : 'Paid',
      })));
    } else {
      await insertAll(r.recharges, Array.from({ length: Math.min(12, t.tenureMonths) * 2 }, (_, i) => ({
        connection_id: connection.connection_id, recharge_date: monthsAgo(Math.floor(i / 2), i % 2 ? 4 : 18), amount: money(t.monthlyBill / 2), channel: i % 3 ? 'app' : 'retailer',
      })));
    }
  }
}

// ── utilities ───────────────────────────────────────────────────────────────────────────────────────────────────
export interface UtilityRepos {
  customers: Repository<UtilityCustomerEntity>;
  accounts: Repository<UtilityAccountEntity>;
  bills: Repository<MonthlyBillEntity>;
  payments: Repository<BillPaymentEntity>;
}

async function seedBills(r: UtilityRepos, accountId: string, monthlyBill: number, onTimeRate: number, seed: number) {
  const late = lateMonths(onTimeRate);
  const bills = await r.bills.save(Array.from({ length: 12 }, (_, i) => r.bills.create({
    utility_account_id: accountId, bill_month: isoDate(monthsAgo(11 - i, 1)), bill_amount: money(monthlyBill * (0.8 + ((i * 5 + seed) % 6) * 0.07)),
    due_date: isoDate(monthsAgo(11 - i, 25)), bill_status: late.has(11 - i) && (i + seed) % 3 === 0 ? 'Overdue' : 'Paid',
  })));
  await insertAll(r.payments, bills.filter((b) => b.bill_status === 'Paid').map((b, i) => {
    const ago = 11 - bills.indexOf(b);
    return {
      bill_id: b.bill_id, payment_date: isoDate(late.has(ago) ? monthsAgo(ago, 29) : monthsAgo(ago, 21)),     // after the 25th due date, or before it
      amount_paid: b.bill_amount, payment_method: i % 2 ? 'app' : 'bank',
    };
  }));
}

export async function seedUtilityPersonas(r: UtilityRepos, personas: Persona[]) {
  for (const p of personas) {
    const u = p.utility;
    if (u && !(await r.customers.findOne({ where: { cnic: p.cnic } }))) {
      const customer = await r.customers.save(r.customers.create({ cnic: p.cnic, customer_name: `${p.firstName} ${p.lastName}`, registration_date: isoDate(monthsAgo(u.tenureMonths)) }));
      for (let a = 0; a < u.accounts; a++) {
        const account = await r.accounts.save(r.accounts.create({
          utility_customer_id: customer.utility_customer_id, account_number: `${a ? 'GAS' : 'ELC'}-${p.index}-${1000 + p.index * 13}`, address: `${p.city}, house ${10 + p.index}`,
          connection_type: a ? 'Gas' : 'Electricity', connection_date: isoDate(monthsAgo(u.tenureMonths)), status: 'Active',
        }));
        await seedBills(r, account.utility_account_id, a ? u.monthlyBill * 0.4 : u.monthlyBill, u.onTimeRate, p.index + a);
      }
    }
    const b = p.business;
    if (b && !(await r.customers.findOne({ where: { business_registration_number: b.brn } }))) {
      const customer = await r.customers.save(r.customers.create({ business_registration_number: b.brn, customer_name: b.name, registration_date: isoDate(monthsAgo(48)) }));
      const account = await r.accounts.save(r.accounts.create({
        utility_customer_id: customer.utility_customer_id, account_number: `ELC-B-${p.index}-${2000 + p.index * 11}`, address: `${p.city}, industrial area`,
        connection_type: 'Electricity', connection_date: isoDate(monthsAgo(48)), status: 'Active',
      }));
      await seedBills(r, account.utility_account_id, b.annualTurnover * 0.004, p.archetype === 'steady' ? 0.88 : 0.97, p.index);
    }
  }
}

// ── investments ─────────────────────────────────────────────────────────────────────────────────────────────────
export interface InvestmentRepos {
  investors: Repository<InvestorEntity>;
  accounts: Repository<InvestmentAccountEntity>;
  holdings: Repository<InvestmentHoldingEntity>;
}

export async function seedInvestmentPersonas(r: InvestmentRepos, personas: Persona[]) {
  for (const p of personas) {
    const inv = p.investment;
    if (!inv || (await r.investors.findOne({ where: { cnic: p.cnic } }))) continue;
    const investor = await r.investors.save(r.investors.create({ cnic: p.cnic, registration_date: isoDate(monthsAgo(48)), investor_status: 'Active' }));
    const account = await r.accounts.save(r.accounts.create({
      investor_id: investor.investor_id, account_number: `AKD-${p.index}-${100000 + p.index * 17}`, account_type: 'brokerage', opened_date: isoDate(monthsAgo(48)), account_status: 'Active',
    }));
    const liquid = inv.portfolio * inv.liquidShare;
    const liquidProducts = INVESTMENT_PRODUCTS.filter((name) => !/certificate/i.test(name));
    const holdings = [
      { name: liquidProducts[p.index % liquidProducts.length], value: liquid * 0.5 },
      { name: liquidProducts[(p.index + 3) % liquidProducts.length], value: liquid * 0.5 },
      { name: 'National Savings Certificate', value: inv.portfolio - liquid },                  // locked in: not counted as liquid
    ];
    await insertAll(r.holdings, holdings.map((h, i) => ({
      investment_account_id: account.investment_account_id, product_name: h.name, quantity: money(h.value / (50 + i * 40)), current_value: money(h.value),
    })));
  }
}

// ── e-commerce (business owners only) ───────────────────────────────────────────────────────────────────────────
export interface EcommerceRepos {
  merchants: Repository<MerchantEntity>;
  stores: Repository<StoreEntity>;
  products: Repository<ProductEntity>;
  customers: Repository<EcommerceCustomerEntity>;
  orders: Repository<OrderEntity>;
}

export async function seedEcommercePersonas(r: EcommerceRepos, personas: Persona[]) {
  for (const p of personas) {
    const b = p.business;
    const shop = b?.ecommerce;
    if (!b || !shop || (await r.merchants.findOne({ where: { business_registration_number: b.brn } }))) continue;
    const merchant = await r.merchants.save(r.merchants.create({
      business_registration_number: b.brn, merchant_name: b.name, registration_date: isoDate(monthsAgo(30)), merchant_status: 'Active',
    }));
    const buyer = await r.customers.save(r.customers.create({ phone_number: `0391-${String(1_000_000 + p.index * 31)}`, first_order_date: isoDate(monthsAgo(11)) }));
    for (let s = 0; s < shop.stores; s++) {
      const store = await r.stores.save(r.stores.create({ merchant_id: merchant.merchant_id, store_name: `${b.name.split(' ')[0]} Store ${s + 1}`, store_category: b.industry, city: p.city }));
      await insertAll(r.products, [0, 1, 2].map((k) => ({ store_id: store.store_id, product_name: `Product ${k + 1}`, price: money(shop.avgOrder * (0.6 + k * 0.4)) })));
      const orders: Record<string, unknown>[] = [];
      const perMonth = Math.min(60, shop.monthlyOrders);
      for (let m = 11; m >= 0; m--) {
        for (let o = 0; o < perMonth; o++) {
          const roll = ((o * 37 + m * 11 + p.index) % 1000) / 1000;
          const status = roll < shop.failRate ? 'Failed' : roll < shop.failRate + shop.refundRate ? 'Refunded' : 'Delivered';
          orders.push({
            store_id: store.store_id, customer_id: buyer.customer_id, order_date: monthsAgo(m, 1 + (o % 27)), order_status: status,
            total_amount: money(shop.avgOrder * (0.6 + ((o * 13 + m) % 9) * 0.1)),
          });
        }
      }
      await insertAll(r.orders, orders);
    }
  }
}
