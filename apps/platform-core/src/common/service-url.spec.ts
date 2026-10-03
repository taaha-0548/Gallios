import { serviceUrl } from './service-url';

describe('serviceUrl', () => {
  it('prefers a full URL', () => {
    expect(serviceUrl({ A_URL: 'http://a:1', A_HOSTPORT: 'b:2' }, 'A_URL', 'A_HOSTPORT', 'http://fallback')).toBe('http://a:1');
  });
  it('builds a URL from a host:port', () => {
    expect(serviceUrl({ A_HOSTPORT: 'ai-core:10000' }, 'A_URL', 'A_HOSTPORT')).toBe('http://ai-core:10000');
  });
  it('uses the fallback, or nothing, when neither is set', () => {
    expect(serviceUrl({}, 'A_URL', 'A_HOSTPORT', 'http://localhost:8000')).toBe('http://localhost:8000');
    expect(serviceUrl({}, 'A_URL', 'A_HOSTPORT')).toBeUndefined();
  });
});
