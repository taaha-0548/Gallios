/**
 * Synthetic applicants for the provider databases
 * ================================================
 * One generator, shared by all providers, so the same person exists consistently across banking, bureau, tax,
 * wallet, telco, utility, investment and (for business owners) e-commerce. It is a pure, deterministic function:
 * the same index always yields the same person, so a provider that restarts, or a second provider seeded
 * separately, agrees on who exists.
 *
 * The people are built to score differently, in different domains. An archetype fixes the shape of a financial life
 * (income, debt burden, card utilisation, repayment behaviour, tax compliance, how long they have been a customer),
 * and the numbers inside it are drawn from a seeded generator:
 *
 *   prime       high income, little debt, clean record, long history
 *   steady      mid income, moderate debt, clean record
 *   stretched   debt service over a third of income, cards near their limit, an occasional 30-day slip
 *   thin        no real credit history yet, short relationships
 *   delinquent  60 and 90 day lates, maxed cards
 *   defaulter   an open default (a hard stop for every product)
 *   hnw         very high income, large investment portfolio and fixed deposits
 *
 * CNICs use region codes 998xx, which NADRA never issues (it issues 1xxxx-8xxxx), so no record can be mistaken for a
 * real person's. The twelve applicants in the portal's queue are included with the CNICs the portal derives for them,
 * so each queue application can score as itself.
 */

export type Archetype = 'prime' | 'steady' | 'stretched' | 'thin' | 'delinquent' | 'defaulter' | 'hnw';

export interface LoanSpec {
  type: 'personal' | 'auto' | 'home' | 'credit_card';
  approved: number;
  outstanding: number;
  limit?: number;                 // cards only
  installment: number;
  rate: number;
  startMonthsAgo: number;
  termMonths: number;
  status: 'Active' | 'Overdue' | 'Default';
  atThisBank: boolean;            // visible to the bank provider; every one is visible to the bureau
  lender: string;
  /** Days past due for the last 12 monthly instalments, oldest first. */
  dpd: number[];
}

export interface BusinessSpec {
  brn: string;
  ntn: string;
  name: string;
  industry: string;
  legalStructure: string;
  incorporatedMonthsAgo: number;
  annualTurnover: number;
  loan: { approved: number; outstanding: number; installment: number; dpd: number[] } | null;
  taxPaidRate: number;
  ecommerce: { stores: number; monthlyOrders: number; avgOrder: number; refundRate: number; failRate: number } | null;
}

export interface Persona {
  index: number;
  archetype: Archetype;
  cnic: string;
  ntn: string;                    // the CNIC's digits: the connector looks tax records up by them
  mobile: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: 'male' | 'female';
  maritalStatus: 'single' | 'married';
  city: string;
  email: string;
  employmentType: 'salaried' | 'self_employed' | 'business_owner';
  employer: string;
  occupation: string;
  employmentMonths: number;
  monthlyIncome: number;
  bank: {
    historyMonths: number;
    outflowRatio: number;         // share of income spent each month
    openingBalance: number;
    fixedDeposit: number;
    hasCard: boolean;
  };
  loans: LoanSpec[];
  bureau: { inquiries: number; firstReportedMonthsAgo: number };
  defaults: { amount: number; monthsAgo: number }[];
  tax: { filer: boolean; declaredShare: number; years: number };
  wallet: null | { kyc: 'Level 1' | 'Level 2'; monthlyInflow: number; monthlyOutflow: number; activeMonths: number };
  telco: null | { postpaid: boolean; tenureMonths: number; onTimeRate: number; monthlyBill: number };
  utility: null | { onTimeRate: number; monthlyBill: number; tenureMonths: number; accounts: number };
  investment: null | { portfolio: number; liquidShare: number };
  business: BusinessSpec | null;
}

