import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { InstitutionRegistryReader } from './institution-registry.reader';

describe('InstitutionRegistryReader address overrides', () => {
  const saved = { ...process.env };
  let file: string;

  beforeEach(() => {
    file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'registry-')), 'registry.json');
    fs.writeFileSync(
      file,
      JSON.stringify({
        'banking:hbl': { baseUrl: 'http://bank001-server:3000', publicBaseUrl: 'http://localhost:3001', providerId: 'BANK001' },
        'bureau:datacheck': { baseUrl: 'http://cb001-server:3000', publicBaseUrl: 'http://localhost:3006', providerId: 'CB001' },
      }),
    );
    process.env.INSTITUTION_REGISTRY_PATH = file;
  });
  afterEach(() => {
    process.env = { ...saved };
  });

  it('keeps the file addresses when nothing is overridden', () => {
    const reader = new InstitutionRegistryReader();
    reader.load();
    expect(reader.resolve('banking', 'hbl')?.baseUrl).toBe('http://bank001-server:3000');
    expect(reader.resolve('banking', 'hbl')?.publicBaseUrl).toBe('http://localhost:3001');
  });

  it('takes a provider\'s internal and public addresses from the environment, per provider id', () => {
    process.env.PROVIDER_HOSTPORT_BANK001 = 'gallios-bank001:10000';
    process.env.PROVIDER_PUBLIC_URL_BANK001 = 'https://gallios-bank001.onrender.com';
    const reader = new InstitutionRegistryReader();
    reader.load();
    const hbl = reader.resolve('banking', 'hbl');
    expect(hbl?.baseUrl).toBe('http://gallios-bank001:10000');
    expect(hbl?.publicBaseUrl).toBe('https://gallios-bank001.onrender.com');
    expect(reader.resolve('bureau', 'datacheck')?.baseUrl).toBe('http://cb001-server:3000');   // untouched
  });
});
