export interface InstitutionInfo {
  id: string;
  name: string;
  domain: string;
  description: string;
  icon: string;
  verified: boolean;
}

export interface DomainConfig {
  name: string;
  description: string;
  icon: string;
}

export const DOMAIN_CONFIGS: Record<string, DomainConfig> = {
  banking: {
    name: "Banking & Accounts",
    description: "Core cashflow, deposits, balances, and transaction history.",
    icon: "Building2",
  },
  wallet: {
    name: "Digital Wallets",
    description: "Mobile wallet inflows, P2P transactions, and merchant spend.",
    icon: "Wallet",
  },
  bureau: {
    name: "Credit Bureau",
    description: "Tradelines, historical defaults, and existing debt utilization.",
    icon: "ShieldAlert",
  },
  fbr: {
    name: "FBR Tax Data",
    description: "Verified tax returns, active taxpayer status, and declaration data.",
    icon: "FileText",
  },
  telco: {
    name: "Telco & Mobile",
    description: "SIM tenure, recharges, monthly utility bill behavior.",
    icon: "Smartphone",
  },
  utility: {
    name: "Electricity & Gas",
    description: "Utility bill payments, account standing, and payment regularity.",
    icon: "Zap",
  },
  investment: {
    name: "Investments & Mutual Funds",
    description: "Equities, mutual fund holdings, and portfolio volatility.",
    icon: "TrendingUp",
  },
  ecommerce: {
    name: "E-Commerce Merchants",
    description: "Store sales volume, order frequency, and merchant payouts.",
    icon: "ShoppingBag",
  },
};

export const USE_CASE_REQUIREMENTS: Record<string, { title: string; subtitle: string; domains: string[]; icon: string }> = {
  bnpl: {
    title: "BNPL / Instant Credit",
    subtitle: "Checkout point-of-sale micro-credit assessment (4 Domains)",
    domains: ["banking", "wallet", "bureau", "telco"],
    icon: "Zap",
  },
  car_loan: {
    title: "Auto Loan Financing",
    subtitle: "Vehicle asset loan underwriting (3 Domains)",
    domains: ["banking", "bureau", "fbr"],
    icon: "Car",
  },
  home_loan: {
    title: "Mortgage / Home Loan",
    subtitle: "Long-term home financing risk underwriting (5 Domains)",
    domains: ["banking", "bureau", "fbr", "utility", "investment"],
    icon: "Home",
  },
  sme_lending: {
    title: "SME Commercial Credit",
    subtitle: "Small business revenue & working capital assessment (5 Domains)",
    domains: ["banking", "bureau", "fbr", "ecommerce", "utility"],
    icon: "Briefcase",
  },
};

export const INSTITUTIONS_REGISTRY: InstitutionInfo[] = [
  // Banking
  { id: "hbl", name: "Habib Bank Limited (HBL)", domain: "banking", description: "Primary retail & commercial bank", icon: "Building2", verified: true },
  { id: "meezan", name: "Meezan Bank", domain: "banking", description: "Islamic commercial banking", icon: "Building2", verified: true },
  { id: "ubl", name: "United Bank Limited (UBL)", domain: "banking", description: "Corporate & retail banking", icon: "Building2", verified: true },
  { id: "mcb", name: "MCB Bank", domain: "banking", description: "Commercial banking network", icon: "Building2", verified: true },
  { id: "alfalah", name: "Bank Alfalah", domain: "banking", description: "Digital & retail banking", icon: "Building2", verified: true },

  // Credit Bureau
  { id: "datacheck", name: "DataCheck Bureau", domain: "bureau", description: "National credit history & tradelines", icon: "ShieldAlert", verified: true },

  // Wallets
  { id: "jazzcash", name: "JazzCash Wallet", domain: "wallet", description: "Mobile wallet & P2P payments", icon: "Wallet", verified: true },
  { id: "easypaisa", name: "Easypaisa", domain: "wallet", description: "Branchless digital wallet", icon: "Wallet", verified: true },
  { id: "sadapay", name: "SadaPay", domain: "wallet", description: "Fintech debit & wallet accounts", icon: "Wallet", verified: true },
  { id: "nayapay", name: "NayaPay", domain: "wallet", description: "Digital payments & chat wallet", icon: "Wallet", verified: true },

  // Utility
  { id: "lesco", name: "LESCO Electricity", domain: "utility", description: "Power distribution utility", icon: "Zap", verified: true },
  { id: "ssgc", name: "SSGC Sui Gas", domain: "utility", description: "Gas distribution utility", icon: "Zap", verified: true },
  { id: "ptcl", name: "PTCL Telecom", domain: "utility", description: "Broadband & landline utility", icon: "Zap", verified: true },
  { id: "stormfiber", name: "StormFiber", domain: "utility", description: "Fiber internet services", icon: "Zap", verified: true },
  { id: "kwsc", name: "KWSC Water", domain: "utility", description: "Water & sewerage utility", icon: "Zap", verified: true },

  // FBR
  { id: "fbr", name: "FBR Pakistan Tax", domain: "fbr", description: "Federal Board of Revenue tax portal", icon: "FileText", verified: true },

  // Telco
  { id: "jazz", name: "Jazz Mobile", domain: "telco", description: "Mobile network subscriber data", icon: "Smartphone", verified: true },
  { id: "zong", name: "Zong 4G", domain: "telco", description: "Data & cellular usage", icon: "Smartphone", verified: true },
  { id: "telenor", name: "Telenor Pakistan", domain: "telco", description: "Mobile network data", icon: "Smartphone", verified: true },
  { id: "ufone", name: "Ufone 4G", domain: "telco", description: "Cellular telecom subscriber", icon: "Smartphone", verified: true },

  // Investment
  { id: "akd", name: "AKD Securities", domain: "investment", description: "Equity brokerage & mutual funds", icon: "TrendingUp", verified: true },
  { id: "arif_habib", name: "Arif Habib Limited", domain: "investment", description: "Investment banking & equities", icon: "TrendingUp", verified: true },
  { id: "js_global", name: "JS Global Capital", domain: "investment", description: "Capital markets & wealth management", icon: "TrendingUp", verified: true },
  { id: "mcb_asset", name: "MCB Funds", domain: "investment", description: "Mutual fund asset management", icon: "TrendingUp", verified: true },
  { id: "al_meezan", name: "Al Meezan Investment", domain: "investment", description: "Shariah compliant mutual funds", icon: "TrendingUp", verified: true },

  // E-Commerce
  { id: "daraz_merchant", name: "Daraz Seller Center", domain: "ecommerce", description: "E-commerce marketplace store", icon: "ShoppingBag", verified: true },
  { id: "shopify", name: "Shopify Merchant", domain: "ecommerce", description: "Direct-to-consumer online store", icon: "ShoppingBag", verified: true },
  { id: "foodpanda", name: "Foodpanda Partner", domain: "ecommerce", description: "Restaurant merchant portal", icon: "ShoppingBag", verified: true },
];
