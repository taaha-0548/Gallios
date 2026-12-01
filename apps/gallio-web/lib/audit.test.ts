// apps/gallio-web/lib/audit.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fetchApplicationTrail, runTamperScan, shortHash, verifyAuditEvent, verifyTone } from './audit';

describe('audit client', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loads an application trail with the partner JWT', async () => {
    (fetch as any).mockResolvedValue({ ok: true, json: async () => ({ events: [{ event_id: 'e1' }] }) });
    const events = await fetchApplicationTrail('tok', 'app-1');
    expect(events).toEqual([{ event_id: 'e1' }]);
    const [url, init] = (fetch as any).mock.calls[0];
    expect(url).toMatch(/\/v1\/audit\/applications\/app-1\/trail$/);
    expect(init.headers.Authorization).toBe('Bearer tok');
  });

  it('returns an empty trail when the backend has none', async () => {
    (fetch as any).mockResolvedValue({ ok: true, json: async () => null });
    expect(await fetchApplicationTrail('tok', 'app-1')).toEqual([]);
  });

  it('verifies one event', async () => {
    (fetch as any).mockResolvedValue({ ok: true, json: async () => ({ status: 'verified' }) });
    const r = await verifyAuditEvent('tok', 'evt-9');
    expect(r.status).toBe('verified');
    expect((fetch as any).mock.calls[0][0]).toMatch(/\/v1\/audit\/verify\/evt-9$/);
  });

  it('runs the tamper scan with POST', async () => {
    (fetch as any).mockResolvedValue({ ok: true, json: async () => ({ valid: true, batches_checked: 3, tampered: [] }) });
    await runTamperScan('tok');
    expect((fetch as any).mock.calls[0][1].method).toBe('POST');
  });

  it('surfaces backend error messages', async () => {
    (fetch as any).mockResolvedValue({ ok: false, status: 503, json: async () => ({ error: { message: 'Scoring pipeline unavailable' } }) });
    await expect(verifyAuditEvent('tok', 'x')).rejects.toThrow('Scoring pipeline unavailable');
  });
});

describe('audit helpers', () => {
  it('maps verification status to green / amber / red', () => {
    expect(verifyTone('verified')).toBe('granted');
    expect(verifyTone('pending_anchor')).toBe('pending');
    expect(verifyTone('mismatch')).toBe('denied');
    expect(verifyTone('chain_unavailable')).toBe('neutral');
  });

  it('shortens hashes and keeps the 0x prefix', () => {
    expect(shortHash('0xabcdef0123456789', 4)).toBe('0xabcd…');
    expect(shortHash('abcdef0123456789', 4)).toBe('abcd…');
    expect(shortHash(null)).toBe('—');
  });
});
