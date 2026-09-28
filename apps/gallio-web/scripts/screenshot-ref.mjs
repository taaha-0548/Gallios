// One-off script: screenshot the static reference HTML mockup at 1440px so
// it can be diffed against the built React version later. Not part of the
// app's runtime or test suite.
import { chromium } from 'playwright';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const htmlPath = process.argv[2];
const outPath = process.argv[3];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.goto('file://' + path.resolve(htmlPath));
await page.screenshot({ path: path.resolve(outPath), fullPage: true });
await browser.close();
console.log('saved', outPath);
