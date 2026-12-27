/* Browser tests for sign-up, login, logout, password recovery, setup recovery and profile completion.
 *
 * Run with: npm run test:e2e   (starts the Auth + Firestore emulators; never touches the live project)
 * Uses the installed Microsoft Edge or Google Chrome. Scenarios are independent and run in parallel.
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { createHandler } from '../supabase/functions/media/core.ts';

const PROJECT = 'demo-worksemble';
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
const shotsDir = process.env.E2E_SCREENSHOTS || '';
const PASSWORD = 'Passw0rd1';
const run = Math.random().toString(36).slice(2, 7);

const adminApp = initializeApp({ projectId: PROJECT });
const db = getFirestore(adminApp);
const adminAuth = getAuth(adminApp);
const read = async docPath => (await db.doc(docPath).get()).data();

/* The real media function, reading the Firestore emulator. Emulator logins are unsigned, so they are only decoded here;
 * scripts/test-media.mjs covers login verification. */
const media = createHandler({
  projectId: PROJECT, cloudName: 'demo', apiKey: 'key', apiSecret: 'secret',
  verifyToken: async token => JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).sub,
  fetch: (url, init) => fetch(url.replace('https://firestore.googleapis.com', `http://${process.env.FIRESTORE_EMULATOR_HOST}`), init)
});
const mediaServer = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const answer = await media(new Request(`http://media${req.url}`, { method: req.method, headers: { authorization: req.headers.authorization || '' }, body: chunks.length ? Buffer.concat(chunks) : undefined }));
  res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(await answer.text());
});
await new Promise(done => mediaServer.listen(0, '127.0.0.1', done));

/* One server with emulator settings, one with no Firebase settings at all (a fresh clone). */
const emptyEnvDir = fs.mkdtempSync(path.join(os.tmpdir(), 'worksemble-e2e-'));
const serve = async cache => {
  const server = await createServer({ envDir: emptyEnvDir, cacheDir: `node_modules/.vite-${cache}`, logLevel: 'error', server: { port: 0, hmr: false, watch: null } });
  await server.listen();
  return { server, url: `http://localhost:${server.httpServer.address().port}/` };
};
for (const key of Object.keys(process.env)) if (key.startsWith('VITE_')) delete process.env[key];
const bare = await serve('e2e-bare');
Object.assign(process.env, {
  VITE_USE_FIREBASE_EMULATORS: 'true', VITE_FIREBASE_API_KEY: 'demo-key',
  VITE_FIREBASE_PROJECT_ID: PROJECT, VITE_FIREBASE_APP_ID: 'demo-app',
  VITE_MEDIA_API_URL: `http://127.0.0.1:${mediaServer.address().port}/`
});
const live = await serve('e2e');

let browser;
for (const channel of ['msedge', 'chrome']) {
  browser = await chromium.launch({ channel }).catch(() => null);
  if (browser) break;
}
if (!browser) throw new Error('Install Microsoft Edge or Google Chrome to run the browser tests.');

/* ------------------------------ helpers ------------------------------ */

async function openPage(viewport = { width: 1280, height: 900 }, url = live.url) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.crashes = [];
  page.on('pageerror', err => page.crashes.push(err.message));
  await page.goto(url);
  return page;
}
const shot = async (page, name) => { if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `${name}.png`), fullPage: true }); };
const setDate = (page, selector, value) => page.locator(selector).evaluate((el, v) => {
  el.value = v;
  for (const type of ['input', 'change']) el.dispatchEvent(new Event(type, { bubbles: true }));
}, value);
const setSelect = (page, selector, value) => page.locator(selector).evaluate((el, v) => {
  el.value = v;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}, value);

