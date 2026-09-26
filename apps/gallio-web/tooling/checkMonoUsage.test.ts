import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

// Regression test for a real bug found in Phase 8's final sweep: font-mono
// had been applied to amounts/CNICs/IDs throughout the redesign, directly
// contradicting brief §3.2 ("Never for amounts, dates, CNICs or IDs in
// tables — those are the sans body font with tabular-nums"). The tell that
// separates a violation from a legitimate data-reference use turned out to
// be reliable: every real violation paired font-mono with tabular-nums (a
// numeric-figure signal); every legitimate use (item.mono/f.mono for field
// paths, audit input hashes, the dev gallery's token names) never did. This
// test locks that in so it can't silently regress.
describe('font-mono usage', () => {
  it('is never paired with tabular-nums (that combination is exactly the amounts/IDs bug this test guards against)', () => {
    const root = path.join(__dirname, '..');
    const dirs = ['app', 'components'];
    const offenders: string[] = [];

    function walk(dir: string) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (/\.tsx?$/.test(entry.name) && !entry.name.includes('.test.')) {
          const text = fs.readFileSync(full, 'utf8');
          if (/font-mono[^"'`]*tabular-nums|tabular-nums[^"'`]*font-mono/.test(text)) {
            offenders.push(path.relative(root, full));
          }
        }
      }
    }

    for (const d of dirs) {
      const full = path.join(root, d);
      if (fs.existsSync(full)) walk(full);
    }

    expect(offenders, `font-mono + tabular-nums found together in: ${offenders.join(', ')}`).toHaveLength(0);
  });
});
