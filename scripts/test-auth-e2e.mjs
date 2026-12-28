/* Browser tests for sign-up, login, logout, password recovery, setup recovery and profile completion.
 *
 * Run with: npm run test:e2e   (starts the Auth + Firestore emulators; never touches the live project)
 * Uses the installed Microsoft Edge or Google Chrome. Scenarios are independent; four run at a time.
 * E2E_ONLY=paths runs only the scenarios whose name contains "paths"; E2E_ONLY="paths|events" runs both.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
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

/** The pages of the scenario that is running, to photograph them when it fails. */
const opened = new AsyncLocalStorage();
async function openPage(viewport = { width: 1280, height: 900 }, url = live.url) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  opened.getStore()?.push(page);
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

/** Adds an employee to the organization, assigns the training and opens it on a phone. */
async function employeePhone(org, ownerUid, training, name) {
  const worker = person(name);
  const { uid } = await adminAuth.createUser({ email: worker.email, password: PASSWORD, emailVerified: true });
  const at = { createdAt: new Date(), updatedAt: new Date() };
  const employeeId = `emp_${name}`;
  await Promise.all([
    org.collection('members').doc(uid).set({ ...at, uid, email: worker.email, displayName: 'Bo Ray', role: 'employee', employeeId, status: 'active', createdBy: ownerUid }),
    org.collection('employees').doc(employeeId).set({ ...at, id: employeeId, name: 'Bo Ray', title: 'Associate', department: 'General', team: 'Core Team', email: worker.email, roleLevel: 'Employee', status: 'Active', joined: '2026-01-01' }),
    training.ref.update({ assignedTo: [employeeId] }),
    db.doc(`users/${uid}`).set({ ...at, email: worker.email, username: worker.username, displayName: 'Bo Ray', memberships: [] })
  ]);
  const phone = await openPage({ width: 360, height: 740 });
  await signIn(phone, worker.email);
  await phone.waitForSelector('.app-shell');
  await phone.evaluate(id => { location.hash = `#/training?view=player&id=${id}`; }, training.id);
  return phone;
}