async function fillAccount(page, { username, email }) {
  await page.click('[data-action=auth-goto-signup]');
  await page.fill('#signup-first-name', 'Ann');
  await page.fill('#signup-last-name', 'Lee');
  await setDate(page, '#signup-birthdate', '1995-04-03');
  await page.fill('#signup-username', username);
  await page.fill('#signup-email', email);
  await page.fill('#signup-password', PASSWORD);
  await page.fill('#signup-confirm', PASSWORD);
  await page.click('.auth-submit');
}
async function chooseType(page, type, orgName) {
  await page.click(`[data-type=${type}]`);
  await page.click('.auth-submit');
  if (type === 'organization') await page.fill('#signup-org', orgName);
}
async function signUp(page, person, type, orgName = 'Acme') {
  await fillAccount(page, person);
  await chooseType(page, type, orgName);
  await page.click('.auth-submit');
  await page.waitForSelector('.app-shell');
  return (await adminAuth.getUserByEmail(person.email)).uid;
}
async function signIn(page, email, password = PASSWORD) {
  await page.fill('#signin-email', email);
  await page.fill('#signin-password', password);
  await page.click('.auth-submit');
}
async function signOut(page) {
  await page.evaluate(() => { location.hash = '#/profile'; });
  await page.locator('main [data-action=sign-out]').click();
  await page.waitForSelector('#auth-signin-form');
}
const person = name => ({ username: `${name}_${run}`, email: `${name}.${run}@example.test` });
const emailCodes = async (email, type) => (await (await fetch(`http://${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`)).json())
  .oobCodes.filter(code => code.email === email && code.requestType === type);
const noSidewaysScroll = async (page, where) => {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(extra <= 0, `${where} overflows by ${extra}px`);
};
const authUser = email => adminAuth.createUser({ email, password: PASSWORD, displayName: 'Ann Lee' });

/* ----------------------------- scenarios ----------------------------- */

