/* Checks the production build as an installable app. Run with: npm run test:pwa
 * Builds into a temporary folder; no emulators and no live project needed.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { build, preview } from 'vite';

Object.assign(process.env, {
  VITE_USE_FIREBASE_EMULATORS: 'true', VITE_FIREBASE_API_KEY: 'demo-key',
  VITE_FIREBASE_PROJECT_ID: 'demo-worksemble', VITE_FIREBASE_APP_ID: 'demo-app'
});
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'worksemble-pwa-'));
await build({ logLevel: 'error', build: { outDir } });
const server = await preview({ logLevel: 'error', build: { outDir }, preview: { port: 0 } });
const url = `http://localhost:${server.httpServer.address().port}/`;

let browser;
for (const channel of ['msedge', 'chrome']) browser ||= await chromium.launch({ channel }).catch(() => null);
if (!browser) throw new Error('Install Microsoft Edge or Google Chrome to run this test.');

let failed = 0;
const check = async (name, fn) => {
  try { await fn(); console.log(`  ok    ${name}`); } catch (err) { failed += 1; console.log(`  FAIL  ${name}\n        ${err.message}`); }
};
const context = await browser.newContext();
const page = await context.newPage();
page.setDefaultTimeout(15000);
await page.goto(url);
await page.waitForSelector('#auth-signin-form');
await page.evaluate(() => navigator.serviceWorker.ready);

await check('no source maps are published', () => {
  const maps = fs.readdirSync(outDir, { recursive: true }).filter(file => String(file).endsWith('.map'));
  assert.deepEqual(maps, []);
});
await check('manifest icons exist with the declared sizes', async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.webmanifest'), 'utf8'));
  for (const icon of manifest.icons) {
    const png = fs.readFileSync(path.join(outDir, icon.src));
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes, icon.src);
  }
});
await check('the browser reports the app as installable', async () => {
  const cdp = await context.newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  // Test contexts are private windows, which can never install apps.
  assert.deepEqual(installabilityErrors.filter(e => e.errorId !== 'in-incognito'), []);
});
await check('only the app\'s own files are cached', async () => {
  const urls = await page.evaluate(async () => (await Promise.all((await caches.keys())
    .map(async key => (await (await caches.open(key)).keys()).map(request => request.url)))).flat());
  assert.ok(urls.length >= 4);
  assert.deepEqual(urls.filter(cached => !cached.startsWith(url)), []);
});
await check('the app opens offline', async () => {
  await page.reload();
  await context.setOffline(true);
  await page.reload();
  await page.waitForSelector('#auth-signin-form');
  await page.selectOption('#auth-language', 'el');
  await page.waitForFunction(() => document.documentElement.lang === 'el');
  await page.getByText('Σύνδεση στο Worksemble').waitFor();
  await page.selectOption('#auth-language', 'en');
  await page.getByText('Sign in to Worksemble').waitFor();
  await context.setOffline(false);
});
await check('a new version waits for the person, then updates', async () => {
  await page.fill('#signin-email', 'typing@example.test');
  fs.appendFileSync(path.join(outDir, 'sw.js'), '\n// next version\n');
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
  await page.waitForSelector('.update-notice');
  assert.equal(await page.inputValue('#signin-email'), 'typing@example.test');
  await Promise.all([page.waitForEvent('load'), page.click('[data-pwa=update]')]);
  await page.waitForSelector('#auth-signin-form');
  assert.equal(await page.locator('.update-notice').count(), 0);
});

await browser.close();
await server.close();
fs.rmSync(outDir, { recursive: true });
console.log(failed ? `${failed} app checks failed.` : 'All installable-app checks passed.');
process.exit(failed ? 1 : 0);
