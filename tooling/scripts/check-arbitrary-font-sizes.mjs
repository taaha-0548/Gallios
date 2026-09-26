#!/usr/bin/env node
// Bans arbitrary `text-[Npx]` (and `text-[Nrem]`) Tailwind classes in
// apps/gallio-web, per the ABL redesign brief §1/§3.2/§13: "About 16 ad-hoc
// sizes exist despite a defined scale... ban arbitrary text-[Npx] classes."
// New code must use the named scale in tailwind.config.ts (text-caption,
// text-body, text-body-strong, text-title-sm, text-title, text-figure).
//
// Default mode reports every match and exits 0 — the redesign is being done
// screen-by-screen (see REDESIGN_NOTES.md "Phases"), so a large baseline of
// pre-existing violations in not-yet-rebuilt screens is expected right now
// and shouldn't fail anyone's build. Run with --strict to exit 1 on any
// match instead, once REDESIGN_NOTES.md's tracked baseline count reaches 0.
//
// Usage: node tooling/scripts/check-arbitrary-font-sizes.mjs [--strict]

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const targetDirs = ['apps/gallio-web/app', 'apps/gallio-web/components'].map((d) => path.join(root, d));
const strict = process.argv.includes('--strict');

const ARBITRARY_TEXT_SIZE = /\btext-\[[0-9.]+(px|rem)\]/g;

/** @type {{file: string, line: number, match: string}[]} */
const violations = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith('.test.tsx') && !entry.name.endsWith('.test.ts')) {
      const text = fs.readFileSync(full, 'utf8');
      text.split('\n').forEach((line, i) => {
        const matches = line.match(ARBITRARY_TEXT_SIZE);
        if (matches) {
          for (const m of matches) {
            violations.push({ file: path.relative(root, full), line: i + 1, match: m });
          }
        }
      });
    }
  }
}

for (const dir of targetDirs) {
  if (fs.existsSync(dir)) walk(dir);
}

if (violations.length === 0) {
  console.log('✅ No arbitrary text-[Npx] classes found in apps/gallio-web.');
  process.exit(0);
}

console.log(`Found ${violations.length} arbitrary font-size class(es):\n`);
for (const v of violations) {
  console.log(`  ${v.file}:${v.line}  ${v.match}`);
}
console.log(
  `\nUse the named scale instead (tailwind.config.ts: text-caption, text-body, text-body-strong, ` +
    `text-title-sm, text-title, text-figure). See REDESIGN_NOTES.md for the phase each remaining ` +
    `file is scheduled to be rebuilt in.`,
);

if (strict) {
  console.error(`\n❌ --strict: failing due to ${violations.length} violation(s).`);
  process.exit(1);
}

process.exit(0);
