export type ProviderDomain =
  | 'commercial_bank'
  | 'credit_bureau'
  | 'digital_wallet'
  | 'utility'
  | 'tax_authority'
  | 'telco'
  | 'investment'
  | 'ecommerce';

export interface ProviderConfig {
  providerId: string;
  providerName: string;
  providerDomain: ProviderDomain;
  apiKey: string;
  dbHost: string;
  dbPort: number;
  dbUser: string;
  dbPassword: string;
  dbName: string;
  port: number;
  serviceType?: string;
}

export function loadConfig(): ProviderConfig {
  const required = [
    'PROVIDER_ID',
    'PROVIDER_NAME',
    'PROVIDER_DOMAIN',
    'API_KEY',
    'DB_HOST',
    'DB_NAME',
  ] as const;
  for (const key of required) {
    if (!process.env[key]?.trim()) {
      throw new Error(`Missing required env: ${key}`);
    }
  }
  return {
    providerId: process.env.PROVIDER_ID!,
    providerName: process.env.PROVIDER_NAME!,
    providerDomain: process.env.PROVIDER_DOMAIN! as ProviderDomain,
    apiKey: process.env.API_KEY!,
    dbHost: process.env.DB_HOST!,
    dbPort: Number(process.env.DB_PORT ?? 5432),
    dbUser: process.env.DB_USER ?? 'postgres',
    dbPassword: process.env.DB_PASSWORD ?? 'postgres',
    dbName: process.env.DB_NAME!,
    port: Number(process.env.PORT ?? 3000),
    serviceType: process.env.SERVICE_TYPE,
  };
}