/** Signs an owner up and opens the team page. */
async function ownerWithTeam(name, orgName) {
  const page = await openPage();
  page.on('dialog', dialog => dialog.accept());
  const owner = person(name);
  const uid = await signUp(page, owner, 'organization', orgName);
  const { orgId } = (await read(`users/${uid}`)).memberships[0];
  await page.evaluate(() => { location.hash = '#/personnel'; });
  await page.locator('[data-action=open-add-person]').first().waitFor();
  return { page, uid, orgId, owner, org: db.doc(`organizations/${orgId}`) };
}
async function addPerson(page, name, email) {
  await page.locator('[data-action=open-add-person]').first().click();
  await page.fill('#modal-add-person-form [name=name]', name);
  await page.fill('#modal-add-person-form [name=title]', 'Waiter');
  await page.fill('#modal-add-person-form [name=email]', email);
  await page.locator('#modal-add-person-form [type=submit]').click();
  await page.locator('.modal [data-action=create-invite]').waitFor();
}
async function newCode(page) {
  await page.click('.modal [data-action=create-invite]');
  await page.waitForSelector('[data-invite-code]');
  return (await page.locator('[data-invite-code]').innerText()).trim();
}
/** Writes the gray example texts into the empty fields of the builder, as an author would type them. */
const fillExamples = page => page.evaluate(() => {
  const title = document.querySelector('[data-builder-meta=title]');
  const fields = document.querySelectorAll('.builder-block input[data-block-idx]:not([type=checkbox], [type=radio], [data-block-field=section]), .builder-block textarea');
  for (const field of [title, ...fields]) {
    if (field.value || !field.placeholder) continue;
    field.value = field.placeholder;
    for (const type of ['input', 'change']) field.dispatchEvent(new Event(type, { bubbles: true }));
  }
});
const closeModal = page => page.locator('.modal-foot [data-action=close-modal]').click();
/** Signs up with an invitation code, up to the last button. */
async function signUpToJoin(page, someone, code) {
  await fillAccount(page, someone);
  await page.click('[data-type=join]');
  await page.click('.auth-submit');
  if (code) await page.fill('#signup-code', code);
  await page.click('.auth-submit');
  await page.waitForSelector('[data-invite]');
}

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
    await fillExamples(page);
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

  async 'exercises: built, previewed, published, then solved by an employee on a phone'() {
    const page = await openPage();
    const boss = person('trainer');
    const uid = await signUp(page, boss, 'organization');
    const { orgId } = (await read(`users/${uid}`)).memberships[0];
    await page.evaluate(() => { location.hash = '#/training'; });
    await page.locator('main [data-action=new-training-blank]').first().click();
    while (await page.locator('[data-action=builder-del-block]').count()) await page.locator('[data-action=builder-del-block]').first().click();
    for (const type of ['quiz', 'multi', 'match', 'order', 'typed']) await page.click(`[data-action=builder-add-block][data-type=${type}]`);
    const card = n => page.locator('.builder-block').nth(n);

    // The examples are only shown in gray: an empty step cannot be published.
    await page.fill('[data-builder-meta=title]', 'Safety');
    assert.equal(await card(0).locator('[data-block-field=question]').inputValue(), '');
    await page.locator('[data-action=publish-builder-training]').first().click();
    await page.locator('.toast', { hasText: 'still empty' }).waitFor();
    await fillExamples(page);

    // Quiz: drop the first option; the second one stays the right answer.
    await card(0).locator('[data-action=builder-remove-row]').first().click();
    await card(0).locator('[data-block-field=explanation]').fill('Because it is written down.');
    await card(1).locator('[data-action=builder-add-row]').click();
    await page.locator('[data-action=publish-builder-training]').first().click();
    await page.locator('.toast', { hasText: 'fill in or remove the empty options' }).waitFor();
    await card(1).locator('[data-block-opt="3"]').fill('Open the doors');
    await card(1).locator('[data-action=builder-multi-correct]').nth(3).check();
    await card(4).locator('[data-block-field=answersText]').fill('Fire exit\nExit');
    await shot(page, 'exercise-builder');

    // The builder's preview can be played, and saves nothing.
    await page.locator('[data-action=toggle-builder-preview]').first().click();
    const live = (at, selector) => at.locator(`.player-slide:not([inert]) ${selector}`);
    await live(page, '.quiz-choice').first().click();
    await live(page, '.answer-feedback.correct').getByText('Because it is written down.').waitFor();
    await page.click('[data-action=player-next]');
    await live(page, '.exercise-check').click();
    await live(page, '.exercise-hint.is-error').waitFor();
    await page.locator('[data-action=toggle-builder-preview]').first().click();
    await page.locator('[data-action=publish-builder-training]').first().click();
    await page.locator('.toast', { hasText: 'published' }).waitFor();

    const org = db.doc(`organizations/${orgId}`);
    const training = (await org.collection('trainings').get()).docs[0];
    const [quiz, multi, match, order, typed] = training.data().blocks;
    const key = (await training.ref.collection('grading').doc('current').get()).data().answers;
    assert.deepEqual(key, { [quiz.id]: 0, [multi.id]: [0, 2, 3], [match.id]: [0, 1, 2], [order.id]: [0, 1, 2], [typed.id]: 'fire exit' });

    const worker = person('solver');
    const { uid: workerId } = await adminAuth.createUser({ email: worker.email, password: PASSWORD, emailVerified: true });
    const at = { createdAt: new Date(), updatedAt: new Date() };
    await Promise.all([
      org.collection('members').doc(workerId).set({ ...at, uid: workerId, email: worker.email, displayName: 'Bo Ray', role: 'employee', employeeId: 'emp_s', status: 'active', createdBy: uid }),
      org.collection('employees').doc('emp_s').set({ ...at, id: 'emp_s', name: 'Bo Ray', title: 'Associate', department: 'General', team: 'Core Team', email: worker.email, roleLevel: 'Employee', status: 'Active', joined: '2026-01-01' }),
      training.ref.update({ assignedTo: ['emp_s'] }),
      // An answer to a step that no longer exists must not block completion.
      org.collection('trainingProgress').doc('emp_s').collection('modules').doc(training.id).set({ completed: false, score: null, completedAt: null, checkedBlocks: { gone_0: true }, quizDraft: { gone: 1 }, startedAt: '2026-01-02' }),
      db.doc(`users/${workerId}`).set({ ...at, email: worker.email, username: worker.username, displayName: 'Bo Ray', memberships: [] })
    ]);
    const phone = await openPage({ width: 360, height: 740 });
    await signIn(phone, worker.email);
    await phone.waitForSelector('.app-shell');
    await phone.evaluate(id => { location.hash = `#/training?view=player&id=${id}`; }, training.id);
    const next = () => phone.click('[data-action=player-next]');
    const tap = (does, index) => live(phone, `[data-does=${does}][data-index="${index}"]`).click();
    const check = () => live(phone, '.exercise-check').click();
    const right = () => live(phone, '.answer-feedback.correct').waitFor();
    const wrong = () => live(phone, '.answer-feedback.wrong').waitFor();

    await live(phone, '.quiz-choice').first().click();
    await right();
    await next();
    await tap('toggle', 0);
    await check();
    await wrong();
    await tap('toggle', 3);
    await tap('toggle', 2);
    await shot(phone, 'exercise-multi');
    await check();
    await right();
    await next();
    for (const i of [0, 1, 2]) { await tap('left', i); await tap('right', i); }
    await shot(phone, 'exercise-match');
    await check();
    await right();
    await next();
    for (const i of [2, 1, 0]) await tap('place', i);
    await check();
    await wrong();
    await shot(phone, 'exercise-order-wrong');
    for (const i of [2, 1, 0]) await tap('unplace', i);
    for (const i of [0, 1, 2]) await tap('place', i);
    await check();
    await right();
    await next();
    const answer = live(phone, '.exercise-input');
    for (const guess of ['door', 'window']) {
      await answer.fill('');
      await answer.pressSequentially(guess);
      await answer.press('Enter');
      await wrong();
    }
    await live(phone, '[data-does=show]').click();
    await shot(phone, 'exercise-typed');
    await noSidewaysScroll(phone, 'exercises');
    await next();
    await live(phone, '[data-action=player-goto]').click();
    await answer.fill('');
    await answer.pressSequentially('EXIT!');
    assert.equal(await answer.inputValue(), 'EXIT!', 'typing is not interrupted');
    await answer.press('Enter');
    await right();
    await next();
    await live(phone, '[data-action=complete-training]').click();
    await phone.locator('.toast', { hasText: 'saved' }).waitFor();
    const record = (await org.collection('trainingProgress').doc('emp_s').collection('modules').doc(training.id).get()).data();
    assert.equal(record.completed, true);
    assert.deepEqual(record.quizDraft, key);
    assert.deepEqual(phone.crashes, []);
    return page;
  },

  async 'paths: a wrong answer leads through an explanation, a choice skips ahead'() {
    const page = await openPage();
    const uid = await signUp(page, person('paths'), 'organization');
    const { orgId } = (await read(`users/${uid}`)).memberships[0];
    await page.evaluate(() => { location.hash = '#/training'; });
    await page.locator('main [data-action=new-training-blank]').first().click();
    while (await page.locator('[data-action=builder-del-block]').count()) await page.locator('[data-action=builder-del-block]').first().click();
    const titles = ['Start', 'Question', 'Why', 'Pick', 'Extra', 'Sign'];
    for (const type of ['text', 'typed', 'checklist', 'choice', 'text', 'ack']) await page.click(`[data-action=builder-add-block][data-type=${type}]`);
    for (const [i, title] of titles.entries()) await page.locator('.builder-block [data-block-field=title]').nth(i).fill(title);
    await fillExamples(page);
    const go = async (n, key, target) => {
      await page.locator('.builder-block').nth(n).locator(`[data-path-key="${key}"]`).evaluate((el, label) => {
        el.value = [...el.options].find(option => option.textContent.trim() === label).value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }, target);
    };
    await page.locator('option', { hasText: '→ 6. Sign' }).first().waitFor({ state: 'attached' });
    // Going round forever cannot be published.
    await go(0, 'next', '→ 6. Sign');
    await go(5, 'next', '→ 1. Start');
    await page.locator('[data-action=publish-builder-training]').first().click();
    await page.locator('.toast', { hasText: 'circles' }).waitFor();
    await page.locator('.path-lost').waitFor();
    await go(0, 'next', 'Continue in order');
    await go(5, 'next', 'Continue in order');
    await go(1, 'right', '→ 4. Pick');
    await page.locator('.builder-block').nth(4).locator('[data-place-block]').evaluate(el => {
      el.value = [...el.options].find(option => option.textContent.includes('Learn the basics')).value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.locator('.if-option').first().locator('.builder-block').waitFor();
    await shot(page, 'paths-builder');
    assert.match(await page.locator('.path-map').innerText(), /If[^]*Right answer[^]*Otherwise[^]*Why[^]*Pick/);

    // Copying as a template keeps the jumps.
    await page.locator('[data-action=save-builder-as-template]').first().click();
    await page.locator('.toast', { hasText: 'template' }).waitFor();
    const org = db.doc(`organizations/${orgId}`);
    const copy = (await org.collection('templates').get()).docs[0].data().blocks;
    assert.equal(copy[1].branches.right, copy[3].id);
    assert.deepEqual(copy[4].within, { choice: copy[3].id, option: 0 });

    await page.locator('[data-action=publish-builder-training]').first().click();
    await page.locator('.toast', { hasText: 'published' }).waitFor();
    const training = (await org.collection('trainings').get()).docs[0];
    const [, question, why, pick, , sign] = training.data().blocks;

    const phone = await employeePhone(org, uid, training, 'walker');
    const on = title => phone.locator('.player-slide:not([inert]) h3', { hasText: title }).waitFor();
    const live = selector => phone.locator(`.player-slide:not([inert]) ${selector}`);
    const next = () => phone.click('[data-action=player-next]');
    await on('Start');
    await next();
    await on('Question');
    await next();
    await phone.locator('.toast', { hasText: 'Answer this step first' }).waitFor();
    await live('.exercise-input').fill('wrong');
    await next(); // the first press checks the answer
    await live('.answer-feedback.wrong').waitFor();
    await shot(phone, 'paths-wrong');
    await next();
    await on('Why');
    await next();
    await on('Pick');
    await live('.quiz-choice').nth(1).click(); // an option without steps goes straight on
    await on('Sign');
    await live('[data-action=player-toggle-check]').check();
    await next();
    await live('[data-action=player-goto]').click();
    await on('Why');
    for (const box of await live('[data-action=player-toggle-check]').all()) await box.check();
    await next();
    await next();
    await next();
    await live('[data-action=complete-training]').click();
    await phone.locator('.toast', { hasText: 'saved' }).waitFor();
    const record = (await org.collection('trainingProgress').doc('emp_walker').collection('modules').doc(training.id).get()).data();
    assert.deepEqual(Object.assign({}, ...record.parts.map(part => part.answers)), { [question.id]: -1, [pick.id]: 1 });
    assert.deepEqual(record.parts.flatMap(part => Object.keys(part.checks)).sort(), [...why.items.map((_, i) => `${why.id}_${i}`), `ack_${sign.id}`].sort());
    assert.deepEqual(phone.crashes, []);
    return page;
  },

  async 'if: an option opens its own steps, then people go back or continue'() {
    const page = await openPage();
    const uid = await signUp(page, person('ifs'), 'organization');
    const { orgId } = (await read(`users/${uid}`)).memberships[0];
    await page.evaluate(() => { location.hash = '#/training'; });
    await page.locator('main [data-action=new-training-blank]').first().click();
    while (await page.locator('[data-action=builder-del-block]').count()) await page.locator('[data-action=builder-del-block]').first().click();
    await page.locator('[data-builder-meta=title]').fill('Documents');
    for (const type of ['choice', 'ack']) await page.click(`[data-action=builder-add-block][data-type=${type}]`);
    const names = ['Logistics', 'Legal', 'Operational', 'Management', 'HR'];
    for (let i = 2; i < names.length; i += 1) await page.locator('[data-action=builder-add-row]').click();
    const option = n => page.locator('.if-option').nth(n);
    for (const [i, name] of names.entries()) await option(i).locator(`[data-block-opt="${i}"]`).first().fill(name);
    await page.locator('.tone-pink > .field-block [data-block-field=title]').fill('The document topic');
    await page.locator('.tone-purple [data-block-field=title]').fill('End');
    const add = async (n, type, title) => {
      const count = await option(n).locator('.builder-block').count();
      await option(n).locator('select.if-add').evaluate((el, value) => { el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); }, type);
      await option(n).locator('.builder-block').nth(count).locator('[data-block-field=title]').fill(title);
    };
    await add(0, 'text', 'How to handle Logistics documents');
    await add(0, 'checklist', 'Your tasks');
    for (const n of [1, 2, 3, 4]) await add(n, 'text', `About ${names[n]}`);
    await option(0).locator('.builder-block').nth(1).locator('textarea').fill('Task 1\nTask 2');
    await page.locator('[data-continues]', { hasText: 'End' }).waitFor();
    await shot(page, 'if-builder');
    await fillExamples(page);
    // Removing an option asks first, because it has steps.
    page.once('dialog', dialog => dialog.accept());
    await option(3).locator('[data-action=builder-remove-row]').first().click();
    await page.waitForFunction(() => document.querySelectorAll('.if-option').length === 4);
    assert.equal(await option(3).locator('.builder-block [data-block-field=title]').inputValue(), 'About HR');
    await page.locator('[data-action=publish-builder-training]').first().click();
    await page.locator('.toast', { hasText: 'published' }).waitFor();
    const org = db.doc(`organizations/${orgId}`);
    const training = (await org.collection('trainings').get()).docs[0];
    const { blocks } = training.data();
    const tasks = blocks.find(blk => blk.title === 'Your tasks');

    const phone = await employeePhone(org, uid, training, 'reader');
    const live = selector => phone.locator(`.player-slide:not([inert]) ${selector}`);
    const on = title => live('h3').filter({ hasText: title }).waitFor();
    const choose = name => live('.if-choice').filter({ hasText: name }).click();
    const next = () => phone.click('[data-action=player-next]');
    const hub = name => phone.locator('.crossroads h3', { hasText: name }).waitFor();
    await on('The document topic');
    await next();
    await phone.locator('.toast', { hasText: 'Press one of the options' }).waitFor();
    await choose('Logistics');
    await on('How to handle Logistics documents');
    await next();
    await on('Your tasks');
    for (const box of await live('[data-action=player-toggle-check]').all()) await box.check();
    await next();
    await hub('You finished “Logistics”');
    await shot(phone, 'if-crossroads');
    await noSidewaysScroll(phone, 'if');
    await phone.click('[data-action=player-prev]');
    await on('Your tasks');
    await next();
    await phone.click('[data-action=player-back-to-choice]');
    await on('The document topic');
    await live('.if-choice.is-seen').filter({ hasText: 'Logistics' }).waitFor();
    await shot(phone, 'if-choice-again');
    await choose('HR');
    await on('About HR');
    await next();
    await hub('You finished “HR”');
    await phone.click('[data-action=player-back-to-choice]');
    // Enough seen: Next goes on, it does not lead into an option again.
    await next();
    await on('End');
    await live('[data-action=player-toggle-check]').check();
    await next();
    await live('[data-action=complete-training]').click();
    await phone.locator('.toast', { hasText: 'saved' }).waitFor();
    const saved = org.collection('trainingProgress').doc('emp_reader').collection('modules').doc(training.id);
    const record = (await saved.get()).data();
    assert.equal(record.completed, true);
    assert.deepEqual(Object.assign({}, ...record.parts.map(part => part.answers)), { [blocks[0].id]: 3 });
    assert.ok(!JSON.stringify(record.parts).includes(tasks.id), 'only the last option counts');
    // A completed training can be looked through again without changing it.
    await phone.evaluate(id => { location.hash = `#/training?view=player&id=${id}`; }, training.id);
    await on('The document topic');
    await choose('Legal');
    await on('About Legal');
    await next();
    await hub('Legal');
    assert.deepEqual((await saved.get()).data().parts, record.parts);
    assert.deepEqual(phone.crashes, []);
    return page;
  },

  async 'Greek: chosen at sign-in, kept after a reload, data stays in English'() {
    const page = await openPage({ width: 360, height: 740 });
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    await page.selectOption('#auth-language', 'el');
    await page.getByText('Σύνδεση στο Worksemble').waitFor();
    await shot(page, 'greek-sign-in');
    await page.click('[data-action=auth-goto-signup]');
    await page.click('.auth-submit');
    /** Everything on screen that is still in English, apart from names and what the workspace itself contains. */
    const english = () => page.evaluate(() => {
      const names = /Worksemble|Firebase( Authentication)?|Cloud Firestore|Google|browser|Email|email|English|PDF|CSV|HR|KPI|GDPR|JPG|PNG|WebP|Ann|Lee|Kafe|General|Core Team|Europe\/Athens|Northline Group|[\w.]*@[\w.]+|\b\w{20}\b|alex\.pappas|WS|XP|Ctrl K|Barista|Chrome|Edge|Photoshop|front-end|back-end|full stack|Microsoft Office|\(BSc\)/g;
      const seen = [];
      for (const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); walker.nextNode();) {
        const { parentElement, textContent } = walker.currentNode;
        if (!parentElement.closest('script, style, code, option, .mono') && parentElement.getClientRects().length && /[A-Za-z]{3}/.test(textContent.replace(names, ''))) seen.push(textContent.trim());
      }
      return seen.concat([...document.querySelectorAll('[placeholder], [title], [aria-label]')]
        .flatMap(el => [el.placeholder, el.title, el.getAttribute('aria-label')]).filter(text => text && /[A-Za-z]{3}/.test(text.replace(names, ''))));
    });
    assert.deepEqual(await english(), [], 'sign-up form');
    await page.reload();
    const me = person('Greek.Owner');
    const uid = await signUp(page, me, 'organization', 'Kafe');
    await page.reload();
    await page.waitForSelector('.app-shell');
    const { orgId } = (await read(`users/${uid}`)).memberships[0];
    for (const route of ['admin_home', 'training', 'growth', 'templates', 'personnel', 'chatroom', 'space', 'calendar', 'events', 'workload', 'metrics', 'reporting', 'notifications', 'profile', 'settings']) {
      await page.evaluate(to => { location.hash = `#/${to}`; }, route);
      await page.waitForTimeout(150);
      assert.deepEqual(await english(), [], route);
      await noSidewaysScroll(page, route);
      assert.ok(await page.evaluate(() => {
        const right = document.querySelector('.topbar-right').getBoundingClientRect();
        return right.right <= innerWidth && right.left >= document.querySelector('.live-pill').getBoundingClientRect().right;
      }), `${route}: the top bar fits`);
      await shot(page, `greek-${route}`);
    }
    await page.evaluate(() => { location.hash = '#/workload'; });
    await page.locator('[data-action=open-create-task]').first().click();
    await page.fill('.modal [name=title]', 'Barista');
    await page.locator('.modal [type=submit]').click();
    await page.waitForSelector('.toast');
    const [task] = (await db.collection(`organizations/${orgId}/tasks`).get()).docs.map(doc => doc.data());
    assert.equal(task.title, 'Barista');
    assert.ok(['high', 'medium', 'normal'].includes(task.priority), task.priority);
    assert.match(task.status, /^[\x20-\x7e]+$/);
    const notices = (await db.collection(`organizations/${orgId}/notifications`).get()).docs.map(doc => doc.data());
    assert.deepEqual(notices.filter(n => /[α-ω]/i.test(`${n.title}${n.detail}${n.category}`)), [], 'notices are stored in English');
    await page.evaluate(() => { location.hash = '#/settings'; });
    await page.selectOption('#settings-language', 'en');
    await page.getByText('Display language').waitFor();
    return page;
  },

  async 'look: an author chooses how a training looks, an employee collects points'() {
    const page = await openPage();
    const uid = await signUp(page, person('look'), 'organization');
    const { orgId } = (await read(`users/${uid}`)).memberships[0];
    const org = db.doc(`organizations/${orgId}`);
    await page.evaluate(() => { location.hash = '#/training'; });
    await page.locator('main [data-action=new-training-blank]').first().click();
    await fillExamples(page);
    const pick = (key, value) => page.click(`[data-look=${key}][data-value=${value}]`);
    await pick('color', 'purple');
    await pick('icon', 'shield');
    await pick('motion', 'zoom');
    assert.equal(await page.locator('[data-look][aria-pressed=true]').count(), 3);
    await page.locator('.look-editor').scrollIntoViewIfNeeded();
    await shot(page, 'look-editor');
    await page.click('[data-action=save-builder-as-template]');
    await page.locator('.toast', { hasText: 'template' }).waitFor();
    assert.equal((await org.collection('templates').get()).docs.find(doc => doc.data().look?.color === 'purple')?.data().look.icon, 'shield', 'templates keep the look');
    await page.locator('[data-action=publish-builder-training]').first().click();
    await page.locator('.toast', { hasText: 'published' }).waitFor();
    const training = (await org.collection('trainings').get()).docs[0];
    assert.deepEqual(training.data().look, { color: 'purple', icon: 'shield', motion: 'zoom', celebrate: true, points: true });
    await shot(page, 'look-library');
    const { look: _look, ...older } = training.data();
    await org.collection('trainings').doc('older').set({ ...older, title: 'Saved before looks', assignedTo: ['emp_star'] });

    const phone = await employeePhone(org, uid, training, 'star');
    const live = selector => phone.locator(`.player-slide:not([inert]) ${selector}`);
    const points = async expected => assert.equal((await phone.locator('[data-points]').innerText()).trim(), expected);
    const moving = selector => phone.evaluate(sel => document.querySelector(sel).getAnimations().length > 0, selector);
    await phone.waitForSelector('.player-shell.look-purple');
    await points('0 points');
    await phone.click('[data-action=player-next]');
    assert.ok(await moving('.player-slide:not([inert]) .player-block-card'), 'the next step moves in');
    const boxes = live('[data-action=player-toggle-check]');
    for (let i = 0; i < await boxes.count(); i += 1) await boxes.nth(i).check();
    await points('5 points');
    await phone.click('[data-action=player-next]');
    const { correctIndex } = training.data().blocks.find(blk => blk.type === 'quiz');
    await live('.quiz-choice').nth(correctIndex ? 0 : 1).click();
    await points('5 points');
    await live('.quiz-choice').nth(correctIndex).click();
    await points('15 points');
    await phone.waitForSelector('#effects .confetti', { state: 'attached' });
    await shot(phone, 'look-right');
    await noSidewaysScroll(phone, 'the player');
    await phone.click('[data-action=player-next]');
    await live('[data-action=complete-training]').click();
    await phone.waitForSelector('.modal.finished');
    assert.match(await phone.locator('.finished-facts').innerText(), /15[\s\S]*1 of 1/);
    await shot(phone, 'look-finished');
    await phone.click('.finished [data-action=start-training]');
    await phone.locator('.player-shell', { hasText: '0 points' }).waitFor();
    assert.equal(await phone.locator('.modal.finished, .player-shell.look-purple').count(), 0, 'the next training opens with the standard look');
    await phone.waitForFunction(() => !document.querySelector('#effects').childElementCount);
    await phone.emulateMedia({ reducedMotion: 'reduce' });
    await phone.click('[data-action=player-next]');
    assert.equal(await moving('.player-slide:not([inert]) .player-block-card'), false, 'no movement when the device asks for none');
    assert.deepEqual(phone.crashes, []);
    await phone.context().close();
    return page;
  },

  async 'joining: a personal invitation turns a team member into a real user, once'() {
    const { page, uid: ownerUid, orgId, org } = await ownerWithTeam('hire', 'Taverna');
    await addPerson(page, 'Bo Ray', 'someone.else@example.test');
    const employee = (await org.collection('employees').where('name', '==', 'Bo Ray').get()).docs[0];
    const at = { createdAt: new Date(), updatedAt: new Date() };
    await Promise.all([ // work given to the team member before they have an account
      org.collection('projects').doc('p1').set({ ...at, name: 'Summer menu', description: '', status: 'active', memberEmployeeIds: [employee.id], memberRoles: { [employee.id]: 'Editor' }, createdBy: ownerUid }),
      org.collection('tasks').doc('t1').set({ ...at, title: 'Print the menus', description: '', assigneeId: employee.id, team: 'General', priority: 'high', status: 'todo', deadline: '2027-01-05' })
    ]);
    const code = await newCode(page);
    assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    await shot(page, 'join-invitation');

    const phone = await openPage({ width: 375, height: 760 }, `${live.url}#/join?code=${code}`);
    await phone.getByText('You have an invitation').waitFor();
    const bo = person('bo');
    await fillAccount(phone, bo);
    await phone.waitForSelector('[data-type=join][aria-pressed=true]');
    await noSidewaysScroll(phone, 'choosing how to start');
    await shot(phone, 'join-type');
    await phone.click('.auth-submit');
    assert.equal(await phone.inputValue('#signup-code'), code, 'the link fills in the code');
    await phone.click('.auth-submit');
    await phone.waitForSelector('[data-invite]');
    assert.match(await phone.locator('[data-invite]').innerText(), /Taverna[\s\S]*Bo Ray/);
    await shot(phone, 'join-confirm');
    await phone.click('.auth-submit');
    await phone.waitForSelector('.app-shell');
    await noSidewaysScroll(phone, 'the first screen');
    await shot(phone, 'join-first-screen');

    const { uid } = await adminAuth.getUserByEmail(bo.email);
    const profile = await read(`users/${uid}`);
    assert.deepEqual(profile.memberships.map(m => m.orgId), [orgId], 'no extra workspace was made');
    const member = await read(`organizations/${orgId}/members/${uid}`);
    assert.deepEqual([member.role, member.employeeId], ['employee', employee.id]);
    const linked = (await employee.ref.get()).data();
    assert.deepEqual([linked.authUid, linked.email, linked.name], [uid, bo.email, 'Bo Ray']);
    assert.equal((await org.collection('invites').get()).size, 0, 'the code is gone');
    await phone.evaluate(() => { location.hash = '#/profile'; });
    await phone.waitForSelector('#profile-work-records');
    assert.match(await phone.locator('#profile-work-records').innerText(), /Summer menu/);
    await phone.evaluate(() => { location.hash = '#/workload'; });
    await phone.getByText('Print the menus').first().waitFor();

    const late = await openPage(undefined, `${live.url}#/join?code=${code}`);
    await fillAccount(late, person('late'));
    await late.click('.auth-submit');
    await late.click('.auth-submit');
    await late.waitForSelector('.auth-field-error');
    assert.match(await late.locator('.auth-field-error').innerText(), /does not work/);
    await assert.rejects(adminAuth.getUserByEmail(person('late').email), 'no account without a working code');
    await late.context().close();

    // The owner sees the real person, changes what they may do, and can end their access.
    await closeModal(page);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator(`[data-action=open-access][data-id="${employee.id}"]`).first().click();
    await page.waitForSelector('#access-role');
    await shot(page, 'join-access');
    await setSelect(page, '#access-role', 'manager');
    await page.getByText('Permission changed.').waitFor();
    assert.equal((await read(`organizations/${orgId}/members/${uid}`)).role, 'manager');
    await page.click('[data-action=remove-access]');
    await page.getByText('no longer has access').waitFor();
    assert.equal(await read(`organizations/${orgId}/members/${uid}`), undefined);
    assert.ok((await employee.ref.get()).exists, 'the record stays');
    assert.equal((await employee.ref.get()).data().authUid ?? null, null);
    await phone.reload();
    await phone.waitForSelector('#auth-onboarding-form');
    assert.deepEqual(phone.crashes, []);
    await phone.context().close();
    return page;
  },

  async 'joining: a team code only asks, and an owner decides who the person is'() {
    const { page, orgId, org } = await ownerWithTeam('chief', 'Hotel');
    await addPerson(page, 'Eva Moss', 'eva.moss@example.test');
    const employee = (await org.collection('employees').where('name', '==', 'Eva Moss').get()).docs[0];
    await closeModal(page);
    await page.locator('[data-action=open-access]', { hasText: 'Workspace link' }).click();
    await page.locator('.join-ways label', { hasText: 'Ask me first' }).click();
    const code = await newCode(page);
    await closeModal(page);

    const people = [person('eva'), person('zed')];
    const phones = await Promise.all(people.map(async someone => {
      const phone = await openPage({ width: 375, height: 760 });
      await signUpToJoin(phone, someone, code.toLowerCase());
      await phone.click('.auth-submit');
      await phone.getByText('Waiting for Hotel').waitFor();
      return phone;
    }));
    await shot(phones[0], 'join-waiting');
    const [eva, zed] = await Promise.all(people.map(async someone => (await adminAuth.getUserByEmail(someone.email)).uid));
    assert.equal(await read(`organizations/${orgId}/members/${eva}`), undefined, 'asking gives no access');
    await phones[0].reload();
    await phones[0].getByText('Waiting for Hotel').waitFor();

    await page.reload();
    await page.waitForSelector('.join-requests');
    assert.ok(await page.evaluate(() => { const wrap = document.querySelector('.table-wrap'); return wrap.scrollWidth <= wrap.clientWidth; }), 'the members table fits');
    await shot(page, 'join-requests');
    await page.click(`[data-action=open-join-request][data-id="${eva}"]`);
    await setSelect(page, '#join-as', employee.id);
    await shot(page, 'join-review');
    await page.locator('#join-request-form [type=submit]').click();
    await page.getByText('has joined the workspace').waitFor();
    assert.equal((await employee.ref.get()).data().authUid, eva);
    await page.click(`[data-action=open-join-request][data-id="${zed}"]`);
    await page.click('[data-action=decline-request]');
    await page.getByText('The request was declined').waitFor();
    assert.equal(await page.locator('.join-requests').count(), 0);

    await phones[0].click('[data-action=auth-retry-session]');
    await phones[0].waitForSelector('.app-shell');
    assert.equal((await read(`organizations/${orgId}/members/${eva}`)).employeeId, employee.id);
    await phones[1].click('[data-action=auth-retry-session]');
    await phones[1].waitForSelector('#auth-onboarding-form');
    for (const phone of phones) {
      assert.deepEqual(phone.crashes, []);
      await phone.context().close();
    }
    return page;
  },

  async 'joining: someone with a workspace joins another one and switches between them'() {
    const { page: boss, orgId, org } = await ownerWithTeam('host', 'Museum');
    await boss.locator('[data-action=open-access]', { hasText: 'Workspace link' }).click();
    await boss.locator('.join-ways label', { hasText: 'Ask me first' }).click();
    const code = await newCode(boss);
    await closeModal(boss);

    const page = await openPage({ width: 375, height: 760 });
    const me = person('guest');
    const uid = await signUp(page, me, 'individual');
    const own = (await read(`users/${uid}`)).memberships[0].orgId;
    const open = async () => {
      await page.evaluate(() => { location.hash = '#/profile'; });
      await page.locator('main [data-action=open-workspaces]').first().click();
      await page.waitForSelector('#join-workspace-form');
    };
    await open();
    await page.fill('#join-code', 'AAAA-AAAA-AAAA');
    await page.locator('#join-workspace-form [type=submit]').click();
    await page.waitForSelector('.modal .is-error');
    await page.fill('#join-code', code);
    await page.locator('#join-workspace-form [type=submit]').click();
    await page.getByText('Waiting to be accepted').waitFor();
    await noSidewaysScroll(page, 'your workspaces');
    await shot(page, 'join-pending');

    await boss.reload();
    await boss.click(`[data-action=open-join-request][data-id="${uid}"]`);
    await boss.fill('#join-title', 'Guide');
    await boss.locator('#join-request-form [type=submit]').click();
    await boss.getByText('has joined the workspace').waitFor();
    const { employeeId } = await read(`organizations/${orgId}/members/${uid}`);
    assert.equal((await org.collection('employees').doc(employeeId).get()).data().title, 'Guide', 'a new team member was added');
    await boss.context().close();

    await page.reload();
    await page.waitForSelector('.app-shell');
    await open();
    await shot(page, 'join-switch');
    await page.click(`[data-action=switch-workspace][data-id="${orgId}"]`);
    await page.waitForFunction(id => document.querySelector('.workspace-pill')?.textContent.includes(id), 'Museum');
    await page.reload();
    await page.waitForSelector('.app-shell');
    await open();
    assert.equal(await page.locator('[data-action=switch-workspace][aria-current=true]').getAttribute('data-id'), orgId, 'the choice survives a reload');
    await page.click(`[data-action=switch-workspace][data-id="${own}"]`);
    await page.waitForSelector('#join-workspace-form', { state: 'detached' });
    await page.waitForSelector('.app-shell');
    await open();
    assert.equal(await page.locator('[data-action=switch-workspace][aria-current=true]').getAttribute('data-id'), own);
    assert.equal((await read(`organizations/${own}/members/${uid}`)).role, 'owner', 'their own workspace is untouched');
    return page;
  },

  async 'details: builder fields, skills, mentions, departments and open tasks'() {
    const { page, uid, orgId, org } = await ownerWithTeam('details', 'Bakery');
    const { employeeId: ownerEmployee } = await read(`organizations/${orgId}/members/${uid}`);
    await addPerson(page, 'Bo Ray', 'bo.ray@example.test');
    const bo = (await org.collection('employees').where('name', '==', 'Bo Ray').get()).docs[0];
    await closeModal(page);

    // Two open tasks given to the owner are on their profile.
    await page.evaluate(() => { location.hash = '#/workload'; });
    for (const title of ['Order flour', 'Clean the oven']) {
      await page.locator('[data-action=open-create-task]').first().click();
      await page.fill('.modal [name=title]', title);
      await setSelect(page, '.modal [name=assigneeId]', ownerEmployee);
      await page.locator('.modal [type=submit]').click();
      await page.locator('.modal').waitFor({ state: 'detached' });
    }
    await page.evaluate(() => { location.hash = '#/profile'; });
    await page.getByText('My open tasks').first().waitFor();
    const work = await page.locator('#profile-work-records').innerText();
    assert.match(work, /Order flour/);
    assert.match(work, /Clean the oven/);
    await shot(page, 'details-profile');

    // The first department can have any name, everywhere it is used.
    await page.evaluate(() => { location.hash = '#/settings'; });
    await page.locator('[data-action=edit-department]').first().click();
    const before = (await org.get()).data().departments[0];
    await page.fill('#modal-create-department-form [name=name]', 'Front of house');
    await page.locator('#modal-create-department-form [type=submit]').click();
    await page.locator('[data-action=edit-department][data-name="Front of house"]').waitFor();
    assert.ok(!(await org.get()).data().departments.includes(before));
    assert.equal((await org.collection('employees').where('department', '==', before).get()).size, 0, 'nobody is left in the old name');
    await shot(page, 'details-settings');

    await page.evaluate(() => { location.hash = '#/training'; });
    await page.locator('main [data-action=new-training-blank]').first().click();
    await page.fill('[data-builder-meta=title]', 'Opening');
    // Skills: every skill in our own list, or something new.
    await page.click('#bld-skill');
    const rows = page.locator('.suggest-list [role=option]');
    assert.ok(await rows.count() >= 45, 'every skill is offered');
    await shot(page, 'details-skills');
    await page.fill('#bld-skill', 'Bread sc');
    await page.keyboard.type('oring');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('[data-builder-meta=skillName]').inputValue(), 'Bread scoring');

    // Each type has its own colour, and the blocks scroll apart from the list of types.
    for (const type of ['text', 'video', 'quiz', 'checklist', 'ack']) await page.click(`[data-action=builder-add-block][data-type=${type}]`);
    const colors = await page.locator('.builder-block').evaluateAll(els => els.map(el => getComputedStyle(el).getPropertyValue('--tone').trim()));
    assert.ok(new Set(colors).size >= 5, colors.join(' '));
    await fillExamples(page);

    // "@" offers the people of the workspace, also inside a block.
    const body = page.locator('.builder-block textarea').first();
    await body.fill('');
    await body.pressSequentially('Ask @Bo');
    await rows.filter({ hasText: 'Bo Ray' }).waitFor();
    assert.equal(await rows.count(), 1, 'only the people whose name fits');
    await shot(page, 'details-builder');
    await page.keyboard.press('Enter');
    assert.equal(await body.inputValue(), 'Ask @Bo Ray ');
    await page.evaluate(() => scrollTo(0, 0));
    await page.locator('[data-action=toggle-builder-preview]').first().click();
    await page.locator('.mention', { hasText: '@Bo Ray' }).first().waitFor();
    await page.locator('[data-action=toggle-builder-preview]').first().click();
    await page.locator('[data-action=publish-builder-training]').first().click();
    await page.locator('.toast', { hasText: 'published' }).waitFor();
    const notices = (await org.collection('notifications').where('category', '==', 'Mention').get()).docs.map(doc => doc.data());
    assert.deepEqual(notices.map(n => n.recipientEmployeeId), [bo.id]);
    return page;
  },

  async 'events: a saved location, a map pin, a colour and a link, then edited'() {
    const { page, org } = await ownerWithTeam('events', 'Stores');
    await page.route('https://tile.openstreetmap.org/**', route => route.fulfill({ body: fs.readFileSync('public/icons/icon-192.png'), contentType: 'image/png' }));
    const asked = [];
    await page.route('https://nominatim.openstreetmap.org/**', route => {
      asked.push(route.request().url());
      const hit = { lat: '37.9755', lon: '23.7348', display_name: 'Ermou 1, Athens' };
      return route.fulfill({ json: route.request().url().includes('/search') ? [hit] : { ...hit, display_name: 'Ermou 9, Athens' }, headers: { 'Access-Control-Allow-Origin': '*' } });
    });
    await page.evaluate(() => { location.hash = '#/settings'; });
    await page.locator('[data-action=open-location]').first().click();
    await page.fill('#location-form [name=placeName]', 'Store 1');
    await page.fill('[data-place-search]', 'Ermou 1');
    assert.equal(asked.length, 0, 'nothing is looked up while typing');
    await page.keyboard.press('Enter');
    await page.locator('.place-pin').waitFor();
    assert.equal(await page.inputValue('#place-address'), 'Ermou 1, Athens');
    await shot(page, 'events-location');
    await page.locator('#location-form [type=submit]').click();
    await page.locator('#saved-locations', { hasText: 'Store 1' }).waitFor();
    const [store] = (await org.get()).data().settings.locations;
    assert.deepEqual([store.name, store.lat, store.lng], ['Store 1', 37.9755, 23.7348]);

    await page.evaluate(() => { location.hash = '#/calendar'; });
    await page.locator('[data-action=open-create-event]').first().click();
    await page.fill('#event-form [name=title]', 'Stock count');
    await page.locator('.event-colors .tone-green').click();
    await setSelect(page, '#event-form [name=placeId]', store.id);
    await page.click('[data-action=create-meeting-link]');
    assert.match(await page.inputValue('#event-link'), /^https:\/\/meet\.jit\.si\/Worksemble-[0-9a-f]{24}$/);
    await shot(page, 'events-form');
    // A mistake is explained in the window, and nothing typed is lost.
    await setDate(page, '#event-form [name=end]', '09:00');
    await page.locator('#event-form [type=submit]').click();
    await page.locator('[data-form-error]', { hasText: 'later than' }).waitFor();
    assert.equal(await page.inputValue('#event-form [name=title]'), 'Stock count');
    await setDate(page, '#event-form [name=end]', '12:00');
    await page.locator('#event-form [type=submit]').click();
    await page.locator('#event-form').waitFor({ state: 'detached' });
    const saved = async () => (await org.collection('events').get()).docs.map(doc => doc.data());
    const [first] = await saved();
    assert.deepEqual([first.title, first.color, first.location, first.place.id], ['Stock count', 'green', 'Store 1', store.id]);
    await page.locator('.cal-event-chip', { hasText: 'Stock count' }).first().waitFor();
    await shot(page, 'events-calendar');

    // Edit it: another place, chosen on the map, and another colour.
    await page.locator('.cal-event-chip', { hasText: 'Stock count' }).first().click();
    await page.locator('.modal .event-where', { hasText: 'Store 1' }).waitFor();
    await shot(page, 'events-details');
    await page.click('.modal [data-action=edit-event]');
    assert.equal(await page.inputValue('#event-form [name=title]'), 'Stock count');
    await page.locator('.event-colors .tone-red').click();
    await setSelect(page, '#event-form [name=placeId]', 'other');
    await page.fill('#event-form [name=placeName]', 'Harbour');
    await page.locator('.place-map.leaflet-container').scrollIntoViewIfNeeded();
    await page.locator('.place-map.leaflet-container').click({ position: { x: 100, y: 100 } });
    await page.waitForFunction(() => document.querySelector('#place-address').value === 'Ermou 9, Athens');
    await shot(page, 'events-map');
    await page.locator('#event-form [type=submit]').click();
    await page.locator('#event-form').waitFor({ state: 'detached' });
    const after = await saved();
    assert.equal(after.length, 1, 'the same event');
    assert.deepEqual([after[0].color, after[0].location, after[0].link, typeof after[0].place.lat], ['red', 'Harbour', first.link, 'number']);
    await page.setViewportSize({ width: 375, height: 760 });
    await shot(page, 'events-calendar-phone');
    await page.locator('main [data-action=open-event-detail]:visible').first().click();
    await page.click('.modal [data-action=edit-event]');
    await noSidewaysScroll(page, 'the event form');
    await shot(page, 'events-form-phone');
    return page;
  },

  async 'joining: an open workspace link lets people in at once, as plain employees'() {
    const { page, uid: ownerUid, orgId, org } = await ownerWithTeam('open', 'Cinema');
    await page.locator('[data-action=open-access]', { hasText: 'Workspace link' }).click();
    await shot(page, 'join-ways');
    const code = await newCode(page);
    await org.collection('channels').doc('all').set({ name: 'Everyone', description: '', kind: 'team', isOrgWide: true, memberEmployeeIds: [], createdBy: ownerUid, createdAt: new Date(), updatedAt: new Date() });
    const people = [person('fay'), person('gil')];
    for (const someone of people) {
      const phone = await openPage({ width: 375, height: 760 }, `${live.url}#/join?code=${code}`);
      await fillAccount(phone, someone);
      await phone.click('.auth-submit');
      await phone.click('.auth-submit');
      await phone.waitForSelector('[data-invite]');
      await phone.click('.auth-submit');
      await phone.waitForSelector('.app-shell');
      const { uid } = await adminAuth.getUserByEmail(someone.email);
      const member = await read(`organizations/${orgId}/members/${uid}`);
      assert.equal(member.role, 'employee');
      const record = (await org.collection('employees').doc(member.employeeId).get()).data();
      assert.deepEqual([record.name, record.department, record.authUid], ['Ann Lee', 'Unassigned', uid]);
      assert.deepEqual(phone.crashes, []);
      await shot(phone, 'join-open-first-screen');
      if (someone !== people[1]) { await phone.context().close(); continue; }

      // An employee mentions the owner in the chat, and the owner is told.
      const { employeeId } = await read(`organizations/${orgId}/members/${ownerUid}`);
      const ownerName = (await org.collection('employees').doc(employeeId).get()).data().name;
      await phone.evaluate(() => { location.hash = '#/chatroom'; });
      await phone.fill('[data-mentions]', `Hello @${ownerName}`);
      await phone.press('[data-mentions]', 'Enter');
      await phone.locator('.mention').first().waitFor();
      let told = [];
      for (let i = 0; i < 30 && !told.length; i += 1) {
        await phone.waitForTimeout(100);
        told = (await org.collection('notifications').where('category', '==', 'Mention').get()).docs.map(doc => doc.data().recipientEmployeeId);
      }
      // Everyone in this test has the same name, so everyone but the sender is told.
      assert.ok(told.includes(employeeId) && !told.includes(member.employeeId), told.join());
      await phone.context().close();
    }
    assert.equal((await org.collection('invites').get()).size, 1, 'the link still works');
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

const outcomes = [];
const queue = Object.entries(scenarios).filter(([name]) => (process.env.E2E_ONLY || '').split('|').some(part => name.includes(part)));
const runScenario = ([name, scenario]) => opened.run([], async () => {
  try {
    const page = await scenario();
    await page.context().close();
    assert.deepEqual(page.crashes, [], 'no uncaught page errors');
    console.log(`  ok    ${name}`);
    return true;
  } catch (err) {
    await Promise.all(opened.getStore().map((page, i) => shot(page, `FAIL ${name.replace(/\W+/g, ' ').slice(0, 30)} ${i}`).catch(() => {})));
    console.log(`  FAIL  ${name}\n        ${String(err.message).split('\n').slice(0, 6).join('\n        ')}\n        ${(String(err.stack).match(/test-auth-e2e\.mjs:\d+/g) || []).slice(0, 2).join(' < ')}`);
    return false;
  }
});
await Promise.all(Array.from({ length: 4 }, async () => {
  while (queue.length) outcomes.push(await runScenario(queue.shift()));
}));
await browser.close();
mediaServer.close();
await Promise.all([live.server.close(), bare.server.close()]);
fs.rmdirSync(emptyEnvDir);
const passed = outcomes.filter(Boolean).length;
console.log(`${passed}/${outcomes.length} browser scenarios passed.`);
process.exit(passed === outcomes.length ? 0 : 1);
