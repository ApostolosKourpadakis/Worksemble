/* Draws the app icons from the sidebar logo (css/layout.css .brand-logo).
 * Run after changing the logo: node scripts/generate-icons.mjs   (uses installed Edge or Chrome)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');

// The logo is an 18-unit mark centred in a 38-unit tile. Phones crop maskable icons, so those fill the square.
const svg = rounded => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 38 38">
  <rect width="38" height="38" rx="${rounded ? 9 : 0}" fill="#213250"/>
  <rect x="10" y="10" width="18" height="7.5" rx="3.75" fill="#2857C5"/>
  <rect x="10" y="20.5" width="7.5" height="7.5" rx="3" fill="#F2C94C"/>
  <rect x="20.5" y="20.5" width="7.5" height="7.5" rx="3" fill="#E45B55"/>
</svg>
`;
const icons = [
  ['icon-192.png', 192, true], ['icon-512.png', 512, true],
  ['maskable-512.png', 512, false], ['apple-touch-icon.png', 180, false]
];

let browser;
for (const channel of ['msedge', 'chrome']) browser ||= await chromium.launch({ channel }).catch(() => null);
if (!browser) throw new Error('Install Microsoft Edge or Google Chrome to generate the icons.');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'icon.svg'), svg(true));
for (const [name, size, rounded] of icons) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg(rounded)}`);
  await page.screenshot({ path: path.join(out, name), omitBackground: true });
  await page.close();
}
await browser.close();
