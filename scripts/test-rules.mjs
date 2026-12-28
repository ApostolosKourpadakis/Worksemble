/* Firestore Security Rules test suite — Spark (free plan) mode.
 * Run with: npm run test:rules
 *
 * The Spark rules move provisioning, notifications, activity entries and training
 * completion to signed-in clients, so this suite covers:
 *   - tenant isolation and the membership-document authorization model
 *   - organization creation + first-owner bootstrap
 *   - member management with escalation guards
 *   - verified-email invitation claims (employee record -> own membership)
 *   - employer-only HR/answer-key/grading data
 *   - rule-graded training completion (no Cloud Functions needed)
 *   - employer-authored notifications and self-only read markers
 *   - employee list-query constraints (rules are not filters)
 *   - collection-group discovery of memberships and pending invitations
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, collectionGroup, getDocs, query, where,
  serverTimestamp, writeBatch
} from 'firebase/firestore';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const projectId = process.env.GCLOUD_PROJECT || 'demo-worksemble-test';
const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const [host, portStr] = emulatorHost.split(':');

const testEnv = await initializeTestEnvironment({
  projectId,
  firestore: {
    host,
    port: Number(portStr || 8080),
    rules: readFileSync(path.join(root, 'firestore.rules'), 'utf8')
  }
});

/* ------------------------------------------------------------------ */
/* Fixtures (rules bypassed)                                           */
/* ------------------------------------------------------------------ */

await testEnv.clearFirestore();

await testEnv.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore();
  const batch = writeBatch(db);
  const now = new Date('2026-01-10T10:00:00.000Z');
  const put = (p, data) => batch.set(doc(db, p), data);

  put('organizations/org_a', {
    name: 'Org A', industry: 'Ops', timezone: 'UTC', language: 'English',
    departments: ['Operations', 'Retail'], teams: ['Hub', 'North'],
    settings: { kpiConfig: {} }, createdAt: now, updatedAt: now, createdBy: 'owner_uid'
  });
  put('organizations/org_b', {
    name: 'Org B', industry: 'Ops', timezone: 'UTC', language: 'English',
    departments: ['Operations'], teams: ['Hub'], settings: {}, createdAt: now, updatedAt: now, createdBy: 'owner_b_uid'
  });

  const member = (uid, email, role, employeeId, extra = {}) => put(`organizations/org_a/members/${uid}`, {
    uid, email, displayName: uid, role, employeeId, status: 'active', createdAt: now, updatedAt: now, createdBy: 'seed', ...extra
  });
  member('owner_uid', 'owner@a.test', 'owner', 'emp_owner');
  member('admin_uid', 'admin@a.test', 'admin', 'emp_admin');
  member('manager_uid', 'manager@a.test', 'manager', 'emp_mgr');
  member('emp_uid', 'emp@a.test', 'employee', 'emp_1');
  member('emp2_uid', 'emp2@a.test', 'employee', 'emp_2');
  member('nolink_uid', 'nolink@a.test', 'owner', null);
  member('disabled_uid', 'disabled@a.test', 'employee', 'emp_2', { status: 'disabled' });
  member('temp_uid', 'temp@a.test', 'employee', 'emp_temp');
  member('temp2_uid', 'temp2@a.test', 'employee', 'emp_temp2');
  member('temp_admin_uid', 'temp.admin@a.test', 'admin', 'emp_temp_admin');
  put('organizations/org_b/members/owner_b_uid', {
    uid: 'owner_b_uid', email: 'owner@b.test', displayName: 'Owner B', role: 'owner',
    employeeId: 'emp_b', status: 'active', createdAt: now, updatedAt: now, createdBy: 'seed'
  });

  const emp = (id, org = 'org_a', extra = {}) => put(`organizations/${org}/employees/${id}`, {
    id, name: `Employee ${id}`, initials: 'EE', title: 'Associate', department: 'Operations', team: 'Hub',
    email: `${id}@a.test`, phone: '', location: 'HQ', roleLevel: 'Employee', status: 'Active',
    joined: '2025-01-01', authUid: null, ...extra
  });
  emp('emp_1', 'org_a', { authUid: 'emp_uid' });
  emp('emp_2', 'org_a', { department: 'Retail', team: 'North', authUid: 'emp2_uid' });
  emp('emp_owner', 'org_a', { authUid: 'owner_uid' });
  emp('emp_admin', 'org_a', { authUid: 'admin_uid' });
  emp('emp_mgr', 'org_a', { authUid: 'manager_uid' });
  emp('emp_temp', 'org_a', { authUid: 'temp_uid' });
  emp('emp_temp2', 'org_a', { authUid: 'temp2_uid' });
  emp('emp_temp_admin', 'org_a', { authUid: 'temp_admin_uid' });
  emp('emp_b', 'org_b', { authUid: 'owner_b_uid' });
  emp('emp_invite', 'org_a', { email: 'invitee@a.test', status: 'Invited', invitedRole: 'employee', inviteStatus: 'pending' });
  emp('emp_invite_mgr', 'org_a', { email: 'manager.invite@a.test', status: 'Invited', invitedRole: 'manager', inviteStatus: 'pending' });
  emp('emp_invite3', 'org_a', { email: 'other@a.test', status: 'Invited', invitedRole: 'employee', inviteStatus: 'pending' });
  emp('emp_invite4', 'org_a', { email: 'invitee4@a.test', status: 'Invited', invitedRole: 'employee', inviteStatus: 'accepted' });
  emp('emp_invite5', 'org_a', { email: 'invitee5@a.test', status: 'Invited', invitedRole: 'employee', inviteStatus: 'pending' });

  put('organizations/org_a/hrPrivate/emp_1', { compensationNote: 'secret band', updatedAt: now });
  put('organizations/org_a/growth/emp_1', { skills: [{ name: 'Ops', level: 50 }], goals: [], milestones: [], feedback: [], updatedAt: now });
  put('organizations/org_a/growth/emp_2', { skills: [], goals: [], milestones: [], feedback: [], updatedAt: now });

  /* Trainings: public docs never contain correctIndex. */
  put('organizations/org_a/trainings/trn_pub', {
    title: 'Published Assigned', description: 'd', category: 'Onboarding', department: 'All Departments', durationMin: 10,
    status: 'published', assignedTo: ['emp_1'], updatedAt: '2026-01-01',
    blocks: [
      { id: 'blk_q', type: 'quiz', title: 'Check', question: 'Pick B', options: ['A', 'B', 'C'] },
      { id: 'blk_t', type: 'text', title: 'Read', body: 'Hello' }
    ]
  });
  put('organizations/org_a/trainings/trn_pub/answers/blk_q', { correctIndex: 1 });
  put('organizations/org_a/trainings/trn_pub/grading/current', { answers: { blk_q: 1 }, checks: {}, updatedAt: now });

  put('organizations/org_a/trainings/trn_checks', {
    title: 'Checks & Quiz', description: 'd', category: 'Onboarding', department: 'All Departments', durationMin: 10,
    status: 'published', assignedTo: ['emp_1'], updatedAt: '2026-01-01',
    blocks: [
      { id: 'blk_c', type: 'checklist', title: 'List', items: ['One', 'Two', 'Three'] },
      { id: 'blk_a', type: 'ack', title: 'Sign', body: 'I agree' },
      { id: 'blk_q2', type: 'quiz', title: 'Check', question: 'Pick C', options: ['A', 'B', 'C'] }
    ]
  });
  put('organizations/org_a/trainings/trn_checks/answers/blk_q2', { correctIndex: 2 });
  put('organizations/org_a/trainings/trn_checks/grading/current', {
    answers: { blk_q2: 2 },
    checks: { blk_c_0: true, blk_c_1: true, blk_c_2: true, ack_blk_a: true },
    updatedAt: now
  });

  put('organizations/org_a/trainings/trn_exercises', {
    title: 'Exercises', description: 'd', category: 'Onboarding', department: 'All Departments', durationMin: 10,
    status: 'published', assignedTo: ['emp_1'], updatedAt: '2026-01-01', blocks: []
  });
  put('organizations/org_a/trainings/trn_exercises/grading/current', {
    answers: { multi: [0, 2], match: [0, 1], order: [0, 1, 2], typed: 'fire exit' }, checks: {}, updatedAt: now
  });

  put('organizations/org_a/trainings/trn_paths', {
    title: 'Paths', description: 'd', category: 'Onboarding', department: 'All Departments', durationMin: 10,
    status: 'published', assignedTo: ['emp_1'], updatedAt: '2026-01-01', blocks: []
  });
  put('organizations/org_a/trainings/trn_paths/grading/current', {
    answers: { q: 1, m: [0, 2] }, checks: { why_0: true }, updatedAt: now,
    parts: [
      { ways: [{ answers: { q: 1 }, checks: {} }, { answers: { q: 0 }, checks: { why_0: true } }] },
      ...Array.from({ length: 11 }, (_, i) => ({ ways: Array.from({ length: 8 }, (__, n) => ({ answers: { [`if${i}`]: n, m: [0, 2] }, checks: { [`s${i}${n}_0`]: true } })) }))
    ]
  });

  put('organizations/org_a/trainings/trn_other', {
    title: 'Published Other', description: 'd', category: 'Onboarding', department: 'All Departments', durationMin: 10,
    status: 'published', assignedTo: ['emp_2'], blocks: [], updatedAt: '2026-01-01'
  });
  put('organizations/org_a/trainings/trn_draft', {
    title: 'Draft Assigned', description: 'd', category: 'Onboarding', department: 'All Departments', durationMin: 10,
    status: 'draft', assignedTo: ['emp_1'], blocks: [], updatedAt: '2026-01-01'
  });
  put('organizations/org_a/trainings/trn_all', {
    title: 'Published All', description: 'd', category: 'Onboarding', department: 'All Departments', durationMin: 10,
    status: 'published', assignedTo: ['all'], blocks: [], updatedAt: '2026-01-01'
  });

  put('organizations/org_a/templates/tpl_1', { title: 'Template 1', industry: 'Cross-Industry', type: 'Onboarding', durationMin: 10, summary: 's', blocks: [] });

  put('organizations/org_a/trainingProgress/emp_1', { completedCount: 1, totalAssigned: 2, pct: 50, updatedAt: now });
  put('organizations/org_a/trainingProgress/emp_1/modules/trn_seed_done', {
    completed: true, score: 100, completedAt: '2026-01-05', checkedBlocks: {}, quizDraft: {}, startedAt: '2026-01-04', updatedAt: now
  });
  put('organizations/org_a/trainingProgress/emp_2', { completedCount: 0, totalAssigned: 1, pct: 0, updatedAt: now });
  put('organizations/org_a/trainingProgress/emp_2/modules/trn_seed_done', {
    completed: true, score: 100, completedAt: '2026-01-05', checkedBlocks: {}, quizDraft: {}, startedAt: '2026-01-04', updatedAt: now
  });

  const space = (id, access, accessValue = null) => put(`organizations/org_a/spaces/${id}`, {
    name: id, description: 'd', access, accessValue, createdBy: 'owner_uid', createdAt: now
  });
  space('spc_all', 'all');
  space('spc_ops', 'department', 'Operations');
  space('spc_retail', 'department', 'Retail');
  space('spc_team', 'team', 'Hub');
  space('spc_team_north', 'team', 'North');
  space('spc_leads', 'leads');
  put('organizations/org_a/spaces/spc_all/announcements/ann_all', { title: 'Hello', body: 'World', author: 'Owner', authorUid: 'owner_uid', date: '2026-01-01', createdAt: now });
  put('organizations/org_a/spaces/spc_ops/announcements/ann_ops', { title: 'Ops', body: 'News', author: 'Owner', authorUid: 'owner_uid', date: '2026-01-01', createdAt: now });
  put('organizations/org_a/spaces/spc_retail/announcements/ann_retail', { title: 'Retail', body: 'Secret', author: 'Owner', authorUid: 'owner_uid', date: '2026-01-01', createdAt: now });
  put('organizations/org_a/spaces/spc_all/notes/note_owner', { title: 'Owner note', body: 'b', author: 'Owner', authorUid: 'owner_uid', createdAt: now, updatedAt: now });

  const channel = (id, isOrgWide, memberEmployeeIds) => put(`organizations/org_a/channels/${id}`, {
    name: id, kind: 'Team Channel', topic: 't', isOrgWide, memberEmployeeIds, createdBy: 'owner_uid', createdAt: now
  });
  channel('ch_all', true, []);
  channel('ch_members', false, ['emp_1']);
  channel('ch_other', false, ['emp_2']);
  put('organizations/org_a/channels/ch_members/messages/msg_1', {
    senderUid: 'owner_uid', senderEmployeeId: 'emp_owner', senderName: 'Owner', senderRole: 'Admin', text: 'hi', attachment: null, createdAt: now
  });
  put('organizations/org_a/channels/ch_other/messages/msg_2', {
    senderUid: 'emp2_uid', senderEmployeeId: 'emp_2', senderName: 'Emp 2', senderRole: 'Employee', text: 'secret', attachment: null, createdAt: now
  });

  put('organizations/org_a/events/evt_1', { title: 'Sync', type: 'meeting', date: '2026-01-15', start: '10:00', end: '11:00', participants: ['emp_1'] });
  put('organizations/org_a/tasks/tsk_1', { title: 'Task 1', description: 'd', assigneeId: 'emp_1', team: 'Hub', priority: 'high', status: 'todo', deadline: '2026-01-20', createdAt: '2026-01-10' });
  put('organizations/org_a/tasks/tsk_2', { title: 'Task 2', description: 'd', assigneeId: 'emp_2', team: 'North', priority: 'normal', status: 'todo', deadline: '2026-01-20', createdAt: '2026-01-10' });

  put('organizations/org_a/notifications/ntf_all', { category: 'Training', title: 'All', detail: 'd', route: 'training', targetId: null, visibleTo: 'all', createdAt: now, createdBy: 'seed' });
  put('organizations/org_a/notifications/ntf_emp1', { category: 'Tasks', title: 'Mine', detail: 'd', route: 'workload', targetId: 'tsk_1', visibleTo: 'employee', recipientEmployeeId: 'emp_1', createdAt: now, createdBy: 'seed' });
  put('organizations/org_a/notifications/ntf_emp2', { category: 'Tasks', title: 'Theirs', detail: 'd', route: 'workload', targetId: 'tsk_2', visibleTo: 'employee', recipientEmployeeId: 'emp_2', createdAt: now, createdBy: 'seed' });
  put('organizations/org_a/notifications/ntf_employer', { category: 'Approvals', title: 'Boss', detail: 'd', route: 'training', targetId: null, visibleTo: 'employer', createdAt: now, createdBy: 'seed' });

  put('organizations/org_a/activityLog/act_1', { empId: 'emp_1', type: 'task', text: 'Did a thing', date: '2026-01-10', actorUid: 'manager_uid', createdAt: now });
  put('organizations/org_a/activityLog/act_2', { empId: 'emp_2', type: 'task', text: 'Other thing', date: '2026-01-10', actorUid: 'manager_uid', createdAt: now });
  put('organizations/org_a/invites/inv_1', { email: 'someone@a.test', role: 'employee', createdAt: now });

  put('users/emp_uid', { email: 'emp@a.test', displayName: 'Emp', memberships: [], createdAt: now });
  put('users/other_uid', { email: 'other@a.test', displayName: 'Other', memberships: [], createdAt: now });

  await batch.commit();
});

