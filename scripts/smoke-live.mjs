/* Live smoke test against the deployed Spark backend (rules + seeded demo tenant).
 *
 * Signs in with the demo accounts through Identity Toolkit and runs Firestore REST
 * requests with the user's ID token — these are evaluated by the deployed security
 * rules, unlike the OAuth-admin scripts (seed/inspect) which bypass rules.
 *
 * Run with: node scripts/smoke-live.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = Object.fromEntries(
  fs.readFileSync(path.join(root, '.env.local'), 'utf8')
    .split(/\r?\n/)
    .filter(line => line.includes('=') && !line.trim().startsWith('#'))
    .map(line => [line.slice(0, line.indexOf('=')).trim(), line.slice(line.indexOf('=') + 1).trim()])
);

const apiKey = env.VITE_FIREBASE_API_KEY;
const projectId = env.VITE_FIREBASE_PROJECT_ID || 'worksemble';
if (!apiKey) throw new Error('Missing VITE_FIREBASE_API_KEY in .env.local');

const PASSWORD = process.env.WORKSEMBLE_DEMO_PASSWORD || env.WORKSEMBLE_DEMO_PASSWORD;
if (!PASSWORD) throw new Error('Missing WORKSEMBLE_DEMO_PASSWORD in .env.local');
const ORG = 'org_northline';
const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
}

async function signIn(email) {
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Sign-in failed for ${email}: ${data?.error?.message || res.status}`);
  return { uid: data.localId, idToken: data.idToken, email };
}

async function rest(token, method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, ok: res.ok, data };
}

const getDoc = (token, docPath) => rest(token, 'GET', `${base}/${docPath}`);
const patchDoc = (token, docPath, fields) => rest(token, 'PATCH', `${base}/${docPath}`, { fields });
const runQuery = (token, structuredQuery) => rest(token, 'POST', `${base}:runQuery`, { structuredQuery });
const runOrgQuery = (token, orgId, structuredQuery) => rest(token, 'POST', `${base}/organizations/${orgId}:runQuery`, { structuredQuery });
const errorText = r => {
  const d = r.data;
  const msg = Array.isArray(d) ? (d.find(x => x.error)?.error?.message || JSON.stringify(d)) : (d?.error?.message || JSON.stringify(d) || '');
  return String(msg).split('\n')[0].slice(0, 240);
};

const fieldFilter = (fieldPath, op, value) => ({ fieldFilter: { field: { fieldPath }, op, value } });
const stringVal = v => ({ stringValue: v });

async function main() {
  console.log(`\nLive smoke test — project ${projectId}\n`);

  const marcus = await signIn('marcus.reed@northline.demo'); // employee, emp_2
  const alex = await signIn('alex.morgan@northline.demo');   // owner
  console.log(`Signed in: marcus.reed (employee/${marcus.uid.slice(0, 8)}…), alex.morgan (owner/${alex.uid.slice(0, 8)}…)`);

  let r = await getDoc(marcus.idToken, `organizations/${ORG}`);
  check('employee reads own organization', r.ok, `HTTP ${r.status}`);

  r = await getDoc(marcus.idToken, 'organizations/org_does_not_exist');
  check('employee cannot read another tenant', !r.ok, `HTTP ${r.status}`);

  r = await getDoc(marcus.idToken, `organizations/${ORG}/members/${marcus.uid}`);
  check('employee reads own membership', r.ok, `HTTP ${r.status}`);

  r = await getDoc(marcus.idToken, `organizations/${ORG}/members/${alex.uid}`);
  check('employee cannot read another member', !r.ok, `HTTP ${r.status}`);

  r = await runOrgQuery(alex.idToken, ORG, { from: [{ collectionId: 'members' }] });
  const memberRows = (r.data || []).filter(row => row.document);
  check('owner lists all members', r.ok && memberRows.length >= 7, `HTTP ${r.status}, ${memberRows.length} docs${r.ok ? '' : `: ${errorText(r)}`}`);

  r = await runOrgQuery(marcus.idToken, ORG, { from: [{ collectionId: 'members' }] });
  check('employee cannot list members', !r.ok, `HTTP ${r.status}`);

  r = await runOrgQuery(marcus.idToken, ORG, {
    from: [{ collectionId: 'trainings' }],
    where: { compositeFilter: { op: 'AND', filters: [
      fieldFilter('status', 'EQUAL', stringVal('published')),
      fieldFilter('assignedTo', 'ARRAY_CONTAINS', stringVal('emp_2'))
    ] } }
  });
  const assignedTrainings = (r.data || []).filter(row => row.document);
  check('employee constrained training query succeeds', r.ok && assignedTrainings.length > 0, `HTTP ${r.status}, ${assignedTrainings.length} docs${r.ok ? '' : `: ${errorText(r)}`}`);

  r = await runOrgQuery(marcus.idToken, ORG, {
    from: [{ collectionId: 'trainings' }],
    where: fieldFilter('status', 'EQUAL', stringVal('published'))
  });
  check('employee unconstrained training query is denied', !r.ok, `HTTP ${r.status}`);

  r = await runQuery(marcus.idToken, {
    from: [{ collectionId: 'members', allDescendants: true }],
    where: fieldFilter('uid', 'EQUAL', stringVal(marcus.uid))
  });
  const ownMemberships = (r.data || []).filter(row => row.document);
  check('employee collection-group membership lookup succeeds', r.ok && ownMemberships.length === 1, `HTTP ${r.status}, ${ownMemberships.length} docs${r.ok ? '' : `: ${errorText(r)}`}`);

  r = await runQuery(marcus.idToken, {
    from: [{ collectionId: 'members', allDescendants: true }],
    where: fieldFilter('uid', 'EQUAL', stringVal(alex.uid))
  });
  check('employee cannot look up someone else\'s memberships', !r.ok, `HTTP ${r.status}${r.ok ? '' : `: ${errorText(r)}`}`);

  r = await getDoc(marcus.idToken, `organizations/${ORG}/trainings/trn_2/grading/current`);
  check('employee cannot read private grading map', !r.ok, `HTTP ${r.status}`);

  r = await getDoc(marcus.idToken, `organizations/${ORG}/trainings/trn_2/answers/blk_1`);
  check('employee cannot read answer keys (any id)', !r.ok, `HTTP ${r.status}`);

  r = await getDoc(alex.idToken, `organizations/${ORG}/trainings/trn_2/grading/current`);
  check('owner may read grading map (404 means allowed-but-absent)', r.status === 404 || r.ok, `HTTP ${r.status}`);

  r = await getDoc(marcus.idToken, `organizations/${ORG}/hrPrivate/emp_1`);
  check('employee cannot read HR-private notes', !r.ok, `HTTP ${r.status}`);

  r = await getDoc(alex.idToken, `organizations/${ORG}/hrPrivate/emp_1`);
  check('owner reads HR-private notes', r.ok, `HTTP ${r.status}`);

  r = await patchDoc(marcus.idToken, `organizations/${ORG}/notifications/smoke_forbidden`, {
    title: stringVal('Smoke forbidden'),
    category: stringVal('Training'),
    detail: stringVal('should be denied'),
    route: stringVal('training'),
    visibleTo: stringVal('all'),
    createdAt: { timestampValue: new Date().toISOString() },
    createdBy: stringVal(marcus.uid)
  });
  check('employee cannot author notifications', !r.ok, `HTTP ${r.status}`);

  const failed = results.filter(x => !x.ok);
  console.log(`\n${results.length - failed.length}/${results.length} live smoke checks passed.`);
  if (failed.length) process.exitCode = 1;
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