// ── seeded random numbers ───────────────────────────────────────────────────────────────────────────────────────
function mulberry32(seed: number) {
  let a = seed;
  return (): number => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Rng {
  private next: () => number;
  constructor(seed: number) { this.next = mulberry32(seed); }
  float(lo: number, hi: number) { return lo + this.next() * (hi - lo); }
  int(lo: number, hi: number) { return Math.floor(this.float(lo, hi + 1)); }
  chance(p: number) { return this.next() < p; }
  pick<T>(items: readonly T[]): T { return items[Math.floor(this.next() * items.length)]; }
  round(value: number, step: number) { return Math.round(value / step) * step; }
}

// ── names and places ────────────────────────────────────────────────────────────────────────────────────────────
const MALE = ['Ali', 'Usman', 'Hamza', 'Faisal', 'Waqas', 'Adeel', 'Rashid', 'Naveed', 'Junaid', 'Shahzad', 'Kamran', 'Danish', 'Zubair', 'Arslan', 'Talha', 'Fahad', 'Salman', 'Haris', 'Nadeem', 'Irfan', 'Yasir', 'Asad', 'Moiz', 'Rehan', 'Taimoor'];
const FEMALE = ['Ayesha', 'Noor', 'Maryam', 'Sadia', 'Rabia', 'Hira', 'Amna', 'Iqra', 'Mahnoor', 'Zainab', 'Sidra', 'Kiran', 'Laiba', 'Anum', 'Bushra', 'Farah', 'Nimra', 'Sehrish', 'Uzma', 'Saima', 'Areeba', 'Mehwish', 'Tooba', 'Hania', 'Samina'];
const SURNAMES = ['Ahmed', 'Siddiqui', 'Butt', 'Chaudhry', 'Mirza', 'Ansari', 'Rizvi', 'Gill', 'Javed', 'Memon', 'Qazi', 'Abbasi', 'Lodhi', 'Bhatti', 'Cheema', 'Dar', 'Hashmi', 'Khawaja', 'Naqvi', 'Soomro', 'Wani', 'Yousuf', 'Zaidi', 'Rana', 'Tariq'];
const CITIES = ['Karachi', 'Lahore', 'Islamabad', 'Rawalpindi', 'Faisalabad', 'Multan', 'Peshawar', 'Hyderabad', 'Sialkot', 'Quetta'];
const EMPLOYERS = ['Systems Ltd', 'Engro Corp', 'Habib Metro Retail', 'Lucky Cement', 'Nestle Pakistan', 'PTCL', 'K-Electric', 'Packages Ltd', 'Service Industries', 'Descon Engineering', 'Indus Motor', 'Gul Ahmed', 'Askari Bank', 'Ufone', 'Getz Pharma', 'NetSol Technologies', 'Interloop', 'Fauji Foods'];
const OCCUPATIONS = ['Software engineer', 'Accountant', 'Sales manager', 'Operations lead', 'Teacher', 'Pharmacist', 'Civil engineer', 'Marketing executive', 'Branch officer', 'Logistics coordinator', 'Data analyst', 'Supervisor'];
const INDUSTRIES = ['textiles', 'retail', 'food_processing', 'logistics', 'it_services', 'light_engineering', 'pharma_distribution', 'printing'];
const LENDERS = ['Bank Alfalah', 'Standard Chartered', 'Meezan Bank', 'UBL', 'MCB Bank', 'Faysal Bank', 'Allied Bank'];
export const INVESTMENT_PRODUCTS = ['Meezan Islamic Fund', 'HBL Stock Fund', 'ABL Income Fund', 'National Savings Certificate', 'Engro Corp shares', 'Lucky Cement shares', 'UBL Cash Fund', 'PSX 100 ETF'];

// ── archetypes ──────────────────────────────────────────────────────────────────────────────────────────────────
interface Shape {
  income: [number, number];
  installmentRatio: [number, number];   // monthly instalments the bank sees / monthly income
  cardUtilisation: [number, number];
  cardChance: number;
  history: [number, number];            // months of banking history
  filerChance: number;
  onTime: [number, number];             // telco and utility bill punctuality
  walletChance: number;
  telcoChance: number;
  utilityChance: number;
  investmentChance: number;
  outflow: [number, number];
}

const SHAPES: Record<Archetype, Shape> = {
  prime:      { income: [200_000, 450_000], installmentRatio: [0, 0.12],     cardUtilisation: [0.05, 0.25], cardChance: 0.9, history: [72, 180], filerChance: 1,    onTime: [0.97, 1],    walletChance: 0.6, telcoChance: 0.95, utilityChance: 0.95, investmentChance: 0.65, outflow: [0.45, 0.7] },
  steady:     { income: [110_000, 240_000], installmentRatio: [0.1, 0.28],   cardUtilisation: [0.2, 0.45],  cardChance: 0.8, history: [36, 120], filerChance: 0.85, onTime: [0.9, 0.99],   walletChance: 0.6, telcoChance: 0.92, utilityChance: 0.9,  investmentChance: 0.25, outflow: [0.7, 0.9] },
  stretched:  { income: [90_000, 210_000],  installmentRatio: [0.32, 0.55],  cardUtilisation: [0.55, 0.85], cardChance: 0.9, history: [24, 90],  filerChance: 0.6,  onTime: [0.75, 0.92],  walletChance: 0.55, telcoChance: 0.9, utilityChance: 0.85, investmentChance: 0.08, outflow: [0.9, 1.02] },
  thin:       { income: [60_000, 150_000],  installmentRatio: [0, 0],        cardUtilisation: [0, 0],       cardChance: 0,   history: [6, 18],   filerChance: 0.4,  onTime: [0.85, 1],    walletChance: 0.8, telcoChance: 0.85, utilityChance: 0.6,  investmentChance: 0,    outflow: [0.6, 0.85] },
  delinquent: { income: [80_000, 180_000],  installmentRatio: [0.3, 0.5],   cardUtilisation: [0.7, 0.95], cardChance: 1,   history: [24, 84],  filerChance: 0.5,  onTime: [0.55, 0.8],  walletChance: 0.5, telcoChance: 0.9, utilityChance: 0.8, investmentChance: 0,    outflow: [0.95, 1.05] },
  defaulter:  { income: [70_000, 170_000],  installmentRatio: [0.35, 0.55], cardUtilisation: [0.85, 1],   cardChance: 1,   history: [30, 84],  filerChance: 0.35, onTime: [0.4, 0.7],   walletChance: 0.4, telcoChance: 0.85, utilityChance: 0.75, investmentChance: 0, outflow: [0.95, 1.08] },
  hnw:        { income: [700_000, 1_500_000], installmentRatio: [0.05, 0.15], cardUtilisation: [0.05, 0.2], cardChance: 1, history: [96, 240], filerChance: 1,    onTime: [0.98, 1],    walletChance: 0.4, telcoChance: 0.95, utilityChance: 0.95, investmentChance: 1,    outflow: [0.3, 0.55] },
};

/** The generated people, by archetype (88 of the 100; the other 12 are the portal's queue applicants). */
const GENERATED_MIX: [Archetype, number][] = [
  ['prime', 18], ['steady', 24], ['stretched', 16], ['thin', 12], ['delinquent', 9], ['defaulter', 4], ['hnw', 5],
];

interface Named {
  cnic: string;
  firstName: string;
  lastName: string;
  gender: 'male' | 'female';
  archetype: Archetype;
  income: number;
  employer: string;
  employmentType?: Persona['employmentType'];
  historyMonths?: number;
  cardLimit?: number;
  cardUtilisation?: number;
  extraPersonalLoan?: { outstanding: number; installment: number; atThisBank: boolean; lender: string };
}

/** The portal's twelve queue applicants (apps/gallio-web/lib/mock/cases.ts); CNICs as the portal derives them. */
const QUEUE: Named[] = [
  { cnic: '99918-1422485-4', firstName: 'Ahmed', lastName: 'Raza', gender: 'male', archetype: 'stretched', income: 185_000, employer: 'Indus Logistics', cardLimit: 200_000, cardUtilisation: 0.6 },
  { cnic: '99969-9939104-4', firstName: 'Kashif', lastName: 'Iqbal', gender: 'male', archetype: 'prime', income: 180_000, employer: 'Systems Limited', historyMonths: 72 },
  { cnic: '99994-4901543-0', firstName: 'Tariq', lastName: 'Mahmood', gender: 'male', archetype: 'defaulter', income: 150_000, employer: 'Retail Solutions Pvt Ltd' },
  { cnic: '99926-3128871-7', firstName: 'Mariam', lastName: 'Chaudhry', gender: 'female', archetype: 'steady', income: 210_000, employer: 'Coastal Textiles Ltd', cardLimit: 200_000, cardUtilisation: 0.725 },
  { cnic: '99990-6475217-2', firstName: 'Omar', lastName: 'Farooq', gender: 'male', archetype: 'steady', income: 165_000, employer: 'Metro Logistics' },
  { cnic: '99933-9461487-9', firstName: 'Sana', lastName: 'Baig', gender: 'female', archetype: 'steady', income: 175_000, employer: 'Bright Star Traders' },
  { cnic: '99930-5645420-8', firstName: 'Hina', lastName: 'Malik', gender: 'female', archetype: 'prime', income: 260_000, employer: 'Malik Design Studio', employmentType: 'self_employed', historyMonths: 84 },
  { cnic: '99922-9864734-8', firstName: 'Bilal', lastName: 'Hussain', gender: 'male', archetype: 'steady', income: 200_000, employer: 'Gul Ahmed' },
  { cnic: '99977-9170906-9', firstName: 'Zara', lastName: 'Khan', gender: 'female', archetype: 'steady', income: 230_000, employer: 'Horizon Pharma', extraPersonalLoan: { outstanding: 360_000, installment: 18_000, atThisBank: false, lender: 'MCB Bank' } },
  { cnic: '99922-3921529-8', firstName: 'Saad', lastName: 'Aziz', gender: 'male', archetype: 'thin', income: 140_000, employer: 'Nimbus Software', historyMonths: 14 },
  { cnic: '99944-2213325-0', firstName: 'Imran', lastName: 'Qureshi', gender: 'male', archetype: 'hnw', income: 850_000, employer: 'Qureshi Holdings', employmentType: 'business_owner' },
  { cnic: '99929-7853147-4', firstName: 'Fatima', lastName: 'Sheikh', gender: 'female', archetype: 'steady', income: 225_000, employer: 'Skyline Retail' },
];

// ── building one person ─────────────────────────────────────────────────────────────────────────────────────────
const digits = (cnic: string) => cnic.replace(/-/g, '');
const pad = (n: number, width: number) => String(n).padStart(width, '0');

function dpdPattern(rng: Rng, kind: 'clean' | 'slip' | 'late' | 'bad'): number[] {
  const months = Array<number>(12).fill(0);
  if (kind === 'slip') months[rng.int(6, 11)] = 30;
  if (kind === 'late') { months[rng.int(2, 6)] = 30; months[rng.int(7, 9)] = 60; months[rng.int(10, 11)] = rng.chance(0.5) ? 90 : 60; }
  if (kind === 'bad') { for (let m = 6; m < 12; m++) months[m] = 30 * (m - 4); }       // 60, 90, 120 ... still climbing
  return months;
}

function build(index: number, archetype: Archetype, named?: Named): Persona {
  const rng = new Rng(0x9a11_0000 + index * 7919);
  const shape = SHAPES[archetype];

  const gender = named?.gender ?? (rng.chance(0.5) ? 'male' : 'female');
  const firstName = named?.firstName ?? rng.pick(gender === 'male' ? MALE : FEMALE);
  const lastName = named?.lastName ?? rng.pick(SURNAMES);
  const cnic = named?.cnic ?? `998${pad(index % 100, 2)}-${pad(1_000_000 + index * 37_171 % 9_000_000, 7)}-${index % 10}`;
  const income = rng.round(named?.income ?? rng.float(...shape.income), 1000);
  const historyMonths = named?.historyMonths ?? rng.int(...shape.history);
  const employmentType = named?.employmentType ?? (rng.chance(archetype === 'hnw' ? 0.5 : 0.12) ? 'self_employed' : 'salaried');
  const age = archetype === 'thin' ? rng.int(22, 28) : rng.int(27, 58);
  const dateOfBirth = `${2026 - age}-${pad(rng.int(1, 12), 2)}-${pad(rng.int(1, 28), 2)}`;

  // Debt: instalments the bank sees, plus a share only the bureau sees (loans at other lenders).
  const loans: LoanSpec[] = [];
  const ratio = rng.float(...shape.installmentRatio);
  const seenInstallment = rng.round(income * ratio, 500);
  const behaviour = archetype === 'defaulter' ? 'bad' : archetype === 'delinquent' ? 'late' : archetype === 'stretched' ? (rng.chance(0.4) ? 'slip' : 'clean') : archetype === 'steady' && rng.chance(0.1) ? 'slip' : 'clean';
  if (seenInstallment > 0) {
    const type = archetype === 'hnw' || (archetype === 'prime' && rng.chance(0.4)) ? 'auto' : 'personal';
    const termMonths = type === 'auto' ? 60 : 36;
    const startMonthsAgo = rng.int(6, Math.min(36, termMonths - 6));
    const approved = rng.round(seenInstallment * termMonths * 0.78, 5000);
    const outstanding = rng.round(approved * (1 - startMonthsAgo / termMonths) * 1.05, 1000);
    loans.push({
      type, approved, outstanding, installment: seenInstallment, rate: rng.float(14, 22), startMonthsAgo, termMonths,
      status: archetype === 'defaulter' ? 'Default' : behaviour === 'late' || behaviour === 'bad' ? 'Overdue' : 'Active',
      atThisBank: true, lender: 'HBL', dpd: dpdPattern(rng, behaviour),
    });
  }
  const extra = named?.extraPersonalLoan;
  const otherSeen = extra ? [extra] : seenInstallment > 0 && rng.chance(0.5) ? [{ outstanding: rng.round(seenInstallment * 14, 1000), installment: rng.round(seenInstallment * 0.4, 500), atThisBank: false, lender: rng.pick(LENDERS) }] : [];
  for (const o of otherSeen) {
    loans.push({
      type: 'personal', approved: o.outstanding * 1.4, outstanding: o.outstanding, installment: o.installment, rate: rng.float(15, 23),
      startMonthsAgo: rng.int(4, 24), termMonths: 36, status: 'Active', atThisBank: o.atThisBank, lender: o.lender, dpd: dpdPattern(rng, 'clean'),
    });
  }
  const hasCard = named?.cardLimit != null || rng.chance(shape.cardChance);
  if (hasCard) {
    const limit = named?.cardLimit ?? rng.round(Math.max(50_000, income * rng.float(1, 2.5)), 10_000);
    const utilisation = named?.cardUtilisation ?? rng.float(...shape.cardUtilisation);
    loans.push({
      type: 'credit_card', approved: limit, limit, outstanding: Math.round(limit * utilisation), installment: Math.round(limit * utilisation * 0.05),
      rate: 36, startMonthsAgo: rng.int(12, Math.max(13, historyMonths)), termMonths: 0,
      status: archetype === 'defaulter' ? 'Default' : archetype === 'delinquent' ? 'Overdue' : 'Active',
      atThisBank: archetype !== 'thin' && rng.chance(0.6), lender: 'HBL', dpd: dpdPattern(rng, archetype === 'delinquent' ? 'late' : archetype === 'stretched' ? 'slip' : 'clean'),
    });
  }
  if (archetype === 'thin' && rng.chance(0.5)) {                                     // one small, recent facility
    loans.push({ type: 'personal', approved: 50_000, outstanding: 40_000, installment: 4_500, rate: 24, startMonthsAgo: 4, termMonths: 12, status: 'Active', atThisBank: false, lender: 'Meezan Bank', dpd: Array<number>(12).fill(0) });
  }

  const defaults = archetype === 'defaulter' ? [{ amount: rng.round(rng.float(150_000, 450_000), 5000), monthsAgo: rng.int(3, 14) }] : [];
  const business = ['prime', 'steady', 'hnw'].includes(archetype) && (employmentType !== 'salaried' || rng.chance(0.12)) ? buildBusiness(index, rng, income, archetype) : null;
  const onTime = rng.float(...shape.onTime);

  return {
    index, archetype, cnic, ntn: digits(cnic).slice(0, 13), mobile: `0390-${pad(1_000_000 + index * 8_191 % 9_000_000, 7)}`,
    firstName, lastName, dateOfBirth, gender, maritalStatus: age > 30 && rng.chance(0.7) ? 'married' : 'single', city: rng.pick(CITIES),
    email: `${firstName}.${lastName}.${index}@example.com`.toLowerCase(),
    employmentType, employer: named?.employer ?? (employmentType === 'salaried' ? rng.pick(EMPLOYERS) : `${lastName} ${rng.pick(['Traders', 'Enterprises', 'Associates', 'Studio'])}`),
    occupation: rng.pick(OCCUPATIONS), employmentMonths: Math.min(historyMonths, rng.int(8, 120)), monthlyIncome: income,
    bank: {
      historyMonths, outflowRatio: rng.float(...shape.outflow), openingBalance: rng.round(income * rng.float(0.2, archetype === 'hnw' ? 6 : 2), 1000),
      fixedDeposit: archetype === 'hnw' ? rng.round(income * rng.float(6, 14), 100_000) : archetype === 'prime' && rng.chance(0.3) ? rng.round(income * 2, 50_000) : 0,
      hasCard,
    },
    loans,
    bureau: { inquiries: archetype === 'thin' ? rng.int(1, 3) : archetype === 'stretched' || archetype === 'delinquent' || archetype === 'defaulter' ? rng.int(3, 8) : rng.int(0, 2), firstReportedMonthsAgo: Math.max(3, historyMonths - rng.int(0, 12)) },
    defaults,
    tax: {
      filer: rng.chance(shape.filerChance), years: 2,
      declaredShare: archetype === 'stretched' || archetype === 'delinquent' ? rng.float(0.55, 0.8) : rng.float(0.88, 1.05),
    },
    wallet: rng.chance(shape.walletChance) ? { kyc: rng.chance(0.7) ? 'Level 2' : 'Level 1', monthlyInflow: rng.round(income * rng.float(0.1, 0.45), 500), monthlyOutflow: rng.round(income * rng.float(0.08, 0.42), 500), activeMonths: Math.min(historyMonths, rng.int(6, 36)) } : null,
    telco: rng.chance(shape.telcoChance) ? { postpaid: rng.chance(archetype === 'thin' ? 0.2 : 0.6), tenureMonths: Math.min(historyMonths + rng.int(0, 36), rng.int(10, 180)), onTimeRate: onTime, monthlyBill: rng.round(rng.float(1500, 6500), 100) } : null,
    utility: rng.chance(shape.utilityChance) ? { onTimeRate: Math.min(1, onTime + rng.float(-0.05, 0.05)), monthlyBill: rng.round(income * rng.float(0.04, 0.09), 100), tenureMonths: Math.min(historyMonths + 12, rng.int(8, 120)), accounts: rng.chance(0.5) ? 2 : 1 } : null,
    investment: rng.chance(shape.investmentChance) ? { portfolio: rng.round(income * (archetype === 'hnw' ? rng.float(25, 60) : rng.float(3, 12)), 50_000), liquidShare: rng.float(0.4, 0.9) } : null,
    business,
  };
}

function buildBusiness(index: number, rng: Rng, income: number, archetype: Archetype): BusinessSpec {
  const turnover = rng.round(income * 12 * rng.float(2.5, 7), 100_000);
  const online = rng.chance(0.6);
  const hasLoan = rng.chance(0.7);
  return {
    brn: `BRN-998${pad(index, 3)}${pad(rng.int(0, 999_999), 6)}`.slice(0, 16),
    ntn: `9${pad(index, 3)}${pad(rng.int(0, 999_999_999), 9)}`.slice(0, 13),
    name: `${rng.pick(SURNAMES)} ${rng.pick(['Textiles', 'Traders', 'Logistics', 'Foods', 'Engineering', 'Trading Co'])} (Pvt) Ltd`,
    industry: rng.pick(INDUSTRIES), legalStructure: rng.chance(0.7) ? 'private_limited' : 'sole_proprietor', incorporatedMonthsAgo: rng.int(24, 180),
    annualTurnover: turnover,
    loan: hasLoan ? { approved: rng.round(turnover * 0.2, 100_000), outstanding: rng.round(turnover * 0.1, 100_000), installment: rng.round(turnover * 0.012, 5000), dpd: dpdPattern(rng, archetype === 'steady' && rng.chance(0.2) ? 'slip' : 'clean') } : null,
    taxPaidRate: rng.float(0.8, 1),
    ecommerce: online ? { stores: rng.int(1, 2), monthlyOrders: rng.int(30, 220), avgOrder: rng.round(rng.float(2500, 18000), 100), refundRate: rng.float(0.01, archetype === 'steady' ? 0.14 : 0.06), failRate: rng.float(0.005, 0.08) } : null,
  };
}

/** Deterministic: the first `count` people (the portal's twelve applicants, then generated ones), at most 100. */
export function generatePersonas(count = 100): Persona[] {
  const people: Persona[] = QUEUE.map((named, i) => build(i, named.archetype, named));
  let index = QUEUE.length;
  for (const [archetype, n] of GENERATED_MIX) for (let k = 0; k < n; k++) people.push(build(index++, archetype));
  return people.slice(0, Math.max(0, count));
}

/** How many to seed: SEED_PERSONAS=100 (or any number up to 100); unset or 0 seeds only the original single identity. */
export function personaCountFromEnv(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.SEED_PERSONAS ?? 0);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.floor(n))) : 0;
}

// ── dates ───────────────────────────────────────────────────────────────────────────────────────────────────────
export const isoDate = (d: Date) => d.toISOString().slice(0, 10);
export function monthsAgo(n: number, day = 1, now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - n, day, 9, 0, 0));
}
