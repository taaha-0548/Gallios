// apps/gallio-web/lib/mock/rng.ts
// Deterministic seeded RNG (mulberry32) so every mock case's "boring" bulk
// data (24-month payment history, daily balances) is stable across renders
// and reloads, without hand-typing hundreds of data points. Same approach as
// mock/generate_master_population.py's seeded generation, kept consistent.
export function mulberry32(seed: number) {
  let a = seed;
  return function rand(): number {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return h >>> 0;
}
