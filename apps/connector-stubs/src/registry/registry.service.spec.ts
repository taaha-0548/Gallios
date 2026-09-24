import { RegistryService } from './registry.service';

describe('RegistryService', () => {
  let service: RegistryService;

  beforeEach(() => {
    service = new RegistryService();
    service.onModuleInit();
  });

  it('should resolve baseUrl and publicBaseUrl for banking:hbl', () => {
    const entry = service.resolve('banking', 'hbl');
    expect(entry).toBeDefined();
    expect(entry?.baseUrl).toBe('http://bank001-server:3000');
    expect(entry?.publicBaseUrl).toBe('http://localhost:3001');
    expect(entry?.exportPath).toBe('/api/export');
  });

  it('should resolve baseUrl for wallet:jazzcash', () => {
    const entry = service.resolve('wallet', 'jazzcash');
    expect(entry).toBeDefined();
    expect(entry?.baseUrl).toBe('http://wal001-server:3000');
  });

  it('should return undefined for unknown institution', () => {
    const entry = service.resolve('banking', 'unknown_bank');
    expect(entry).toBeUndefined();
  });

  it('should load all 28 providers from institution-registry.json', () => {
    const keys = [
      'banking:hbl',
      'banking:meezan',
      'banking:ubl',
      'banking:mcb',
      'banking:alfalah',
      'bureau:datacheck',
      'wallet:jazzcash',
      'wallet:easypaisa',
      'wallet:sadapay',
      'wallet:nayapay',
      'utility:lesco',
      'utility:ssgc',
      'utility:ptcl',
      'utility:stormfiber',
      'utility:kwsc',
      'fbr:fbr',
      'telco:jazz',
      'telco:zong',
      'telco:telenor',
      'telco:ufone',
      'investment:akd',
      'investment:arif_habib',
      'investment:js_global',
      'investment:mcb_asset',
      'investment:al_meezan',
      'ecommerce:daraz_merchant',
      'ecommerce:shopify',
      'ecommerce:foodpanda',
    ];
    expect(keys).toHaveLength(28);
    for (const key of keys) {
      const [domain, institutionId] = key.split(':');
      const entry = service.resolve(domain, institutionId);
      expect(entry?.baseUrl).toMatch(/-server:3000$/);
      expect(entry?.exportPath).toBe('/api/export');
    }
  });
});
