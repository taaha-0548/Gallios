import { generatePersonas, personaCountFromEnv } from './personas';

describe('generatePersonas', () => {
  const people = generatePersonas(100);

  it('is deterministic, so every provider agrees on who exists', () => {
    expect(JSON.stringify(generatePersonas(100))).toBe(JSON.stringify(people));
  });

  it('yields 100 distinct people with well-formed identifiers', () => {
    expect(people).toHaveLength(100);
    expect(new Set(people.map((p) => p.cnic)).size).toBe(100);
    expect(new Set(people.map((p) => p.ntn)).size).toBe(100);
    expect(new Set(people.map((p) => p.mobile)).size).toBe(100);
    expect(people.every((p) => /^\d{5}-\d{7}-\d$/.test(p.cnic))).toBe(true);
  });

  it('includes the portal queue applicants with the CNICs the portal derives for them', () => {
    const cnics = new Set(people.map((p) => p.cnic));
    for (const cnic of ['99969-9939104-4', '99994-4901543-0', '99926-3128871-7', '99918-1422485-4']) expect(cnics.has(cnic)).toBe(true);
  });

  it('looks tax records up by the CNIC digits, as the connector does', () => {
    expect(people.every((p) => p.ntn === p.cnic.replace(/-/g, '').slice(0, 13))).toBe(true);
  });

  it('covers every archetype so scores differ', () => {
    expect(new Set(people.map((p) => p.archetype))).toEqual(new Set(['prime', 'steady', 'stretched', 'thin', 'delinquent', 'defaulter', 'hnw']));
  });

  it('gives defaulters an open default and clean archetypes none', () => {
    for (const p of people) {
      if (p.archetype === 'defaulter') expect(p.defaults.length).toBeGreaterThan(0);
      if (p.archetype === 'prime' || p.archetype === 'hnw') expect(p.defaults).toHaveLength(0);
    }
  });

  it('only business owners carry a business, with a distinct registration number', () => {
    const owners = people.filter((p) => p.business);
    expect(owners.length).toBeGreaterThan(0);
    expect(new Set(owners.map((p) => p.business!.brn)).size).toBe(owners.length);
    expect(owners.every((p) => p.business!.brn.startsWith('BRN-'))).toBe(true);
  });

  it('returns a prefix when fewer are asked for', () => {
    expect(generatePersonas(5).map((p) => p.cnic)).toEqual(people.slice(0, 5).map((p) => p.cnic));
  });
});

describe('personaCountFromEnv', () => {
  it('is zero unless set, and capped at 100', () => {
    expect(personaCountFromEnv({})).toBe(0);
    expect(personaCountFromEnv({ SEED_PERSONAS: '100' })).toBe(100);
    expect(personaCountFromEnv({ SEED_PERSONAS: '500' })).toBe(100);
    expect(personaCountFromEnv({ SEED_PERSONAS: 'abc' })).toBe(0);
  });
});
