/* Checks who can upload and view training media, against the function's real code.
 *
 * Run with: npm run test:media   (no network: Firestore answers are faked and login keys are generated here)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, jwtVerify, SignJWT } from 'jose';
import { createHandler, firebaseTokenVerifier, signDeliveryPath, signUploadParams } from '../supabase/functions/media/core.ts';

const PROJECT = 'worksemble';
const [google, attacker] = await Promise.all([generateKeyPair('RS256'), generateKeyPair('RS256')]);
const now = Math.floor(Date.now() / 1000);
const login = (sub, { key = google.privateKey, aud = PROJECT, iss = `https://securetoken.google.com/${PROJECT}`, exp = now + 3600, authTime = now - 60 } = {}) =>
  new SignJWT({ auth_time: authTime }).setProtectedHeader({ alg: 'RS256' }).setSubject(sub).setAudience(aud).setIssuer(iss).setIssuedAt(now - 60).setExpirationTime(exp).sign(key);

const file = n => `worksemble/orgA/training/${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const text = value => ({ stringValue: value });
const member = (role, status = 'active') => ({ role: text(role), status: text(status) });
const docs = {
  'organizations/orgA/members/boss': member('manager'),
  'organizations/orgA/members/worker': member('employee'),
  'organizations/orgA/members/former': member('owner', 'disabled'),
  'organizations/orgB/members/rival': member('owner'),
  'organizations/orgA/trainings/safety': { blocks: { arrayValue: { values: [
    { mapValue: { fields: { id: text('b0') } } },
    { mapValue: { fields: { media: { mapValue: { fields: { publicId: text(file(1)) } } } } } }
  ] } } }
};
const fakeFirestore = async url => {
  const fields = docs[new URL(url).pathname.split('/documents/')[1]];
  return new Response(JSON.stringify(fields ? { fields } : {}), { status: fields ? 200 : 403 });
};
const config = {
  projectId: PROJECT, cloudName: 'demo', apiKey: 'key', apiSecret: 'top-secret', fetch: fakeFirestore,
  verifyToken: firebaseTokenVerifier((token, options) => jwtVerify(token, google.publicKey, options), PROJECT)
};
const handler = createHandler(config);
async function call(token, body, handle = handler) {
  const res = await handle(new Request('https://fn.test', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }));
  const raw = await res.text();
  assert.ok(!raw.includes('top-secret'), 'the secret is never returned');
  return { status: res.status, data: JSON.parse(raw) };
}
const upload = { action: 'upload', orgId: 'orgA', format: 'mp4', bytes: 5e6 };
const view = (publicId, extra = {}) => ({ action: 'view', orgId: 'orgA', trainingId: 'safety', items: [{ publicId, format: 'mp4' }], ...extra });

test('signatures match the examples in the Cloudinary documentation', async () => {
  assert.equal(await signDeliveryPath('c_fill,w_300,h_250/e_grayscale/sample-authenticated.png', 'abcd'), 's--iDy_JeBq--');
  assert.equal(await signUploadParams({ timestamp: '1315060510' }, 'abcd'), 'a21ad0f63beb4de2e5575204b79ab90bffb02c10');
});

test('only a genuine, current login for this project is accepted', async () => {
  const bad = await Promise.all([
    login('boss', { key: attacker.privateKey }), login('boss', { aud: 'other-project' }), login('boss', { iss: 'https://evil.test' }),
    login('boss', { exp: now - 600 }), login('boss', { authTime: now + 600 }), login(''), 'nonsense', ''
  ]);
  for (const token of bad) assert.equal((await call(token, upload)).status, 401);
});

test('managers get a private, single-use upload', async () => {
  const { status, data } = await call(await login('boss'), upload);
  assert.equal(status, 200);
  assert.equal(data.url, 'https://api.cloudinary.com/v1_1/demo/video/upload');
  const { api_key, signature, ...signed } = data.fields;
  assert.equal(api_key, 'key');
  assert.equal(signature, await signUploadParams(signed, 'top-secret'));
  assert.equal(signed.type, 'authenticated');
  assert.equal(signed.overwrite, 'false');
  assert.equal(signed.allowed_formats, 'mp4');
  assert.match(signed.public_id, /^worksemble\/orgA\/training\/[0-9a-f-]{36}$/);
});

test('employees, disabled members and other workspaces cannot upload', async () => {
  for (const uid of ['worker', 'former', 'rival', 'stranger']) assert.equal((await call(await login(uid), upload)).status, 403, uid);
});

test('unsupported, oversized and malformed uploads are refused', async () => {
  const token = await login('boss');
  for (const change of [{ format: 'exe' }, { format: 'svg' }, { format: 'constructor' }, { bytes: 101 * 1024 * 1024 }, { bytes: 0 }, { bytes: 'x' },
    { format: 'mov', bytes: 50 * 1024 * 1024 }, { orgId: '../orgB' }, { orgId: 'a/b' }, { action: 'delete' }]) {
    assert.equal((await call(token, { ...upload, ...change })).status, 400, JSON.stringify(change));
  }
});

test('employees can only open files used in a training they can read', async () => {
  const token = await login('worker');
  const ok = await call(token, view(file(1)));
  assert.equal(ok.data.urls[file(1)], `https://res.cloudinary.com/demo/video/authenticated/${await signDeliveryPath(`${file(1)}.mp4`, 'top-secret')}/${file(1)}.mp4`);
  assert.deepEqual((await call(token, view(file(2)))).data.urls, {}, 'a file the training does not use');
  assert.equal((await call(token, view(file(1), { trainingId: 'hidden' }))).status, 403);
  assert.equal((await call(token, view(file(1), { trainingId: '../members/boss' }))).status, 400);
});

test('managers can open their own files but never another workspace\'s', async () => {
  const token = await login('boss');
  assert.ok((await call(token, view(file(2), { trainingId: '' }))).data.urls[file(2)]);
  for (const other of [file(1).replace('orgA', 'orgB'), `${file(1)}/../../x`, 'sample']) assert.deepEqual((await call(token, view(other))).data.urls, {});
  assert.equal((await call(await login('rival'), view(file(1)))).status, 403);
});

test('without the storage keys it says so instead of failing oddly', async () => {
  assert.equal((await call(await login('boss'), upload, createHandler({ ...config, apiSecret: '' }))).status, 503);
});