/* ------------------------------------------------------------------ */
/* Harness                                                             */
/* ------------------------------------------------------------------ */

const db = (name, token = {}) => testEnv.authenticatedContext(name, { email: `${name}@test.local`, email_verified: true, ...token }).firestore();
const anon = () => testEnv.unauthenticatedContext().firestore();
const orgA = p => `organizations/org_a/${p}`;
const orgB = p => `organizations/org_b/${p}`;

const newOrg = (createdBy, overrides = {}) => ({
  name: 'New Org', industry: 'Testing', timezone: 'UTC', language: 'English (EN)',
  departments: ['Operations'], teams: ['General'],
  settings: { kpiConfig: {}, notifPrefs: {} },
  createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy, ...overrides
});
const newMember = (uid, email, role, employeeId, createdBy = uid) => ({
  uid, email, displayName: uid, role, employeeId, status: 'active',
  createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy
});
const newEmployee = (id, overrides = {}) => ({
  id, name: `Employee ${id}`, initials: 'NE', title: 'Associate', department: 'Operations', team: 'Hub',
  email: `${id}@a.test`, phone: '', location: 'HQ', roleLevel: 'Employee', status: 'Active', joined: '2026-01-01',
  ...overrides
});
const newTraining = (id, overrides = {}) => ({
  title: `Training ${id}`, description: 'd', category: 'Onboarding', department: 'All Departments',
  durationMin: 10, status: 'draft', assignedTo: ['emp_1'], blocks: [], updatedAt: serverTimestamp(), ...overrides
});
const draftProgress = (overrides = {}) => ({
  completed: false, score: null, completedAt: null, checkedBlocks: {}, quizDraft: {},
  startedAt: '2026-01-10', ...overrides
});
const completion = (overrides = {}) => ({
  completed: true, score: 100, completedAt: '2026-01-10', completedAtTs: serverTimestamp(),
  checkedBlocks: {}, quizDraft: {}, startedAt: '2026-01-10', ...overrides
});

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ok  ${name}`);
  } catch (err) {
    results.push({ name, ok: false, err });
    console.log(`FAIL  ${name}\n      ${String(err?.message || err).split('\n')[0]}`);
  }
}

/* ------------------------------------------------------------------ */
/* Tests                                                               */
/* ------------------------------------------------------------------ */

console.log('\nAuth + tenant isolation');
await test('unauthenticated cannot read org, employees or trainings', async () => {
  const d = anon();
  await assertFails(getDoc(doc(d, 'organizations/org_a')));
  await assertFails(getDoc(doc(d, orgA('employees/emp_1'))));
  await assertFails(getDoc(doc(d, orgA('trainings/trn_pub'))));
});
await test('employee reads own org but not another tenant', async () => {
  const d = db('emp_uid');
  await assertSucceeds(getDoc(doc(d, 'organizations/org_a')));
  await assertFails(getDoc(doc(d, 'organizations/org_b')));
  await assertFails(getDoc(doc(d, orgB('employees/emp_b'))));
});
await test('other tenant owner cannot read org A data', async () => {
  const d = db('owner_b_uid');
  await assertFails(getDoc(doc(d, 'organizations/org_a')));
  await assertFails(getDoc(doc(d, orgA('employees/emp_1'))));
  await assertFails(getDoc(doc(d, orgA('trainings/trn_pub'))));
  await assertFails(getDoc(doc(d, orgA('tasks/tsk_1'))));
});
await test('disabled member has no access', async () => {
  const d = db('disabled_uid');
  await assertFails(getDoc(doc(d, 'organizations/org_a')));
  await assertFails(getDoc(doc(d, orgA('employees/emp_1'))));
});
await test('employee can read the employee directory', async () => {
  await assertSucceeds(getDoc(doc(db('emp_uid'), orgA('employees/emp_2'))));
});
await test('owner without employeeId field still works (map.get fallback)', async () => {
  const d = db('nolink_uid');
  await assertSucceeds(getDoc(doc(d, 'organizations/org_a')));
  await assertSucceeds(getDoc(doc(d, orgA('employees/emp_1'))));
  await assertSucceeds(getDoc(doc(d, orgA('trainings/trn_draft'))));
  await assertSucceeds(getDoc(doc(d, orgA('hrPrivate/emp_1'))));
  await assertSucceeds(getDoc(doc(d, orgA('trainings/trn_all'))));
});

console.log('\nOrganization creation (Spark mode)');
await test('a signed-in user creates an organization they own', async () => {
  const d = db('newbie_uid');
  await assertFails(setDoc(doc(d, 'organizations/org_bad1'), newOrg('someone_else')));
  await assertFails(setDoc(doc(d, 'organizations/org_bad2'), newOrg('newbie_uid', { name: 'x' })));
  await assertFails(setDoc(doc(d, 'organizations/org_bad3'), newOrg('newbie_uid', { departments: [] })));
  await assertFails(setDoc(doc(d, 'organizations/org_bad4'), newOrg('newbie_uid', { settings: 'nope' })));
  await assertSucceeds(setDoc(doc(d, 'organizations/org_new'), newOrg('newbie_uid')));
});
await test('the creator can read the new org before any membership exists', async () => {
  await assertSucceeds(getDoc(doc(db('newbie_uid'), 'organizations/org_new')));
  await assertFails(getDoc(doc(db('emp_uid'), 'organizations/org_new')));
});
await test('the creator bootstraps their own owner membership', async () => {
  const d = db('newbie_uid');
  await assertSucceeds(setDoc(doc(d, 'organizations/org_new/members/newbie_uid'), newMember('newbie_uid', 'newbie@test.local', 'owner', null)));
});
await test('nobody else can bootstrap an owner membership', async () => {
  const d = db('emp_uid');
  await assertFails(setDoc(doc(d, 'organizations/org_new/members/evil_uid'), newMember('evil_uid', 'evil@test.local', 'owner', null)));
  await assertFails(setDoc(doc(d, orgA('members/evil_uid')), newMember('evil_uid', 'evil@test.local', 'owner', null)));
});
await test('anonymous users cannot create organizations', async () => {
  await assertFails(setDoc(doc(anon(), 'organizations/org_anon'), newOrg('newbie_uid')));
});
await test('organization profile fields (accountType, teamSize) are validated on create', async () => {
  const d = db('newbie_uid');
  await assertFails(setDoc(doc(d, 'organizations/org_bad6'), newOrg('newbie_uid', { accountType: 'alien' })));
  await assertFails(setDoc(doc(d, 'organizations/org_bad7'), newOrg('newbie_uid', { teamSize: 12 })));
  await assertSucceeds(setDoc(doc(d, 'organizations/org_profile_ok'), newOrg('newbie_uid', { accountType: 'organization', teamSize: '11-50 people' })));
});
const newProfile = (uid, username, overrides = {}) => ({
  email: `${uid}@test.local`, username, usernameLower: username.toLowerCase(),
  firstName: 'New', lastName: 'User', displayName: 'New User', birthDate: '1990-05-20',
  accountType: 'individual', createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...overrides
});
const claim = (d, uid, username, overrides = {}) => {
  const batch = writeBatch(d);
  batch.set(doc(d, `users/${uid}`), newProfile(uid, username, overrides));
  batch.set(doc(d, `usernames/${username.toLowerCase()}`), { createdAt: serverTimestamp() });
  return batch.commit();
};
const signupBatch = (d, uid, orgId, { employeeId = `emp_${uid}`, username = uid } = {}) => {
  const email = `${uid}@test.local`;
  const batch = writeBatch(d);
  batch.set(doc(d, `users/${uid}`), newProfile(uid, username, {
    accountType: 'organization', field: '', teamSize: '', roleTitle: 'Owner', organizationName: 'Signup Studio',
    memberships: [{ orgId, orgName: 'Signup Studio', role: 'owner', employeeId: `emp_${uid}`, status: 'active' }]
  }));
  batch.set(doc(d, `usernames/${username.toLowerCase()}`), { createdAt: serverTimestamp() });
  batch.set(doc(d, `organizations/${orgId}`), newOrg(uid, { name: 'Signup Studio', accountType: 'organization', teamSize: '' }));
  batch.set(doc(d, `organizations/${orgId}/members/${uid}`), newMember(uid, email, 'owner', `emp_${uid}`));
  batch.set(doc(d, `organizations/${orgId}/employees/${employeeId}`), newEmployee(employeeId, { email, roleLevel: 'Owner' }));
  return batch.commit();
};
await test('signup writes profile, username, org, membership and directory record atomically', async () => {
  const d = db('signup_uid');
  await assertSucceeds(signupBatch(d, 'signup_uid', 'org_signup'));
  await assertSucceeds(getDoc(doc(d, 'organizations/org_signup')));
  await assertSucceeds(getDoc(doc(d, 'organizations/org_signup/employees/emp_signup_uid')));
});
await test('a signup with a taken username writes nothing at all', async () => {
  const d = db('late_uid');
  await assertFails(signupBatch(d, 'late_uid', 'org_late', { username: 'Signup_UID' }));
  const profile = await getDoc(doc(d, 'users/late_uid'));
  if (profile.exists()) throw new Error('A rejected signup left a profile behind');
});
await test('the founding directory record is limited to new organizations and the owner', async () => {
  await assertFails(signupBatch(db('mallory_uid'), 'mallory_uid', 'org_mallory', { employeeId: 'emp_someone_else' }));
  await assertFails(setDoc(doc(db('mallory_uid'), orgA('employees/emp_mallory')), newEmployee('emp_mallory')));
});

console.log('\nOrganization updates');
await test('owner and admin can update whitelisted organization fields', async () => {
  await assertSucceeds(updateDoc(doc(db('owner_uid'), 'organizations/org_a'), { name: 'Org A Renamed', updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(db('admin_uid'), 'organizations/org_a'), { industry: 'Retail', updatedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(db('admin_uid'), 'organizations/org_a'), { teamSize: '51-200 people', updatedAt: serverTimestamp() }));
});
await test('organization accountType is immutable after creation', async () => {
  await assertFails(updateDoc(doc(db('admin_uid'), 'organizations/org_a'), { accountType: 'individual', updatedAt: serverTimestamp() }));
});
await test('employees and managers cannot update the organization doc', async () => {
  await assertFails(updateDoc(doc(db('emp_uid'), 'organizations/org_a'), { name: 'Hacked', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db('manager_uid'), 'organizations/org_a'), { name: 'Hacked', updatedAt: serverTimestamp() }));
});
await test('organization updates cannot touch ownership or timestamps outside the whitelist', async () => {
  await assertFails(updateDoc(doc(db('owner_uid'), 'organizations/org_a'), { createdBy: 'emp_uid', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db('owner_uid'), 'organizations/org_a'), { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
});
await test('organization list is denied', async () => {
  await assertFails(getDocs(collection(db('owner_uid'), 'organizations')));
});

console.log('\nMember management');
await test('owners accept managers/employees/admins who asked; admins accept only manager/employee', async () => {
  await testEnv.withSecurityRulesDisabled(async ctx => {
    for (const [uid, email] of [['added_mgr_uid', 'added.mgr@a.test'], ['added_admin_uid', 'added.admin@a.test'], ['added_emp_uid', 'added.emp@a.test'], ['added_admin2_uid', 'added.admin2@a.test'], ['added_owner_uid', 'added.owner@a.test'], ['added_by_mgr_uid', 'm@a.test'], ['added_by_emp_uid', 'e@a.test']]) {
      await setDoc(doc(ctx.firestore(), orgA(`joinRequests/${uid}`)), { uid, email, displayName: uid, code: 'x', createdAt: new Date() });
    }
  });
  // Nobody is added to a workspace without asking.
  await assertFails(setDoc(doc(db('owner_uid'), orgA('members/stranger_uid')), newMember('stranger_uid', 's@a.test', 'employee', 'emp_s', 'owner_uid')));
  const owner = db('owner_uid');
  await assertSucceeds(setDoc(doc(owner, orgA('members/added_mgr_uid')), newMember('added_mgr_uid', 'added.mgr@a.test', 'manager', 'emp_added_mgr', 'owner_uid')));
  await assertSucceeds(setDoc(doc(owner, orgA('members/added_admin_uid')), newMember('added_admin_uid', 'added.admin@a.test', 'admin', 'emp_added_admin', 'owner_uid')));
  const admin = db('admin_uid');
  await assertSucceeds(setDoc(doc(admin, orgA('members/added_emp_uid')), newMember('added_emp_uid', 'added.emp@a.test', 'employee', 'emp_added_emp', 'admin_uid')));
  await assertFails(setDoc(doc(admin, orgA('members/added_admin2_uid')), newMember('added_admin2_uid', 'added.admin2@a.test', 'admin', 'emp_added_admin2', 'admin_uid')));
  await assertFails(setDoc(doc(admin, orgA('members/added_owner_uid')), newMember('added_owner_uid', 'added.owner@a.test', 'owner', 'emp_added_owner', 'admin_uid')));
});
await test('managers and employees cannot add members', async () => {
  await assertFails(setDoc(doc(db('manager_uid'), orgA('members/added_by_mgr_uid')), newMember('added_by_mgr_uid', 'm@a.test', 'employee', 'emp_x', 'manager_uid')));
  await assertFails(setDoc(doc(db('emp_uid'), orgA('members/added_by_emp_uid')), newMember('added_by_emp_uid', 'e@a.test', 'employee', 'emp_y', 'emp_uid')));
});
await test('membership get is self-or-employer; list is employer-only', async () => {
  await assertSucceeds(getDoc(doc(db('emp_uid'), orgA('members/emp_uid'))));
  await assertFails(getDoc(doc(db('emp_uid'), orgA('members/emp2_uid'))));
  await assertSucceeds(getDoc(doc(db('manager_uid'), orgA('members/emp2_uid'))));
  await assertSucceeds(getDocs(collection(db('manager_uid'), orgA('members'))));
  await assertFails(getDocs(collection(db('emp_uid'), orgA('members'))));
});
await test('owners change roles; admins cannot touch owners or grant admin', async () => {
  const owner = db('owner_uid');
  await assertSucceeds(updateDoc(doc(owner, orgA('members/temp_uid')), { role: 'manager', updatedAt: serverTimestamp() }));
  const admin = db('admin_uid');
  await assertSucceeds(updateDoc(doc(admin, orgA('members/temp_uid')), { role: 'employee', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(admin, orgA('members/owner_uid')), { role: 'employee', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(admin, orgA('members/admin_uid')), { role: 'owner', updatedAt: serverTimestamp() }));
});
await test('nobody can change their own role; managers cannot change members', async () => {
  await assertFails(updateDoc(doc(db('owner_uid'), orgA('members/owner_uid')), { role: 'employee', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db('manager_uid'), orgA('members/temp_uid')), { role: 'employee', updatedAt: serverTimestamp() }));
});
await test('owners delete anyone else; admins delete only manager/employee; self-delete denied', async () => {
  await assertSucceeds(deleteDoc(doc(db('owner_uid'), orgA('members/temp2_uid'))));
  await assertSucceeds(deleteDoc(doc(db('admin_uid'), orgA('members/temp_uid'))));
  await assertSucceeds(deleteDoc(doc(db('owner_uid'), orgA('members/temp_admin_uid'))));
  await assertFails(deleteDoc(doc(db('owner_uid'), orgA('members/owner_uid'))));
  await assertSucceeds(deleteDoc(doc(db('admin_uid'), orgA('members/added_mgr_uid'))));
  await assertFails(deleteDoc(doc(db('admin_uid'), orgA('members/added_admin_uid'))));
});

console.log('\nJoining with a code');
const day = 24 * 60 * 60 * 1000;
const PERSON = 'AAAABBBBCCCC';
const TEAM = 'DDDDEEEEFFFF';
const invite = (uid, more = {}) => ({ kind: 'person', orgName: 'Org A Renamed', role: 'employee', employeeId: 'emp_free', name: 'Free', createdBy: uid, createdAt: serverTimestamp(), expiresAt: new Date(Date.now() + 14 * day), ...more });
const makeInvite = (uid, code, more, org = orgA) => {
  const d = db(uid);
  const batch = writeBatch(d);
  batch.set(doc(d, org(`invites/${code}`)), invite(uid, more));
  batch.set(doc(d, `inviteCodes/${code}`), { orgId: org('x').split('/')[1] });
  return batch.commit();
};
/** What the app writes when someone uses a personal code. */
const useCode = (uid, email, code, { role = 'employee', employeeId = 'emp_free', keep = false, employee = {}, member = {} } = {}) => {
  const d = db(uid, { email, email_verified: false });
  const batch = writeBatch(d);
  batch.set(doc(d, orgA(`members/${uid}`)), { ...newMember(uid, email, role, employeeId), inviteCode: code, ...member });
  batch.update(doc(d, orgA(`employees/${employeeId}`)), { authUid: uid, email, status: 'Active', updatedAt: serverTimestamp(), ...employee });
  if (!keep) {
    batch.delete(doc(d, orgA(`invites/${code}`)));
    batch.delete(doc(d, `inviteCodes/${code}`));
  }
  return batch.commit();
};
await test('only owners and admins make codes, for unconnected people, for a limited time', async () => {
  await testEnv.withSecurityRulesDisabled(async ctx => {
    for (const id of ['emp_free', 'emp_free2']) await setDoc(doc(ctx.firestore(), orgA(`employees/${id}`)), { ...newEmployee(id), status: 'Onboarding' });
  });
  await assertFails(makeInvite('manager_uid', PERSON));
  await assertFails(makeInvite('emp_uid', PERSON));
  await assertFails(makeInvite('owner_b_uid', PERSON));
  await assertFails(makeInvite('admin_uid', 'SHORT'));
  await assertFails(makeInvite('admin_uid', PERSON, { role: 'admin' }));
  await assertFails(makeInvite('admin_uid', PERSON, { employeeId: 'emp_1' }));
  await assertFails(makeInvite('admin_uid', PERSON, { orgName: 'Some Bank' }));
  await assertFails(makeInvite('admin_uid', PERSON, { expiresAt: new Date(Date.now() + 60 * day) }));
  await assertFails(makeInvite('admin_uid', TEAM, { kind: 'team', employeeId: null, role: 'manager' }));
  await assertFails(setDoc(doc(db('admin_uid'), `inviteCodes/${PERSON}`), { orgId: 'org_a' }));
  await assertSucceeds(makeInvite('admin_uid', PERSON));
  await assertSucceeds(makeInvite('admin_uid', TEAM, { kind: 'team', employeeId: null, name: '' }));
});
await test('codes can be looked up one at a time, never listed by outsiders', async () => {
  await assertSucceeds(getDoc(doc(anon(), `inviteCodes/${PERSON}`)));
  await assertSucceeds(getDoc(doc(anon(), orgA(`invites/${PERSON}`))));
  await assertFails(getDocs(collection(db('join_uid'), 'inviteCodes')));
  await assertFails(getDocs(collection(db('emp_uid'), orgA('invites'))));
  await assertFails(getDocs(collection(db('manager_uid'), orgA('invites'))));
  await assertSucceeds(getDocs(collection(db('admin_uid'), orgA('invites'))));
});
await test('a personal code gives exactly its role and record, once', async () => {
  await assertFails(useCode('join_uid', 'join@x.test', PERSON, { role: 'manager' }));
  await assertFails(useCode('join_uid', 'join@x.test', PERSON, { role: 'owner' }));
  await assertFails(useCode('join_uid', 'join@x.test', PERSON, { employeeId: 'emp_free2' }));
  await assertFails(useCode('join_uid', 'join@x.test', PERSON, { employeeId: 'emp_2' }));
  await assertFails(useCode('join_uid', 'join@x.test', PERSON, { keep: true }));
  await assertFails(useCode('join_uid', 'join@x.test', PERSON, { employee: { name: 'Boss' } }));
  await assertFails(useCode('join_uid', 'join@x.test', PERSON, { member: { email: 'ceo@a.test' } }));
  await assertFails(useCode('join_uid', 'join@x.test', TEAM));
  await assertFails(useCode('join_uid', 'join@x.test', 'ZZZZZZZZZZZZ', { keep: true }));
  await assertFails(useCode('disabled_uid', 'disabled@a.test', PERSON));
  await assertFails(updateDoc(doc(db('join_uid'), orgA('employees/emp_free')), { authUid: 'join_uid', email: 'join_uid@a.test', status: 'Active', updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(db('join_uid'), orgA(`invites/${PERSON}`))));
  await assertFails(deleteDoc(doc(db('join_uid'), `inviteCodes/${PERSON}`)));
  await assertSucceeds(useCode('join_uid', 'join@x.test', PERSON));
  await assertSucceeds(getDoc(doc(db('join_uid'), orgA('employees/emp_1'))));
  await assertFails(useCode('late_uid', 'late@x.test', PERSON));
});
await test('an expired code does not work', async () => {
  await testEnv.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), orgA('invites/GGGGHHHHJJJJ')), { ...invite('admin_uid', { employeeId: 'emp_free2' }), expiresAt: new Date(Date.now() - day) });
    await setDoc(doc(ctx.firestore(), 'inviteCodes/GGGGHHHHJJJJ'), { orgId: 'org_a' });
  });
  await assertFails(useCode('late_uid', 'late@x.test', 'GGGGHHHHJJJJ', { employeeId: 'emp_free2' }));
});
await test('the team code only lets people ask; an admin accepts', async () => {
  const d = db('asker_uid', { email: 'asker@x.test', email_verified: false });
  const ask = (more = {}) => setDoc(doc(d, orgA('joinRequests/asker_uid')), { uid: 'asker_uid', email: 'asker@x.test', displayName: 'Asker', code: TEAM, createdAt: serverTimestamp(), ...more });
  await assertFails(ask({ code: 'ZZZZZZZZZZZZ' }));
  await assertFails(ask({ email: 'ceo@a.test' }));
  await assertFails(setDoc(doc(db('emp_uid'), orgA('joinRequests/emp_uid')), { uid: 'emp_uid', email: 'emp_uid@a.test', displayName: 'E', code: TEAM, createdAt: serverTimestamp() }));
  await assertSucceeds(ask());
  await assertFails(getDoc(doc(d, orgA('employees/emp_1'))));
  await assertFails(getDocs(collection(db('manager_uid'), orgA('joinRequests'))));
  await assertFails(setDoc(doc(d, orgA('members/asker_uid')), newMember('asker_uid', 'asker@x.test', 'employee', 'emp_free2')));
  const accept = (uid, employeeId, authUid = 'asker_uid') => {
    const a = db(uid);
    const batch = writeBatch(a);
    batch.set(doc(a, orgA('members/asker_uid')), newMember('asker_uid', 'asker@x.test', 'employee', employeeId, uid));
    batch.set(doc(a, orgA(`employees/${employeeId}`)), newEmployee(employeeId, { authUid, email: 'asker@x.test' }));
    batch.delete(doc(a, orgA('joinRequests/asker_uid')));
    return batch.commit();
  };
  await assertFails(accept('manager_uid', 'emp_asker'));
  await assertFails(accept('admin_uid', 'emp_asker', 'someone_else'));
  await assertSucceeds(accept('admin_uid', 'emp_asker'));
  await assertSucceeds(getDoc(doc(d, orgA('employees/emp_1'))));
});
await test('an open workspace link gives a new, plain employee record and nothing more', async () => {
  const OPEN = 'KKKKLLLLMMMM';
  await assertFails(makeInvite('manager_uid', OPEN, { kind: 'team', employeeId: null, name: '', auto: true }));
  await assertFails(makeInvite('admin_uid', OPEN, { kind: 'team', employeeId: null, name: '', auto: true, role: 'manager' }));
  await assertFails(makeInvite('admin_uid', OPEN, { employeeId: 'emp_free2', auto: true }));
  await assertSucceeds(makeInvite('admin_uid', OPEN, { kind: 'team', employeeId: null, name: '', auto: true }));
  const enter = (uid, code, { member = {}, employee = {}, employeeId = `emp_${uid}`, alone = '' } = {}) => {
    const email = `${uid}@x.test`;
    const d = db(uid, { email, email_verified: false });
    const batch = writeBatch(d);
    if (alone !== 'employee') batch.set(doc(d, orgA(`members/${uid}`)), { ...newMember(uid, email, 'employee', employeeId), inviteCode: code, ...member });
    if (alone !== 'member') {
      batch.set(doc(d, orgA(`employees/${employeeId}`)), { id: employeeId, name: 'New', initials: 'N', avatarTone: 'blue', title: '', department: 'Unassigned', team: '', phone: '', location: '',
        roleLevel: 'Employee', status: 'Active', joined: '2026-01-01', email, authUid: uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...employee });
    }
    return batch.commit();
  };
  await assertFails(enter('link_uid', TEAM));                                        // this code only lets people ask
  await assertFails(enter('link_uid', 'ZZZZZZZZZZZZ'));
  await assertFails(enter('link_uid', OPEN, { member: { role: 'manager' } }));
  await assertFails(enter('link_uid', OPEN, { member: { email: 'ceo@a.test' } }));
  await assertFails(enter('link_uid', OPEN, { employee: { department: 'Operations' } }));
  await assertFails(enter('link_uid', OPEN, { employee: { team: 'Hub' } }));
  await assertFails(enter('link_uid', OPEN, { employee: { roleLevel: 'Manager' } }));
  await assertFails(enter('link_uid', OPEN, { employee: { authUid: 'someone' } }));
  await assertFails(enter('link_uid', OPEN, { employeeId: 'emp_free2' }));           // not someone else's record
  await assertFails(enter('link_uid', OPEN, { alone: 'member' }));
  await assertFails(enter('link_uid', OPEN, { alone: 'employee' }));
  await assertFails(enter('disabled_uid', OPEN));
  await assertSucceeds(enter('link_uid', OPEN));
  await assertSucceeds(enter('link2_uid', OPEN));                                    // the link stays open
  await assertFails(deleteDoc(doc(db('link_uid'), orgA(`invites/${OPEN}`))));
  await testEnv.withSecurityRulesDisabled(ctx => updateDoc(doc(ctx.firestore(), orgA(`invites/${OPEN}`)), { expiresAt: new Date(Date.now() - day) }));
  await assertFails(enter('link3_uid', OPEN));
});
await test('employees tell only colleagues in the same chat that they were mentioned', async () => {
  await testEnv.withSecurityRulesDisabled(async ctx => {
    const at = { name: 'c', isOrgWide: false, createdAt: new Date() };
    await setDoc(doc(ctx.firestore(), orgA('channels/chan_mention')), { ...at, memberEmployeeIds: ['emp_1', 'emp_2'] });
    await setDoc(doc(ctx.firestore(), orgA('channels/chan_other')), { ...at, memberEmployeeIds: ['emp_2'] });
  });
  const tell = (more = {}, uid = 'emp_uid') => setDoc(doc(collection(db(uid), orgA('notifications'))), { category: 'Mention', title: 'Mention: E mentioned F', detail: 'Hi', route: 'chatroom', targetId: 'chan_mention',
    visibleTo: 'employee', recipientEmployeeId: 'emp_2', createdAt: serverTimestamp(), createdBy: uid, ...more });
  await assertSucceeds(tell());
  await assertFails(tell({ category: 'Tasks' }));
  await assertFails(tell({ route: 'workload' }));
  await assertFails(tell({ visibleTo: 'all' }));
  await assertFails(tell({ recipientEmployeeId: 'emp_free2' }));
  await assertFails(tell({ targetId: 'chan_other' }));
  await assertFails(tell({ targetId: null }));
  await assertFails(tell({ createdBy: 'owner_uid' }));
  await assertFails(tell({}, 'stranger_uid'));
});
await test('people can cancel their own request, not those of others', async () => {
  const d = db('asker2_uid', { email: 'asker2@x.test' });
  await assertSucceeds(setDoc(doc(d, orgA('joinRequests/asker2_uid')), { uid: 'asker2_uid', email: 'asker2@x.test', displayName: 'A', code: TEAM, createdAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(db('asker_uid'), orgA('joinRequests/asker2_uid'))));
  await assertSucceeds(deleteDoc(doc(d, orgA('joinRequests/asker2_uid'))));
});

console.log('\nInvitations (verified email claims a pending employee record)');
await test('a verified invitee links authUid and creates their own membership', async () => {
  const d = db('invitee_uid', { email: 'invitee@a.test' });
  await assertSucceeds(updateDoc(doc(d, orgA('employees/emp_invite')), { authUid: 'invitee_uid', updatedAt: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(d, orgA('members/invitee_uid')), newMember('invitee_uid', 'invitee@a.test', 'employee', 'emp_invite')));
  await assertSucceeds(getDoc(doc(d, 'organizations/org_a')));
});
await test('unverified email cannot claim an invitation', async () => {
  const d = db('invitee_mgr_uid', { email: 'manager.invite@a.test', email_verified: false });
  await assertFails(updateDoc(doc(d, orgA('employees/emp_invite_mgr')), { authUid: 'invitee_mgr_uid', updatedAt: serverTimestamp() }));
});
await test('a verified invitee cannot claim a role other than the invited one', async () => {
  const d = db('invitee_mgr_uid', { email: 'manager.invite@a.test' });
  await assertSucceeds(updateDoc(doc(d, orgA('employees/emp_invite_mgr')), { authUid: 'invitee_mgr_uid', updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(d, orgA('members/invitee_mgr_uid')), newMember('invitee_mgr_uid', 'manager.invite@a.test', 'employee', 'emp_invite_mgr')));
});
await test('email mismatch and already-accepted invitations are rejected', async () => {
  const mismatch = db('invitee3_uid', { email: 'other3@a.test' });
  await assertFails(updateDoc(doc(mismatch, orgA('employees/emp_invite3')), { authUid: 'invitee3_uid', updatedAt: serverTimestamp() }));
  const accepted = db('invitee4_uid', { email: 'invitee4@a.test' });
  await assertFails(updateDoc(doc(accepted, orgA('employees/emp_invite4')), { authUid: 'invitee4_uid', updatedAt: serverTimestamp() }));
  const linked = db('invitee_uid', { email: 'emp2@a.test' });
  await assertFails(updateDoc(doc(linked, orgA('employees/emp_2')), { authUid: 'invitee_uid', updatedAt: serverTimestamp() }));
});

console.log('\nEmployees directory');
await test('admins create employees; managers/employees cannot', async () => {
  await assertSucceeds(setDoc(doc(db('admin_uid'), orgA('employees/emp_created')), newEmployee('emp_created', {
    status: 'Invited', invitedRole: 'employee', inviteStatus: 'pending', email: 'created@a.test'
  })));
  await assertFails(setDoc(doc(db('manager_uid'), orgA('employees/emp_by_mgr')), newEmployee('emp_by_mgr')));
  await assertFails(setDoc(doc(db('emp_uid'), orgA('employees/emp_by_emp')), newEmployee('emp_by_emp')));
});
await test('managers edit profile fields but not email, authUid or invite fields', async () => {
  const d = db('manager_uid');
  await assertSucceeds(updateDoc(doc(d, orgA('employees/emp_2')), { title: 'Senior Associate', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(d, orgA('employees/emp_2')), { email: 'hijack@a.test', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(d, orgA('employees/emp_2')), { authUid: 'manager_uid', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(d, orgA('employees/emp_2')), { invitedRole: 'manager', updatedAt: serverTimestamp() }));
});
await test('employees update only their own phone/location/avatarTone', async () => {
  const d = db('emp_uid');
  await assertSucceeds(updateDoc(doc(d, orgA('employees/emp_1')), { phone: '+30 210 0000000', location: 'Athens', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(d, orgA('employees/emp_1')), { department: 'Retail', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(d, orgA('employees/emp_2')), { phone: 'x', updatedAt: serverTimestamp() }));
});
await test('employee deletion is admin-only', async () => {
  await assertFails(deleteDoc(doc(db('manager_uid'), orgA('employees/emp_2'))));
  await assertSucceeds(deleteDoc(doc(db('admin_uid'), orgA('employees/emp_created'))));
});

console.log('\nHR-private records + growth');
await test('hrPrivate is owner/admin only', async () => {
  await assertSucceeds(getDoc(doc(db('admin_uid'), orgA('hrPrivate/emp_1'))));
  await assertSucceeds(setDoc(doc(db('owner_uid'), orgA('hrPrivate/emp_1')), { compensationNote: 'band 3', updatedAt: serverTimestamp() }));
  await assertFails(getDoc(doc(db('manager_uid'), orgA('hrPrivate/emp_1'))));
  await assertFails(getDoc(doc(db('emp_uid'), orgA('hrPrivate/emp_1'))));
});
await test('growth is employer-written and self/employer readable; delete denied', async () => {
  await assertSucceeds(setDoc(doc(db('manager_uid'), orgA('growth/emp_1')), { skills: [{ name: 'Ops', level: 60 }], goals: [], milestones: [], feedback: [], updatedAt: serverTimestamp() }));
  await assertSucceeds(getDoc(doc(db('emp_uid'), orgA('growth/emp_1'))));
  await assertFails(getDoc(doc(db('emp_uid'), orgA('growth/emp_2'))));
  await assertFails(setDoc(doc(db('emp_uid'), orgA('growth/emp_1')), { skills: [], goals: [], milestones: [], feedback: [], updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(db('manager_uid'), orgA('growth/emp_1'))));
});

console.log('\nTrainings, answer keys and templates');
await test('employers read drafts; employees only see published modules assigned to them', async () => {
  await assertSucceeds(getDoc(doc(db('manager_uid'), orgA('trainings/trn_draft'))));
  const d = db('emp_uid');
  await assertSucceeds(getDoc(doc(d, orgA('trainings/trn_pub'))));
  await assertSucceeds(getDoc(doc(d, orgA('trainings/trn_all'))));
  await assertFails(getDoc(doc(d, orgA('trainings/trn_draft'))));
  await assertFails(getDoc(doc(d, orgA('trainings/trn_other'))));
});
await test('employee training list queries must carry assignment constraints', async () => {
  const d = db('emp_uid');
  await assertSucceeds(getDocs(query(collection(d, orgA('trainings')), where('status', '==', 'published'), where('assignedTo', 'array-contains', 'emp_1'))));
  await assertSucceeds(getDocs(query(collection(d, orgA('trainings')), where('status', '==', 'published'), where('assignedTo', 'array-contains', 'all'))));
  await assertFails(getDocs(query(collection(d, orgA('trainings')), where('status', '==', 'published'))));
});
await test('trainings are employer-written and admin-deleted', async () => {
  const mgr = db('manager_uid');
  await assertSucceeds(setDoc(doc(mgr, orgA('trainings/trn_new')), newTraining('trn_new')));
  await assertSucceeds(updateDoc(doc(mgr, orgA('trainings/trn_new')), { title: 'Training trn_new v2', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db('emp_uid'), orgA('trainings/trn_new')), { title: 'Hacked', updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(mgr, orgA('trainings/trn_new'))));
  await assertSucceeds(deleteDoc(doc(db('admin_uid'), orgA('trainings/trn_new'))));
});
await test('exercise answers (lists and text) must match the private answer key', async () => {
  const path = doc(db('emp_uid'), orgA('trainingProgress/emp_1/modules/trn_exercises'));
  const right = { multi: [0, 2], match: [0, 1], order: [0, 1, 2], typed: 'fire exit' };
  for (const wrong of [{ multi: [0] }, { match: [1, 0] }, { order: [0, 2, 1] }, { typed: 'exit' }, { typed: ['fire exit'] }]) {
    await assertFails(setDoc(path, completion({ quizDraft: { ...right, ...wrong } })));
  }
  await assertFails(setDoc(path, completion({ quizDraft: { multi: [0, 2] } })));
  await assertSucceeds(setDoc(path, draftProgress({ quizDraft: { multi: [1], match: [-1, 1], typed: 'ex' } })));
  await assertSucceeds(setDoc(path, completion({ quizDraft: right })));
});

await test('with paths, one complete valid path is needed, and paths cannot be mixed', async () => {
  const path = doc(db('emp_uid'), orgA('trainingProgress/emp_1/modules/trn_paths'));
  const rest = Array.from({ length: 11 }, (_, i) => ({ answers: { m: [0, 2], [`if${i}`]: 7 }, checks: { [`s${i}7_0`]: true } }));
  const done = (parts, more = {}) => setDoc(path, completion({ parts, ...more }));
  const first = { answers: { q: 0 }, checks: { why_0: true } };
  await assertFails(done([{ answers: { q: 0 }, checks: {} }, ...rest]));
  await assertFails(done([{ answers: { q: 1 }, checks: { why_0: true } }, ...rest]));
  await assertFails(done([first, ...rest.slice(1)]));
  await assertFails(done([first, ...rest, first]));
  await assertFails(done([...rest, first]));
  await assertFails(done([first, ...rest.slice(0, 10), { answers: { m: [0, 2], if10: 7 }, checks: { s106_0: true } }]));
  await assertFails(done([]));
  await assertFails(done([first, ...rest], { quizDraft: { q: 0 } }));
  await assertFails(setDoc(path, completion({ quizDraft: { q: 0 }, checkedBlocks: { why_0: true } })));
  await assertFails(setDoc(path, draftProgress({ parts: [first] })));
  await assertSucceeds(done([first, ...rest]));
  await assertFails(setDoc(doc(db('emp_uid'), orgA('trainingProgress/emp_1/modules/trn_exercises')), completion({ parts: [first] })));
});

await test('answer keys and grading maps are employer-only', async () => {
  await assertSucceeds(getDoc(doc(db('manager_uid'), orgA('trainings/trn_pub/answers/blk_q'))));
  await assertSucceeds(getDoc(doc(db('manager_uid'), orgA('trainings/trn_pub/grading/current'))));
  await assertFails(getDoc(doc(db('emp_uid'), orgA('trainings/trn_pub/answers/blk_q'))));
  await assertFails(getDoc(doc(db('emp_uid'), orgA('trainings/trn_pub/grading/current'))));
});
await test('templates are employer-only', async () => {
  await assertSucceeds(getDoc(doc(db('manager_uid'), orgA('templates/tpl_1'))));
  await assertFails(getDoc(doc(db('emp_uid'), orgA('templates/tpl_1'))));
});

console.log('\nTraining progress (rule-graded completion)');
await test('progress reads are self-or-employer; summary writes are denied', async () => {
  const d = db('emp_uid');
  await assertSucceeds(getDoc(doc(d, orgA('trainingProgress/emp_1'))));
  await assertFails(getDoc(doc(d, orgA('trainingProgress/emp_2'))));
  await assertSucceeds(getDoc(doc(db('manager_uid'), orgA('trainingProgress/emp_2'))));
  await assertFails(setDoc(doc(d, orgA('trainingProgress/emp_1')), { completedCount: 99, totalAssigned: 99, pct: 100, updatedAt: serverTimestamp() }));
});
await test('employees can create and edit their own drafts', async () => {
  const d = db('emp_uid');
  await assertSucceeds(setDoc(doc(d, orgA('trainingProgress/emp_1/modules/trn_pub')), draftProgress()));
  await assertSucceeds(updateDoc(doc(d, orgA('trainingProgress/emp_1/modules/trn_pub')), { quizDraft: { blk_q: 1 }, updatedAt: serverTimestamp() }));
});
await test('completion with the correct private grading succeeds', async () => {
  const d = db('emp_uid');
  await assertSucceeds(updateDoc(doc(d, orgA('trainingProgress/emp_1/modules/trn_pub')), completion({ quizDraft: { blk_q: 1 } })));
});
await test('completed progress is immutable to clients and cannot be deleted', async () => {
  const d = db('emp_uid');
  await assertFails(updateDoc(doc(d, orgA('trainingProgress/emp_1/modules/trn_pub')), { score: 100, updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(d, orgA('trainingProgress/emp_1/modules/trn_pub'))));
});
await test('wrong quiz answers and missing checklist/ack items fail completion', async () => {
  const d = db('emp_uid');
  await assertFails(setDoc(doc(d, orgA('trainingProgress/emp_1/modules/trn_checks')), completion({
    quizDraft: { blk_q2: 0 },
    checkedBlocks: { blk_c_0: true, blk_c_1: true, blk_c_2: true, ack_blk_a: true }
  })));
  await assertFails(setDoc(doc(d, orgA('trainingProgress/emp_1/modules/trn_checks')), completion({ quizDraft: { blk_q2: 2 }, checkedBlocks: {} })));
  await assertSucceeds(setDoc(doc(d, orgA('trainingProgress/emp_1/modules/trn_checks')), completion({
    quizDraft: { blk_q2: 2 },
    checkedBlocks: { blk_c_0: true, blk_c_1: true, blk_c_2: true, ack_blk_a: true }
  })));
});
await test('draft, unassigned and other-tenant modules cannot be completed', async () => {
  const d = db('emp_uid');
  await assertFails(setDoc(doc(d, orgA('trainingProgress/emp_1/modules/trn_draft')), completion()));
  await assertFails(setDoc(doc(d, orgA('trainingProgress/emp_1/modules/trn_other')), completion()));
  await assertSucceeds(setDoc(doc(d, orgA('trainingProgress/emp_1/modules/trn_all')), completion()));
});
await test('employees cannot read or write another employee\'s modules', async () => {
  const d = db('emp_uid');
  await assertFails(getDoc(doc(d, orgA('trainingProgress/emp_2/modules/trn_seed_done'))));
  await assertSucceeds(getDoc(doc(db('manager_uid'), orgA('trainingProgress/emp_2/modules/trn_seed_done'))));
  await assertFails(setDoc(doc(d, orgA('trainingProgress/emp_2/modules/trn_all')), completion()));
});

console.log('\nActivity log');
await test('employers append entries for anyone; employees only self-log training/task/goal', async () => {
  await assertSucceeds(setDoc(doc(db('manager_uid'), orgA('activityLog/act_mgr')), {
    empId: 'emp_2', type: 'feedback', text: 'Coaching note', date: '2026-01-10', actorUid: 'manager_uid', createdAt: serverTimestamp()
  }));
  await assertSucceeds(setDoc(doc(db('emp_uid'), orgA('activityLog/act_self')), {
    empId: 'emp_1', type: 'training', text: 'Completed a module', date: '2026-01-10', actorUid: 'emp_uid', createdAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(db('emp_uid'), orgA('activityLog/act_other')), {
    empId: 'emp_2', type: 'task', text: 'Not mine', date: '2026-01-10', actorUid: 'emp_uid', createdAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(db('emp_uid'), orgA('activityLog/act_feedback')), {
    empId: 'emp_1', type: 'feedback', text: 'Self feedback', date: '2026-01-10', actorUid: 'emp_uid', createdAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(db('emp_uid'), orgA('activityLog/act_badtime')), {
    empId: 'emp_1', type: 'task', text: 'Backdated', date: '2026-01-10', actorUid: 'emp_uid', createdAt: new Date('2026-01-01T00:00:00Z')
  }));
});
await test('activity entries are immutable', async () => {
  await assertFails(updateDoc(doc(db('manager_uid'), orgA('activityLog/act_mgr')), { text: 'edited' }));
  await assertFails(deleteDoc(doc(db('manager_uid'), orgA('activityLog/act_mgr'))));
});
await test('activity reads are self-or-employer with constrained employee queries', async () => {
  const d = db('emp_uid');
  await assertSucceeds(getDocs(query(collection(d, orgA('activityLog')), where('empId', '==', 'emp_1'))));
  await assertFails(getDocs(query(collection(d, orgA('activityLog')), where('empId', '==', 'emp_2'))));
  await assertSucceeds(getDocs(collection(db('manager_uid'), orgA('activityLog'))));
});

console.log('\nSpaces');
await test('space visibility follows access/accessValue', async () => {
  const d = db('emp_uid');
  await assertSucceeds(getDoc(doc(d, orgA('spaces/spc_all'))));
  await assertSucceeds(getDoc(doc(d, orgA('spaces/spc_ops'))));
  await assertSucceeds(getDoc(doc(d, orgA('spaces/spc_team'))));
  await assertFails(getDoc(doc(d, orgA('spaces/spc_retail'))));
  await assertFails(getDoc(doc(d, orgA('spaces/spc_team_north'))));
  await assertFails(getDoc(doc(d, orgA('spaces/spc_leads'))));
  await assertSucceeds(getDoc(doc(db('manager_uid'), orgA('spaces/spc_leads'))));
});
await test('space list queries must match the access rules', async () => {
  const d = db('emp_uid');
  await assertSucceeds(getDocs(query(collection(d, orgA('spaces')), where('access', '==', 'all'))));
  await assertSucceeds(getDocs(query(collection(d, orgA('spaces')), where('access', '==', 'department'), where('accessValue', '==', 'Operations'))));
  await assertFails(getDocs(query(collection(d, orgA('spaces')), where('access', '==', 'department'), where('accessValue', '==', 'Retail'))));
  await assertSucceeds(getDocs(query(collection(d, orgA('spaces')), where('access', '==', 'team'), where('accessValue', '==', 'Hub'))));
  await assertFails(getDocs(query(collection(d, orgA('spaces')), where('access', '==', 'team'), where('accessValue', '==', 'North'))));
});
await test('space creation is employer-only and deletion is admin-only', async () => {
  await assertFails(setDoc(doc(db('emp_uid'), orgA('spaces/spc_emp')), { name: 'Emp', description: 'd', access: 'all', createdBy: 'emp_uid', createdAt: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(db('manager_uid'), orgA('spaces/spc_new')), { name: 'New', description: 'd', access: 'all', createdBy: 'manager_uid', createdAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(db('manager_uid'), orgA('spaces/spc_new'))));
  await assertSucceeds(deleteDoc(doc(db('admin_uid'), orgA('spaces/spc_new'))));
});
await test('announcements inherit space access; employers author, admins delete', async () => {
  const d = db('emp_uid');
  await assertSucceeds(getDoc(doc(d, orgA('spaces/spc_all/announcements/ann_all'))));
  await assertFails(getDoc(doc(d, orgA('spaces/spc_retail/announcements/ann_retail'))));
  await assertSucceeds(getDoc(doc(db('manager_uid'), orgA('spaces/spc_retail/announcements/ann_retail'))));
  await assertSucceeds(setDoc(doc(db('manager_uid'), orgA('spaces/spc_all/announcements/ann_new')), {
    title: 'New', body: 'Body', author: 'Manager', authorUid: 'manager_uid', date: '2026-01-10', createdAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(d, orgA('spaces/spc_all/announcements/ann_emp')), {
    title: 'Emp', body: 'Body', author: 'Emp', authorUid: 'emp_uid', date: '2026-01-10', createdAt: serverTimestamp()
  }));
  await assertFails(deleteDoc(doc(d, orgA('spaces/spc_all/announcements/ann_new'))));
  await assertSucceeds(deleteDoc(doc(db('admin_uid'), orgA('spaces/spc_all/announcements/ann_new'))));
});
await test('notes are writable by space members but only the author (or admin) can edit/delete', async () => {
  const d = db('emp_uid');
  await assertSucceeds(setDoc(doc(d, orgA('spaces/spc_all/notes/note_emp')), {
    title: 'My note', body: 'Body', author: 'Emp', authorUid: 'emp_uid', createdAt: serverTimestamp()
  }));
  await assertSucceeds(updateDoc(doc(d, orgA('spaces/spc_all/notes/note_emp')), { title: 'Updated', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(d, orgA('spaces/spc_all/notes/note_owner')), { title: 'Hijack', updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(d, orgA('spaces/spc_all/notes/note_owner'))));
  await assertSucceeds(deleteDoc(doc(db('admin_uid'), orgA('spaces/spc_all/notes/note_owner'))));
  await assertSucceeds(deleteDoc(doc(d, orgA('spaces/spc_all/notes/note_emp'))));
});

console.log('\nChat channels');
await test('channel visibility follows isOrgWide / memberEmployeeIds', async () => {
  const d = db('emp_uid');
  await assertSucceeds(getDoc(doc(d, orgA('channels/ch_all'))));
  await assertSucceeds(getDoc(doc(d, orgA('channels/ch_members'))));
  await assertFails(getDoc(doc(d, orgA('channels/ch_other'))));
  await assertSucceeds(getDoc(doc(db('manager_uid'), orgA('channels/ch_other'))));
});
await test('channel list queries must match visibility', async () => {
  const d = db('emp_uid');
  await assertSucceeds(getDocs(query(collection(d, orgA('channels')), where('isOrgWide', '==', true))));
  await assertSucceeds(getDocs(query(collection(d, orgA('channels')), where('memberEmployeeIds', 'array-contains', 'emp_1'))));
  await assertFails(getDocs(query(collection(d, orgA('channels')), where('memberEmployeeIds', 'array-contains', 'emp_2'))));
});
await test('messages are readable only through accessible channels', async () => {
  const d = db('emp_uid');
  await assertSucceeds(getDoc(doc(d, orgA('channels/ch_members/messages/msg_1'))));
  await assertFails(getDoc(doc(d, orgA('channels/ch_other/messages/msg_2'))));
});
await test('messages must be sent as the signed-in user and their own employee link', async () => {
  const d = db('emp_uid');
  const msg = (overrides = {}) => ({
    senderUid: 'emp_uid', senderEmployeeId: 'emp_1', senderName: 'Emp', senderRole: 'Employee',
    text: 'Hello', attachment: null, createdAt: serverTimestamp(), ...overrides
  });
  await assertSucceeds(setDoc(doc(d, orgA('channels/ch_all/messages/msg_emp')), msg()));
  await assertFails(setDoc(doc(d, orgA('channels/ch_all/messages/msg_spoof')), msg({ senderEmployeeId: 'emp_2' })));
  await assertFails(setDoc(doc(d, orgA('channels/ch_all/messages/msg_nolink')), msg({ senderEmployeeId: null })));
  await assertSucceeds(setDoc(doc(db('manager_uid'), orgA('channels/ch_all/messages/msg_mgr')), {
    senderUid: 'manager_uid', senderEmployeeId: null, senderName: 'Manager', senderRole: 'Manager',
    text: 'Hello', attachment: null, createdAt: serverTimestamp()
  }));
});
await test('messages are immutable; authors and admins can delete', async () => {
  await assertFails(updateDoc(doc(db('emp_uid'), orgA('channels/ch_members/messages/msg_1')), { text: 'edited' }));
  await assertFails(deleteDoc(doc(db('emp_uid'), orgA('channels/ch_members/messages/msg_1'))));
  await assertSucceeds(deleteDoc(doc(db('emp_uid'), orgA('channels/ch_all/messages/msg_emp'))));
  await assertSucceeds(deleteDoc(doc(db('admin_uid'), orgA('channels/ch_other/messages/msg_2'))));
});
await test('channel creation is employer-only and deletion is admin-only', async () => {
  await assertFails(setDoc(doc(db('emp_uid'), orgA('channels/ch_emp')), { name: 'emp', kind: 'Team Channel', topic: 't', isOrgWide: true, memberEmployeeIds: [], createdBy: 'emp_uid', createdAt: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(db('manager_uid'), orgA('channels/ch_new')), { name: 'new', kind: 'Team Channel', topic: 't', isOrgWide: true, memberEmployeeIds: [], createdBy: 'manager_uid', createdAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(db('manager_uid'), orgA('channels/ch_new'))));
  await assertSucceeds(deleteDoc(doc(db('admin_uid'), orgA('channels/ch_new'))));
});

console.log('\nEvents');
await test('members read events; employers write; end must be after start', async () => {
  await assertSucceeds(getDoc(doc(db('emp_uid'), orgA('events/evt_1'))));
  await assertFails(setDoc(doc(db('emp_uid'), orgA('events/evt_emp')), { title: 'Emp', type: 'meeting', date: '2026-01-20', start: '10:00', end: '11:00', participants: ['emp_1'] }));
  await assertSucceeds(setDoc(doc(db('manager_uid'), orgA('events/evt_new')), { title: 'New', type: 'meeting', date: '2026-01-20', start: '10:00', end: '11:00', participants: ['emp_1'] }));
  await assertFails(setDoc(doc(db('manager_uid'), orgA('events/evt_bad')), { title: 'Bad', type: 'meeting', date: '2026-01-20', start: '11:00', end: '11:00', participants: ['emp_1'] }));
  await assertFails(deleteDoc(doc(db('manager_uid'), orgA('events/evt_new'))));
  await assertSucceeds(deleteDoc(doc(db('admin_uid'), orgA('events/evt_new'))));
});

console.log('\nTasks / workload');
await test('task reads are employer-or-assignee with constrained queries', async () => {
  const d = db('emp_uid');
  await assertSucceeds(getDoc(doc(d, orgA('tasks/tsk_1'))));
  await assertFails(getDoc(doc(d, orgA('tasks/tsk_2'))));
  await assertSucceeds(getDocs(query(collection(d, orgA('tasks')), where('assigneeId', '==', 'emp_1'))));
  await assertFails(getDocs(query(collection(d, orgA('tasks')), where('assigneeId', '==', 'emp_2'))));
});
await test('assignees may only change status/completedAt/updatedAt on their own task', async () => {
  const d = db('emp_uid');
  await assertSucceeds(updateDoc(doc(d, orgA('tasks/tsk_1')), { status: 'done', completedAt: '2026-01-10', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(d, orgA('tasks/tsk_1')), { title: 'Hijacked', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(d, orgA('tasks/tsk_2')), { status: 'done', completedAt: '2026-01-10', updatedAt: serverTimestamp() }));
});
await test('employers create tasks; only admins delete', async () => {
  await assertSucceeds(setDoc(doc(db('manager_uid'), orgA('tasks/tsk_new')), { title: 'New', description: 'd', assigneeId: 'emp_1', team: 'Hub', priority: 'normal', status: 'todo', deadline: '2026-01-31' }));
  await assertFails(setDoc(doc(db('emp_uid'), orgA('tasks/tsk_emp')), { title: 'Emp', description: 'd', assigneeId: 'emp_1', team: 'Hub', priority: 'normal', status: 'todo', deadline: '2026-01-31' }));
  await assertFails(deleteDoc(doc(db('manager_uid'), orgA('tasks/tsk_new'))));
  await assertSucceeds(deleteDoc(doc(db('admin_uid'), orgA('tasks/tsk_new'))));
});

console.log('\nNotifications + read markers');
await test('notifications are employer-authored; employees cannot create', async () => {
  await assertSucceeds(setDoc(doc(db('manager_uid'), orgA('notifications/ntf_new')), {
    category: 'Training', title: 'New', detail: 'd', route: 'training', visibleTo: 'all', createdAt: serverTimestamp(), createdBy: 'manager_uid'
  }));
  await assertFails(setDoc(doc(db('emp_uid'), orgA('notifications/ntf_emp')), {
    category: 'Training', title: 'Fake', detail: 'd', route: 'training', visibleTo: 'all', createdAt: serverTimestamp(), createdBy: 'emp_uid'
  }));
});
await test('employee visibility is all or their own targeted notifications', async () => {
  const d = db('emp_uid');
  await assertSucceeds(getDoc(doc(d, orgA('notifications/ntf_all'))));
  await assertSucceeds(getDoc(doc(d, orgA('notifications/ntf_emp1'))));
  await assertFails(getDoc(doc(d, orgA('notifications/ntf_emp2'))));
  await assertFails(getDoc(doc(d, orgA('notifications/ntf_employer'))));
});
await test('notification list queries must match visibility', async () => {
  const d = db('emp_uid');
  await assertSucceeds(getDocs(query(collection(d, orgA('notifications')), where('visibleTo', '==', 'all'))));
  await assertSucceeds(getDocs(query(collection(d, orgA('notifications')), where('visibleTo', '==', 'employee'), where('recipientEmployeeId', '==', 'emp_1'))));
  await assertFails(getDocs(query(collection(d, orgA('notifications')), where('visibleTo', '==', 'employee'), where('recipientEmployeeId', '==', 'emp_2'))));
  await assertFails(getDocs(query(collection(d, orgA('notifications')), where('visibleTo', '==', 'employer'))));
});
await test('read markers are self-only and use the server timestamp', async () => {
  const d = db('emp_uid');
  await assertSucceeds(setDoc(doc(d, orgA('notifications/ntf_all/reads/emp_uid')), { readAt: serverTimestamp() }));
  await assertFails(setDoc(doc(d, orgA('notifications/ntf_all/reads/emp2_uid')), { readAt: serverTimestamp() }));
  await assertFails(setDoc(doc(d, orgA('notifications/ntf_emp1/reads/emp_uid')), { readAt: new Date('2026-01-01T00:00:00Z') }));
  await assertSucceeds(getDoc(doc(d, orgA('notifications/ntf_all/reads/emp_uid'))));
  await assertSucceeds(getDoc(doc(db('manager_uid'), orgA('notifications/ntf_all/reads/emp_uid'))));
});

console.log('\nInvites + users');
await test('invites cannot be listed by staff or changed by anyone', async () => {
  await assertSucceeds(getDoc(doc(db('admin_uid'), orgA('invites/inv_1'))));
  await assertFails(getDocs(collection(db('manager_uid'), orgA('invites'))));
  await assertFails(getDocs(collection(db('emp_uid'), orgA('invites'))));
  await assertFails(updateDoc(doc(db('admin_uid'), orgA('invites/inv_1')), { role: 'owner' }));
});
await test('user profiles are self-only and cannot be listed', async () => {
  const d = db('emp_uid');
  await assertSucceeds(getDoc(doc(d, 'users/emp_uid')));
  await assertFails(getDoc(doc(d, 'users/other_uid')));
  await assertFails(getDocs(collection(d, 'users')));
});
await test('users update profile fields and cannot change email, accountType or add roles', async () => {
  const d = db('emp_uid');
  await assertSucceeds(updateDoc(doc(d, 'users/emp_uid'), {
    displayName: 'Employee One', field: 'Operations', teamSize: '11-50 people',
    roleTitle: 'Coordinator', updatedAt: serverTimestamp()
  }));
  await assertSucceeds(updateDoc(doc(d, 'users/emp_uid'), { gender: '', city: 'Athens', interests: ['Hiking'], updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(d, 'users/emp_uid'), { birthDate: '', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(d, 'users/emp_uid'), { skills: 'not a list', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(d, 'users/emp_uid'), { email: 'new@a.test', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(d, 'users/emp_uid'), { accountType: 'individual', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(d, 'users/emp_uid'), { role: 'admin', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(d, 'users/emp_uid'), { memberships: Array.from({ length: 11 }, (_, i) => ({ orgId: `o${i}` })), updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(d, 'users/other_uid'), { displayName: 'Hijack', updatedAt: serverTimestamp() }));
});
await test('users create their own profile with every registration field', async () => {
  await assertSucceeds(claim(db('new_user_uid'), 'new_user_uid', 'New_User'));
  const d = db('new_user2_uid');
  const rejected = (overrides) => assertFails(claim(d, 'new_user2_uid', 'new_user2', overrides));
  await rejected({ role: 'admin' });
  await rejected({ password: 'secret' });
  await rejected({ accountType: 'alien' });
  await rejected({ birthDate: '' });
  await rejected({ firstName: '' });
  await rejected({ email: 'someone.else@test.local' });
  await assertFails(claim(d, 'new_user_uid', 'new_user2'));
});
await test('usernames are unique, ignore case and cannot be hoarded', async () => {
  const d = db('rival_uid');
  await assertFails(claim(d, 'rival_uid', 'new_user'));
  await assertFails(claim(d, 'rival_uid', 'NEW_USER'));
  await assertFails(claim(d, 'rival_uid', '-bad'));
  await assertFails(setDoc(doc(d, 'users/rival_uid'), newProfile('rival_uid', 'rival')));          // no reservation
  await assertFails(setDoc(doc(d, 'usernames/hoarded'), { createdAt: serverTimestamp() }));         // no profile
  await assertSucceeds(claim(d, 'rival_uid', 'rival'));
  await assertFails(setDoc(doc(d, 'usernames/second'), { createdAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(d, 'usernames/new_user')));
  await assertFails(deleteDoc(doc(d, 'usernames/rival')));                                          // still in use
  await assertFails(updateDoc(doc(d, 'users/rival_uid'), { username: 'new_user', usernameLower: 'new_user' }));
  await assertFails(updateDoc(doc(d, 'users/rival_uid'), { username: 'other_name' }));
});
await test('renaming releases the old username; changing only its case needs no new claim', async () => {
  const d = db('rival_uid');
  await assertSucceeds(updateDoc(doc(d, 'users/rival_uid'), { username: 'Rival', updatedAt: serverTimestamp() }));
  const batch = writeBatch(d);
  batch.update(doc(d, 'users/rival_uid'), { username: 'Champion', usernameLower: 'champion', updatedAt: serverTimestamp() });
  batch.set(doc(d, 'usernames/champion'), { createdAt: serverTimestamp() });
  batch.delete(doc(d, 'usernames/rival'));
  await assertSucceeds(batch.commit());
  await assertSucceeds(claim(db('heir_uid'), 'heir_uid', 'rival'));
});
await test('username availability is public one name at a time, never as a list', async () => {
  await assertSucceeds(getDoc(doc(anon(), 'usernames/champion')));
  await assertFails(getDocs(collection(anon(), 'usernames')));
  await assertFails(getDocs(collection(db('emp_uid'), 'usernames')));
});
await test('profile pictures must be small images; employees change only their own', async () => {
  const d = db('emp_uid');
  const photo = 'data:image/jpeg;base64,/9j/4AAQ';
  await assertSucceeds(updateDoc(doc(d, 'users/emp_uid'), { photoURL: photo }));
  await assertFails(updateDoc(doc(d, 'users/emp_uid'), { photoURL: 'data:image/svg+xml;base64,AAAA' }));
  await assertFails(updateDoc(doc(d, 'users/emp_uid'), { photoURL: 'javascript:alert(1)' }));
  await assertFails(updateDoc(doc(d, 'users/emp_uid'), { photoURL: `data:image/jpeg;base64,${'A'.repeat(60001)}` }));
  await assertSucceeds(updateDoc(doc(d, orgA('employees/emp_1')), { photoURL: photo }));
  await assertFails(updateDoc(doc(d, orgA('employees/emp_2')), { photoURL: photo }));
  await assertFails(updateDoc(doc(d, orgA('employees/emp_1')), { department: 'Retail' }));
});

await test('education details are short texts', async () => {
  const d = db('emp_uid');
  await assertSucceeds(updateDoc(doc(d, 'users/emp_uid'), { school: 'University of Athens', studyStart: '2015', studyEnd: '2019' }));
  await assertFails(updateDoc(doc(d, 'users/emp_uid'), { school: 'x'.repeat(121) }));
  await assertFails(updateDoc(doc(d, 'users/emp_uid'), { studyStart: 2015 }));
  await assertFails(updateDoc(doc(d, 'users/emp_uid'), { studyEnd: '20199' }));
});

console.log('\nCollection-group discovery');
await test('members can list only their own membership documents across organizations', async () => {
  const d = db('emp_uid');
  const snap = await assertSucceeds(getDocs(query(collectionGroup(d, 'members'), where('uid', '==', 'emp_uid'))));
  if (snap.size !== 1) throw new Error(`Expected exactly one membership, got ${snap.size}`);
  await assertFails(getDocs(query(collectionGroup(d, 'members'), where('uid', '==', 'owner_uid'))));
});
await test('verified invitees can find pending invitations by email; unverified cannot', async () => {
  const verified = db('invitee5_uid', { email: 'invitee5@a.test' });
  const snap = await assertSucceeds(getDocs(query(collectionGroup(verified, 'employees'), where('email', '==', 'invitee5@a.test'))));
  if (snap.size !== 1) throw new Error(`Expected one pending invitation, got ${snap.size}`);
  const unverified = db('invitee5_uid', { email: 'invitee5@a.test', email_verified: false });
  await assertFails(getDocs(query(collectionGroup(unverified, 'employees'), where('email', '==', 'invitee5@a.test'))));
});

/* ------------------------------------------------------------------ */

console.log('');
const failed = results.filter(r => !r.ok);
console.log(`${results.length - failed.length}/${results.length} rules tests passed.`);
if (failed.length > 0) {
  console.log('\nFailures:');
  for (const f of failed) console.log(` - ${f.name}: ${String(f.err?.message || f.err).slice(0, 500)}`);
}
await testEnv.cleanup();
process.exit(failed.length > 0 ? 1 : 0);