const scenarios = {
  async 'organization: sign-up, session, partial saves, completion, logout, login'() {
    const page = await openPage();
    const me = person('Org.Owner');
    await page.click('[data-action=auth-goto-signup]');
    await page.click('.auth-submit');
    assert.equal(await page.locator('.auth-field-error').count(), 6, 'blank sign-up lists every required field');
    await page.reload();
    const uid = await signUp(page, me, 'organization', 'Acme');
    await page.waitForSelector('.profile-banner');
    assert.match(await page.locator('.profile-banner').innerText(), /29% complete/);
    await shot(page, 'dashboard-banner');

    const profile = await read(`users/${uid}`);
    assert.equal(profile.accountType, 'organization');
    assert.equal(profile.birthDate, '1995-04-03');
    assert.equal(profile.email, me.email.toLowerCase());
    assert.ok(!JSON.stringify(profile).includes(PASSWORD), 'no password in Firestore');
    assert.ok(await read(`usernames/${me.username.toLowerCase()}`));
    const { orgId, employeeId } = profile.memberships[0];
    assert.equal((await read(`organizations/${orgId}/members/${uid}`)).role, 'owner');
    assert.ok(await read(`organizations/${orgId}/employees/${employeeId}`));
    assert.equal((await emailCodes(me.email.toLowerCase(), 'VERIFY_EMAIL')).length, 1, 'verification email sent');

    await page.reload();
    await page.waitForSelector('.profile-banner');
    await page.click('[data-action=complete-profile]');
    await page.fill('#prof-city', 'Athens');
    await page.click('.profile-save-bar button');
    await page.waitForSelector('.toast');
    assert.equal((await read(`users/${uid}`)).city, 'Athens');

    // A rejected save keeps what was typed and saves nothing.
    await page.fill('#prof-username', '_bad name');
    await page.fill('#prof-title', 'Designer');
    await page.click('.profile-save-bar button');
    await page.waitForSelector('.form-error');
    await shot(page, 'editor-error');
    assert.equal(await page.inputValue('#prof-title'), 'Designer');
    assert.equal((await read(`users/${uid}`)).professionalTitle, '');

    await page.fill('#prof-username', `renamed_${run}`);
    const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 600; const g = c.getContext('2d'); g.fillStyle = '#2857C5'; g.fillRect(0, 0, 900, 600); return c.toDataURL('image/png').split(',')[1]; });
    await page.setInputFiles('#prof-photo-file', { name: 'me.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await page.waitForSelector('#prof-photo-preview img');
    await setSelect(page, '#prof-gender', 'Prefer not to say');
    await setSelect(page, '#prof-nationality', 'Greek');
    await page.fill('#prof-field', 'Design');
    await setSelect(page, '#prof-industry', 'Creative & Media');
    await page.locator('label.skill-pill', { hasText: 'Leadership' }).click();
    await setSelect(page, '#prof-edu', "Master's Degree");
    await page.fill('#prof-interests', 'Hiking, Photography');
    await page.click('.profile-save-bar button');
    await page.waitForFunction(() => /100% complete/.test(document.querySelector('#profile-details-form').innerText));
    await shot(page, 'editor-complete');
    assert.equal(await read(`usernames/${me.username.toLowerCase()}`), undefined, 'old username released');
    assert.ok(await read(`usernames/renamed_${run}`));
    const directory = await read(`organizations/${orgId}/employees/${employeeId}`);
    assert.match(directory.photoURL, /^data:image\/jpeg/);
    assert.ok(!('birthDate' in directory || 'gender' in directory || 'nationality' in directory), 'private fields stay private');

    await page.evaluate(() => { location.hash = '#/admin_home'; });
    await page.reload();
    await page.waitForSelector('.app-shell');
    assert.equal(await page.locator('.profile-banner').count(), 0, 'banner gone when complete');
    await signOut(page);
    await page.reload();
    await page.waitForSelector('#auth-signin-form');
    await signIn(page, me.email, 'wrongpass1');
    assert.match(await page.locator('.auth-alert.red').innerText(), /Incorrect email or password/);
    await signIn(page, me.email);
    await page.waitForSelector('.app-shell');
    return page;
  },

  async 'individual on a phone: sign-up, dismissing the banner, password recovery'() {
    const page = await openPage({ width: 375, height: 760 });
    const me = person('solo');
    await page.click('[data-action=auth-goto-signup]');
    await noSidewaysScroll(page, 'sign-up');
    await shot(page, 'mobile-signup');
    await page.reload();
    const uid = await signUp(page, me, 'individual');
    const profile = await read(`users/${uid}`);
    assert.equal(profile.accountType, 'individual');
    assert.equal((await read(`organizations/${profile.memberships[0].orgId}`)).accountType, 'individual');
    await shot(page, 'mobile-dashboard');
    await page.click('[data-action=dismiss-profile-banner]');
    await page.reload();
    await page.waitForSelector('.app-shell');
    assert.equal(await page.locator('.profile-banner').count(), 0, 'dismissal survives a reload');
    await page.evaluate(() => { location.hash = '#/profile'; });
    await page.waitForSelector('#profile-details-form');
    await noSidewaysScroll(page, 'profile editor');
    assert.equal(await page.isVisible('[data-action=profile-photo-remove]'), false, 'nothing to remove yet');
    await page.evaluate(() => window.scrollTo(0, 1500));
    const [bar, nav] = await Promise.all(['.profile-save-bar', '.mobile-bottom-nav'].map(sel => page.locator(sel).boundingBox()));
    assert.ok(bar.y + bar.height <= nav.y, 'save bar stays above the mobile navigation');
    await shot(page, 'mobile-editor');
    await signOut(page);

    await page.click('[data-action=auth-forgot]');
    await page.fill('#reset-email', me.email);
    await page.click('.auth-submit');
    await page.getByText('Check your inbox').waitFor();
    const [{ oobCode }] = await emailCodes(me.email, 'PASSWORD_RESET');
    const res = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=demo-key`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ oobCode, newPassword: 'Recovered2' })
    });
    assert.equal(res.status, 200);
    await page.click('[data-action=auth-goto-signin]');
    await signIn(page, me.email);
    await page.waitForSelector('.auth-alert.red');
    await signIn(page, me.email, 'Recovered2');
    await page.waitForSelector('.app-shell');
    return page;
  },

  async 'usernames: taken names are caught early and a simultaneous claim has one winner'() {
    const username = `Twin_${run}`;
    const [a, b] = await Promise.all([openPage(), openPage()]);
    const emails = [`twin.a.${run}@example.test`, `twin.b.${run}@example.test`];
    await Promise.all([a, b].map(async (page, i) => {
      await fillAccount(page, { username: i ? username.toLowerCase() : username, email: emails[i] });
      await chooseType(page, 'individual');
    }));
    await Promise.all([a, b].map(async page => {
      await page.click('.auth-submit');
      await page.waitForSelector('.app-shell, #auth-onboarding-form');
    }));
    const losers = [];
    for (const page of [a, b]) if (await page.locator('#auth-onboarding-form').count()) losers.push(page);
    assert.equal(losers.length, 1);
    assert.match(await losers[0].locator('.auth-field-error').innerText(), /already taken/);
    assert.equal(await losers[0].inputValue('#onboard-birthdate'), '1995-04-03', 'details are kept');
    await losers[0].fill('#onboard-username', `twin2_${run}`);
    await losers[0].click('.auth-submit');
    await losers[0].waitForSelector('.app-shell');

    const c = await openPage();
    await fillAccount(c, { username: username.toUpperCase(), email: `twin.c.${run}@example.test` });
    assert.match(await c.locator('.auth-field-error').innerText(), /already taken/);
    await assert.rejects(adminAuth.getUserByEmail(`twin.c.${run}@example.test`), 'no account is created');
    return c;
  },

  async 'recovery: an interrupted sign-up and a missing profile are both repaired at login'() {
    const page = await openPage();
    const email = `halfway.${run}@example.test`;
    const { uid } = await authUser(email); // Auth succeeded, nothing reached Firestore
    await signIn(page, email);
    await page.waitForSelector('#auth-onboarding-form');
    assert.equal(await page.inputValue('#onboard-first-name'), 'Ann');
    await page.click('.auth-submit');
    assert.ok(await page.locator('.auth-field-error').count() >= 3, 'required details are still enforced');
    await shot(page, 'recovery');
    await page.click('[data-type=individual]');
    await setDate(page, '#onboard-birthdate', '1990-01-02');
    await page.fill('#onboard-username', `halfway_${run}`);
    await page.click('.auth-submit');
    await page.waitForSelector('.app-shell');
    const { memberships } = await read(`users/${uid}`);
    await signOut(page);

    await Promise.all([db.doc(`users/${uid}`).delete(), db.doc(`usernames/halfway_${run}`).delete()]);
    await signIn(page, email);
    await page.getByText('Finish your profile').waitFor();
    await setDate(page, '#onboard-birthdate', '1990-01-02');
    await page.fill('#onboard-username', `halfway_${run}`);
    await page.click('.auth-submit');
    await page.waitForSelector('.app-shell');
    const repaired = await read(`users/${uid}`);
    assert.equal(repaired.memberships[0].orgId, memberships[0].orgId, 'the existing workspace is reused');
    return page;
  },

  async 'employee: linked work records, read-only department, older account keeps working'() {
    const email = `worker.${run}@example.test`;
    const { uid } = await authUser(email);
    const org = db.doc(`organizations/org_${run}`);
    const base = { createdAt: new Date(), updatedAt: new Date() };
    await Promise.all([
      org.set({ ...base, name: 'Northline', industry: 'Other', timezone: 'UTC', language: 'English (EN)', departments: ['Operations'], teams: ['Hub'], settings: {}, accountType: 'organization', createdBy: 'boss' }),
      org.collection('members').doc(uid).set({ ...base, uid, email, displayName: 'Ann Lee', role: 'employee', employeeId: 'emp_w', status: 'active', createdBy: 'boss' }),
      org.collection('employees').doc('emp_w').set({ ...base, id: 'emp_w', name: 'Ann Lee', title: 'Associate', department: 'Operations', team: 'Hub', email, roleLevel: 'Employee', status: 'Active', joined: '2026-01-01' }),
      org.collection('projects').doc('p1').set({ ...base, name: 'Relaunch', description: '', status: 'active', memberEmployeeIds: ['emp_w'], memberRoles: { emp_w: 'Editor' }, createdBy: 'boss' }),
      org.collection('tasks').doc('t1').set({ ...base, title: 'Stock count', description: '', assigneeId: 'emp_w', team: 'Hub', priority: 'low', status: 'done', deadline: '2026-01-05', completedAt: '2026-01-04' }),
      org.collection('trainings').doc('tr1').set({ ...base, title: 'Safety basics', description: '', category: 'Onboarding', department: 'All', durationMin: 5, status: 'published', assignedTo: ['all'], blocks: [], updatedAt: '2026-01-01' }),
      org.collection('trainingProgress').doc('emp_w').collection('modules').doc('tr1').set({ completed: true, score: 100, completedAt: '2026-01-03', checkedBlocks: {}, quizDraft: {}, startedAt: '2026-01-03' }),
      db.doc(`users/${uid}`).set({ ...base, email, username: `Worker_${run}`, displayName: 'Ann Lee', memberships: [] }) // before unique usernames
    ]);
    const page = await openPage();
    await signIn(page, email);
    await page.waitForSelector('.profile-banner');
    assert.ok(await read(`usernames/worker_${run}`), 'existing username is reserved at login');
    await page.click('[data-action=complete-profile]');
    const records = await page.locator('#profile-work-records').innerText();
    for (const expected of ['Relaunch', 'Editor', 'Safety basics', 'Stock count']) assert.ok(records.includes(expected), expected);
    assert.equal(await page.isDisabled('#prof-department'), true);
    await page.fill('#prof-first', 'Ann');
    await page.fill('#prof-last', 'Lee');
    await setDate(page, '#prof-birth', '1992-02-02');
    await page.fill('#prof-interests', 'Chess');
    await page.click('.profile-save-bar button');
    await page.waitForSelector('.toast');
    assert.deepEqual((await read(`users/${uid}`)).interests, ['Chess']);
    return page;
  },

  async 'training media: a manager uploads and publishes, an employee can view it'() {
    const png = fs.readFileSync('public/icons/icon-192.png');
    const fakeCloudinary = async page => {
      const sent = [];
      await page.route('https://api.cloudinary.com/**', route => { sent.push(route.request().postData() || ''); return route.fulfill({ json: {}, headers: { 'Access-Control-Allow-Origin': '*' } }); });
      await page.route('https://res.cloudinary.com/**', route => route.fulfill({ body: png, contentType: 'image/png' }));
      return sent;
    };
    const loaded = async page => {
      const slot = page.locator('.media-slot').first();
      try {
        await slot.scrollIntoViewIfNeeded(); // images load when they come into view
        await page.waitForFunction(() => document.querySelector('.media-slot img')?.naturalWidth > 0);
      } catch (err) {
        throw new Error(`Media not shown: ${await page.locator('.media-status, .media-slot').allInnerTexts()} ${await page.locator('.media-slot').evaluateAll(els => els.map(el => el.outerHTML))}`, { cause: err });
      }
    };

    const boss = person('media');
    const page = await openPage();
    const sent = await fakeCloudinary(page);
    const uid = await signUp(page, boss, 'organization');
    const orgId = (await db.collectionGroup('members').where('uid', '==', uid).get()).docs[0].ref.parent.parent.id;
    await page.evaluate(() => { location.hash = '#/training'; });
    await page.locator('main [data-action=new-training-blank]').first().click();
    await page.click('[data-action=builder-add-block][data-type=image]');
    const picker = page.locator('[data-media-upload]');
    await picker.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
    await page.locator('.media-status.is-error').waitFor();
    await picker.setInputFiles({ name: 'exit map.png', mimeType: 'image/png', buffer: png });
    await loaded(page);
    assert.equal(sent.length, 1, 'the wrong file type was never sent');
    assert.ok(sent[0].includes('authenticated') && !sent[0].includes('secret'));
    await shot(page, 'media-builder');
    await page.locator('[data-action=publish-builder-training]').first().click();
    await page.waitForSelector('.toast');

    const org = db.doc(`organizations/${orgId}`);
    const training = (await org.collection('trainings').get()).docs[0];
    const block = training.data().blocks.find(b => b.media);
    assert.equal(block.media.name, 'exit map.png');
    assert.deepEqual(training.data().modules.flatMap(m => m.blocks).find(b => b.media).media, block.media);

    const worker = person('viewer');
    const { uid: workerId } = await adminAuth.createUser({ email: worker.email, password: PASSWORD, emailVerified: true });
    const at = { createdAt: new Date(), updatedAt: new Date() };
    await Promise.all([
      org.collection('members').doc(workerId).set({ ...at, uid: workerId, email: worker.email, displayName: 'Bo Ray', role: 'employee', employeeId: 'emp_v', status: 'active', createdBy: uid }),
      org.collection('employees').doc('emp_v').set({ ...at, id: 'emp_v', name: 'Bo Ray', title: 'Associate', department: 'Operations', team: 'Hub', email: worker.email, roleLevel: 'Employee', status: 'Active', joined: '2026-01-01' }),
      training.ref.update({ assignedTo: ['emp_v'] }),
      db.doc(`users/${workerId}`).set({ ...at, email: worker.email, username: worker.username, displayName: 'Bo Ray', memberships: [] })
    ]);
    const viewer = await openPage({ width: 390, height: 844 });
    await fakeCloudinary(viewer);
    await signIn(viewer, worker.email);
    await viewer.waitForSelector('.app-shell');
    await viewer.evaluate(id => { location.hash = `#/training?view=player&id=${id}`; }, training.id);
    await loaded(viewer);
    await viewer.evaluate(() => { document.querySelector('.media-slot img').marked = true; });
    await viewer.locator('[data-action=player-toggle-check]').first().evaluate(el => el.click());
    assert.equal(await viewer.evaluate(() => document.querySelector('.media-slot img').marked), true, 'a re-render keeps the same player');
    await shot(viewer, 'media-player-mobile');
    assert.deepEqual(viewer.crashes, []);
    return page;
  },

  async 'missing Firebase settings: explains the problem, demo only on request'() {
    const page = await openPage(undefined, bare.url);
    await page.getByText('Firebase is not connected').waitFor();
    assert.equal(await page.locator('.app-shell').count(), 0);
    await shot(page, 'unconfigured');
    await page.click('[data-action=auth-open-demo]');
    await page.waitForSelector('.app-shell');
    await page.reload();
    await page.waitForSelector('.app-shell');
    return page;
  }
};

/* -------------------------------- run -------------------------------- */

const outcomes = await Promise.all(Object.entries(scenarios).map(async ([name, scenario]) => {
  try {
    const page = await scenario();
    assert.deepEqual(page.crashes, [], 'no uncaught page errors');
    console.log(`  ok    ${name}`);
    return true;
  } catch (err) {
    console.log(`  FAIL  ${name}\n        ${String(err.message).split('\n').slice(0, 6).join('\n        ')}\n        ${(String(err.stack).match(/test-auth-e2e\.mjs:\d+/g) || []).slice(0, 2).join(' < ')}`);
    return false;
  }
}));
await browser.close();
mediaServer.close();
await Promise.all([live.server.close(), bare.server.close()]);
fs.rmdirSync(emptyEnvDir);
const passed = outcomes.filter(Boolean).length;
console.log(`${passed}/${outcomes.length} browser scenarios passed.`);
process.exit(passed === outcomes.length ? 0 : 1);
