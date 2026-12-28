/* End-to-end Cloud Functions integration tests against the local Firebase Emulator Suite.
 * Run with: npm run test:functions
 * (emulators:exec starts auth + firestore + functions, seeds demo data, then runs this script)
 *
 * Requires the emulators to be running and the demo dataset to be seeded
 * (scripts/seed-firestore.mjs --emulator), which the npm script does.
 */
import { initializeApp, deleteApp } from 'firebase/app';
import {
  getAuth, connectAuthEmulator, signInWithEmailAndPassword, signOut
} from 'firebase/auth';
import {
  getFirestore, connectFirestoreEmulator, doc, getDoc, setDoc, updateDoc, collection, getDocs, query, where, serverTimestamp
} from 'firebase/firestore';
import { getFunctions, connectFunctionsEmulator, httpsCallable } from 'firebase/functions';

const projectId = process.env.GCLOUD_PROJECT || 'demo-worksemble-test';
const PASSWORD = process.env.WORKSEMBLE_DEMO_PASSWORD || 'Emulator-only-1';
const ORG = 'org_northline';

const app = initializeApp({ apiKey: 'demo-api-key', authDomain: `${projectId}.firebaseapp.com`, projectId });
const auth = getAuth(app);
connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, '127.0.0.1', 8080);
const fns = getFunctions(app, 'us-central1');
connectFunctionsEmulator(fns, '127.0.0.1', 5001);

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

async function signIn(email, password = PASSWORD) {
  await signOut(auth).catch(() => {});
  const cred = await signInWithEmailAndPassword(auth, email, password);
  return cred.user;
}

const call = (name, data) => httpsCallable(fns, name)(data);

async function expectCallableError(promise, codePart) {
  try {
    await promise;
  } catch (err) {
    const code = String(err?.code || '');
    if (!code.includes(codePart)) throw new Error(`Expected callable error "${codePart}", got "${code}" — ${err?.message}`);
    return err;
  }
  throw new Error(`Expected callable to fail with "${codePart}", but it succeeded.`);
}

async function expectFirestoreError(promise, codePart = 'permission-denied') {
  try {
    await promise;
  } catch (err) {
    if (!String(err?.code || '').includes(codePart)) throw new Error(`Expected Firestore error "${codePart}", got "${err?.code}": ${err?.message}`);
    return err;
  }
  throw new Error(`Expected Firestore read/write to fail with "${codePart}", but it succeeded.`);
}

async function waitFor(fn, { timeout = 25000, interval = 400, label = 'condition' } = {}) {
  const start = Date.now();
  let lastErr = null;
  while (Date.now() - start < timeout) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (err) {
      lastErr = err;
    }
    await new Promise(resolve => setTimeout(resolve, interval));
  }
  throw new Error(`Timed out waiting for ${label}${lastErr ? ` (${lastErr.message})` : ''}`);
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ok  ${name}`);
  } catch (err) {
    results.push({ name, ok: false, err });
    console.log(`FAIL  ${name}\n      ${String(err?.message || err).split('\n').slice(0, 3).join(' | ')}`);
  }
}

/* ------------------------------------------------------------------ */
/* Shared state                                                        */
/* ------------------------------------------------------------------ */

const membersByEmail = {};
let noraUid = null;
let noraEmpId = null;
let noraPassword = null;

/* ------------------------------------------------------------------ */
/* Tests                                                               */
/* ------------------------------------------------------------------ */

console.log('\nCallable auth & organization lifecycle');

await test('unauthenticated callable calls are rejected', async () => {
  await signOut(auth).catch(() => {});
  await expectCallableError(call('createOrganization', { name: 'No Auth Co' }), 'unauthenticated');
  await expectCallableError(call('submitTrainingCompletion', { orgId: ORG, trainingId: 'trn_1' }), 'unauthenticated');
});

await test('owner creates an organization (org doc, owner membership, users directory)', async () => {
  const user = await signIn('alex.morgan@northline.demo');
  // Capture demo member UIDs for later tests.
  const list = await getDocs(collection(db, `organizations/${ORG}/members`));
  list.forEach(d => { membersByEmail[d.data().email] = { uid: d.id, ...d.data() }; });
  if (!membersByEmail['marcus.reed@northline.demo'] || !membersByEmail['sofia.l@northline.demo']) {
    throw new Error('Seeded memberships missing — was the emulator seeded?');
  }

  const res = await call('createOrganization', {
    name: 'Test Co', industry: 'Testing', departments: ['Operations', 'Administration'], teams: ['General']
  });
  const orgId = res.data?.orgId;
  if (!res.data?.ok || !orgId) throw new Error('Unexpected result: ' + JSON.stringify(res.data));

  const orgSnap = await getDoc(doc(db, 'organizations', orgId));
  if (!orgSnap.exists() || orgSnap.data().name !== 'Test Co') throw new Error('Organization document not readable/created');
  if (!Array.isArray(orgSnap.data().departments) || orgSnap.data().departments.length !== 2) throw new Error('Departments not stored');

  const memberSnap = await getDoc(doc(db, `organizations/${orgId}/members/${user.uid}`));
  if (memberSnap.data()?.role !== 'owner' || memberSnap.data()?.status !== 'active') throw new Error('Owner membership missing');
  if (memberSnap.data()?.employeeId !== null) throw new Error('Owner should not be linked to an employee by default');

  const userSnap = await getDoc(doc(db, 'users', user.uid));
  const memberships = userSnap.data()?.memberships || [];
  if (!memberships.some(m => m.orgId === orgId && m.role === 'owner' && m.status === 'active')) {
    throw new Error('users/{uid}.memberships not updated');
  }
});

await test('organization name validation rejects bad input', async () => {
  await signIn('alex.morgan@northline.demo');
  await expectCallableError(call('createOrganization', { name: 'x' }), 'invalid-argument');
  await expectCallableError(call('createOrganization', { name: '   ' }), 'invalid-argument');
});

console.log('\nEmployee provisioning');

await test('manager cannot provision accounts or change roles', async () => {
  await signIn('elena.vance@northline.demo');
  await expectCallableError(call('provisionEmployeeAccount', {
    orgId: ORG, memberRole: 'employee',
    employee: { name: 'Sneaky Hire', department: 'Operations', team: 'Downtown Hub', email: 'sneaky.hire@northline.demo' }
  }), 'permission-denied');
  await expectCallableError(call('setMemberRole', { orgId: ORG, uid: membersByEmail['marcus.reed@northline.demo'].uid, role: 'manager' }), 'permission-denied');
});

await test('owner provisions a new employee account (temp password, member + employee link)', async () => {
  await signIn('alex.morgan@northline.demo');
  const res = await call('provisionEmployeeAccount', {
    orgId: ORG,
    memberRole: 'employee',
    employee: {
      name: 'Nora Quinn', title: 'Operations Analyst', department: 'Operations', team: 'Downtown Hub',
      roleLevel: 'Employee', status: 'Active', email: 'Nora.Quinn@Northline.demo', phone: '+1 555 0100'
    }
  });
  const d = res.data;
  if (!d?.ok || !d.tempPassword || d.created !== true) throw new Error('Unexpected result: ' + JSON.stringify(d));
  noraUid = d.uid;
  noraEmpId = d.employeeId;
  noraPassword = d.tempPassword;

  // The new employee can sign in with the one-time password.
  const user = await signIn('nora.quinn@northline.demo', noraPassword);
  if (user.uid !== noraUid) throw new Error('Signed-in uid does not match provisioned uid');

  const empSnap = await getDoc(doc(db, `organizations/${ORG}/employees/${noraEmpId}`));
  if (!empSnap.exists()) throw new Error('Employee document missing');
  if (empSnap.data().authUid !== noraUid) throw new Error('Employee document not linked to auth uid');
  if (empSnap.data().email !== 'nora.quinn@northline.demo') throw new Error('Email should be stored lower-cased');

  const memberSnap = await getDoc(doc(db, `organizations/${ORG}/members/${noraUid}`));
  if (memberSnap.data()?.role !== 'employee' || memberSnap.data()?.employeeId !== noraEmpId) throw new Error('Membership not linked correctly');

  await getDoc(doc(db, 'organizations', ORG)); // readable
  await expectFirestoreError(getDoc(doc(db, `organizations/${ORG}/hrPrivate/emp_1`))); // HR notes hidden
  await expectFirestoreError(getDoc(doc(db, `organizations/${ORG}/trainings/trn_4`))); // draft hidden
  await expectFirestoreError(getDocs(collection(db, `organizations/${ORG}/members`))); // directory of members hidden
});

await test('provisioning rejects duplicates, bad departments and invalid roles', async () => {
  await signIn('alex.morgan@northline.demo');
  await expectCallableError(call('provisionEmployeeAccount', {
    orgId: ORG, memberRole: 'employee',
    employee: { name: 'Nora Again', department: 'Operations', team: 'Downtown Hub', email: 'nora.quinn@northline.demo' }
  }), 'already-exists');
  await expectCallableError(call('provisionEmployeeAccount', {
    orgId: ORG, memberRole: 'employee',
    employee: { name: 'Bad Dept', department: 'Not A Department', team: 'Downtown Hub', email: 'bad.dept@northline.demo' }
  }), 'invalid-argument');
  await expectCallableError(call('provisionEmployeeAccount', {
    orgId: ORG, memberRole: 'superuser',
    employee: { name: 'Bad Role', department: 'Operations', team: 'Downtown Hub', email: 'bad.role@northline.demo' }
  }), 'invalid-argument');
  await expectCallableError(call('provisionEmployeeAccount', {
    orgId: ORG, memberRole: 'employee',
    employee: { name: 'Bad Email', department: 'Operations', team: 'Downtown Hub', email: 'not-an-email' }
  }), 'invalid-argument');
});

console.log('\nRole management & removal');

await test('only owners grant admin/owner roles; admins cannot change owners', async () => {
  await signIn('alex.morgan@northline.demo');
  const res = await call('setMemberRole', { orgId: ORG, uid: noraUid, role: 'admin' });
  if (!res.data?.ok) throw new Error('Owner could not promote to admin');
  const mem = await getDoc(doc(db, `organizations/${ORG}/members/${noraUid}`));
  if (mem.data().role !== 'admin') throw new Error('Member role not updated');

  // Admin (Nora) may manage plain employees, but cannot grant admin/owner.
  await signIn('nora.quinn@northline.demo', noraPassword);
  await expectCallableError(call('setMemberRole', { orgId: ORG, uid: membersByEmail['marcus.reed@northline.demo'].uid, role: 'owner' }), 'permission-denied');
  await expectCallableError(call('setMemberRole', { orgId: ORG, uid: noraUid, role: 'owner' }), 'failed-precondition'); // self-change guard

  // Admin (Sofia) cannot demote an owner.
  await signIn('sofia.l@northline.demo');
  await expectCallableError(call('setMemberRole', { orgId: ORG, uid: membersByEmail['alex.morgan@northline.demo'].uid, role: 'employee' }), 'permission-denied');

  // Owner can demote the admin back to employee.
  await signIn('alex.morgan@northline.demo');
  await expectCallableError(call('setMemberRole', { orgId: ORG, uid: membersByEmail['alex.morgan@northline.demo'].uid, role: 'admin' }), 'failed-precondition');
  const back = await call('setMemberRole', { orgId: ORG, uid: noraUid, role: 'employee' });
  if (!back.data?.ok) throw new Error('Owner could not demote admin');
  const mem2 = await getDoc(doc(db, `organizations/${ORG}/members/${noraUid}`));
  if (mem2.data().role !== 'employee') throw new Error('Role not demoted');

  // Demoted member loses employer access immediately (rules read membership docs, not claims).
  await signIn('nora.quinn@northline.demo', noraPassword);
  await expectFirestoreError(getDocs(collection(db, `organizations/${ORG}/members`)));
});

await test('owner removes a member: membership disabled, access revoked, auth account disabled', async () => {
  await signIn('alex.morgan@northline.demo');
  const res = await call('removeMember', { orgId: ORG, uid: noraUid });
  if (!res.data?.ok || res.data.disabledAuthAccount !== true) throw new Error('Unexpected result: ' + JSON.stringify(res.data));

  const mem = await getDoc(doc(db, `organizations/${ORG}/members/${noraUid}`));
  if (mem.data().status !== 'disabled') throw new Error('Membership not disabled');
  const emp = await getDoc(doc(db, `organizations/${ORG}/employees/${noraEmpId}`));
  if (emp.data().authUid !== null) throw new Error('Employee should be unlinked from the removed auth account');

  // Removed user can no longer sign in (no active memberships remain → auth disabled).
  await signOut(auth).catch(() => {});
  let err = null;
  try {
    await signInWithEmailAndPassword(auth, 'nora.quinn@northline.demo', noraPassword);
  } catch (e) {
    err = e;
  }
  if (!err) throw new Error('Removed user should not be able to sign in');
  if (!String(err.code).includes('auth/user-disabled') && !String(err.code).includes('auth/invalid-credential')) {
    throw new Error('Unexpected sign-in error for removed user: ' + err.code);
  }
});

console.log('\nTraining completion (server-graded) & Growth cascade');

await test('checklist, acknowledgment and quiz requirements are enforced server-side', async () => {
  await signIn('marcus.reed@northline.demo'); // emp_2, employee role
  // trn_1 has an intro text/video, a 3-item checklist (blk_3), quiz (blk_4, correct = 1) and ack (blk_5).
  const partial = await expectCallableError(call('submitTrainingCompletion', {
    orgId: ORG, trainingId: 'trn_1',
    answers: { blk_4: 1 },
    checkedBlocks: { blk_3_0: true }
  }), 'failed-precondition');
  if (!String(partial.message).includes('2 checklist items')) throw new Error('Checklist gaps not reported: ' + partial.message);
  if (!Array.isArray(partial.details?.missing) || partial.details.missing.length !== 2) {
    throw new Error('Expected structured missing details, got: ' + JSON.stringify(partial.details));
  }

  // Wrong quiz answer with everything else checked is still rejected.
  const wrong = await expectCallableError(call('submitTrainingCompletion', {
    orgId: ORG, trainingId: 'trn_1',
    answers: { blk_4: 0 },
    checkedBlocks: { blk_3_0: true, blk_3_1: true, blk_3_2: true, ack_blk_5: true }
  }), 'failed-precondition');
  if (!String(wrong.message).includes('knowledge check')) throw new Error('Wrong quiz answer not reported: ' + wrong.message);

  // Everything satisfied → accepted (Marcus already completed trn_1 in the seed, so firstTime is false).
  const done = await call('submitTrainingCompletion', {
    orgId: ORG, trainingId: 'trn_1',
    answers: { blk_4: 1 },
    checkedBlocks: { blk_3_0: true, blk_3_1: true, blk_3_2: true, ack_blk_5: true }
  });
  if (!done.data?.ok || done.data.firstTime !== false) throw new Error('Unexpected result: ' + JSON.stringify(done.data));
});

await test('employee cannot complete draft or unassigned modules', async () => {
  await signIn('claire.b@northline.demo'); // emp_5, employee role
  const draft = await expectCallableError(call('submitTrainingCompletion', {
    orgId: ORG, trainingId: 'trn_4', answers: {}, checkedBlocks: {}
  }), 'failed-precondition');
  if (!String(draft.message).toLowerCase().includes('draft')) throw new Error('Expected draft error, got: ' + draft.message);
  await expectCallableError(call('submitTrainingCompletion', {
    orgId: ORG, trainingId: 'trn_2', answers: { blk_23: 1 }, checkedBlocks: {}
  }), 'permission-denied');
});

await test('first-time completion cascades into skill, linked goal, milestone, activity log and notification', async () => {
  await signIn('elena.vance@northline.demo'); // manager linked to emp_1, trn_2 is assigned and in progress
  const res = await call('submitTrainingCompletion', {
    orgId: ORG, trainingId: 'trn_2', answers: { blk_23: 1 }, checkedBlocks: {}
  });
  if (!res.data?.ok || res.data.firstTime !== true) throw new Error('Unexpected result: ' + JSON.stringify(res.data));
  if (!res.data.updates.includes('skill profile')) throw new Error('Expected skill update: ' + JSON.stringify(res.data.updates));

  const prog = await getDoc(doc(db, `organizations/${ORG}/trainingProgress/emp_1/modules/trn_2`));
  const p = prog.data();
  if (p?.completed !== true || p?.score !== 100) throw new Error('Progress not marked completed');
  if (!p.quizDraft || p.quizDraft.blk_23 !== 1) throw new Error('Submitted answers not persisted');
  if (typeof p.completedAt !== 'string' || !p.completedAt) throw new Error('completedAt missing');

  const summary = (await getDoc(doc(db, `organizations/${ORG}/trainingProgress/emp_1`))).data();
  if (!summary || typeof summary.pct !== 'number' || summary.completedCount < 1) throw new Error('Progress summary not updated: ' + JSON.stringify(summary));

  const growth = (await getDoc(doc(db, `organizations/${ORG}/growth/emp_1`))).data();
  const skill = (growth.skills || []).find(s => s.name === 'Service Recovery');
  if (!skill || skill.level < 80) throw new Error('Skill cascade missing: ' + JSON.stringify(growth.skills));
  const goal = (growth.goals || []).find(g => g.id === 'g_1');
  if (goal?.status !== 'Completed' || !goal.completedAt) throw new Error('Linked goal cascade missing: ' + JSON.stringify(growth.goals));
  if (!growth.milestones.includes('Completed “Customer Escalation & Service Recovery”')) throw new Error('Milestone cascade missing');
  if ('adminCompensationNote' in growth || 'compensationNote' in growth) throw new Error('Sensitive HR note leaked into growth record');

  const acts = await getDocs(query(collection(db, `organizations/${ORG}/activityLog`), where('empId', '==', 'emp_1')));
  if (!acts.docs.some(d => d.data().text === 'Completed training “Customer Escalation & Service Recovery”')) {
    throw new Error('Activity log entry missing');
  }
  const ntfs = await getDocs(query(collection(db, `organizations/${ORG}/notifications`), where('visibleTo', '==', 'employer')));
  if (!ntfs.docs.some(d => String(d.data().title).includes('Elena Vance completed “Customer Escalation & Service Recovery”'))) {
    throw new Error('Employer notification missing');
  }

  // Re-submitting is idempotent: no second cascade, firstTime false.
  const again = await call('submitTrainingCompletion', { orgId: ORG, trainingId: 'trn_2', answers: { blk_23: 1 }, checkedBlocks: {} });
  if (again.data?.firstTime !== false) throw new Error('Repeat completion should return firstTime=false');
  const acts2 = await getDocs(query(collection(db, `organizations/${ORG}/activityLog`), where('empId', '==', 'emp_1')));
  const trainingActs = acts2.docs.filter(d => d.data().text === 'Completed training “Customer Escalation & Service Recovery”');
  if (trainingActs.length !== 1) throw new Error(`Expected exactly one completion activity entry, found ${trainingActs.length}`);
});

console.log('\nFirestore triggers');

await test('task trigger: assignment notifies assignee; completion notifies employers', async () => {
  await signIn('elena.vance@northline.demo'); // manager
  const taskId = 'tsk_flow_1';
  await setDoc(doc(db, `organizations/${ORG}/tasks/${taskId}`), {
    title: 'Prepare audit pack', description: 'Collect signed checklists', assigneeId: 'emp_2', team: 'North Branch',
    priority: 'high', status: 'todo', deadline: '2026-12-31', createdAt: '2026-12-19',
    createdAtTs: serverTimestamp(), updatedAt: serverTimestamp()
  });

  const assignNtf = await waitFor(async () => {
    const snap = await getDoc(doc(db, `organizations/${ORG}/notifications/task_${taskId}_emp_2`));
    return snap.exists() ? snap.data() : null;
  }, { label: 'task assignment notification' });
  if (assignNtf.visibleTo !== 'employee' || assignNtf.recipientEmployeeId !== 'emp_2' || assignNtf.category !== 'Tasks') {
    throw new Error('Unexpected assignment notification: ' + JSON.stringify(assignNtf));
  }
  const assignAct = await waitFor(async () => {
    const snap = await getDoc(doc(db, `organizations/${ORG}/activityLog/task_assign_${taskId}_emp_2`));
    return snap.exists() ? snap.data() : null;
  }, { label: 'task assignment activity' });
  if (assignAct.empId !== 'emp_2' || !String(assignAct.text).includes('Prepare audit pack')) throw new Error('Unexpected activity entry: ' + JSON.stringify(assignAct));

  // Assignee sees the targeted notification and marks the task done.
  await signIn('marcus.reed@northline.demo');
  await getDoc(doc(db, `organizations/${ORG}/notifications/task_${taskId}_emp_2`));
  await expectFirestoreError(getDoc(doc(db, 'organizations/org_other/notifications/none'))); // sanity: other tenant denied
  await updateDoc(doc(db, `organizations/${ORG}/tasks/${taskId}`), { status: 'done', completedAt: '2026-12-19', updatedAt: serverTimestamp() });

  const doneNtf = await waitFor(async () => {
    await signIn('elena.vance@northline.demo');
    const snap = await getDoc(doc(db, `organizations/${ORG}/notifications/task_done_${taskId}`));
    return snap.exists() ? snap.data() : null;
  }, { label: 'task completion notification' });
  if (doneNtf.visibleTo !== 'employer' || !String(doneNtf.title).includes('Prepare audit pack')) {
    throw new Error('Unexpected completion notification: ' + JSON.stringify(doneNtf));
  }
  if (!String(doneNtf.detail).includes('Marcus Reed')) throw new Error('Completion notification should name the assignee: ' + doneNtf.detail);
  const doneAct = await waitFor(async () => {
    const snap = await getDoc(doc(db, `organizations/${ORG}/activityLog/task_complete_${taskId}`));
    return snap.exists() ? snap.data() : null;
  }, { label: 'task completion activity' });
  if (doneAct.empId !== 'emp_2') throw new Error('Unexpected completion activity: ' + JSON.stringify(doneAct));
});

await test('training trigger: drafts stay private; publishing notifies assignees and supports server grading', async () => {
  await signIn('elena.vance@northline.demo'); // manager
  const trainingId = 'trn_flow_1';
  const blocks = [
    { id: 'blk_tq', type: 'quiz', section: 'Check', title: 'Flow Check', question: 'Pick the second option', options: ['Wrong', 'Right', 'Also wrong'] },
    { id: 'blk_multi', type: 'multi', title: 'Several', options: ['A', 'B', 'C'] }
  ];
  await setDoc(doc(db, `organizations/${ORG}/trainings/${trainingId}`), {
    title: 'Test Flow Module', description: 'Flow test', category: 'Onboarding', department: 'All Departments',
    skillName: 'Flow Skill', durationMin: 5, dueDate: '2026-12-28', status: 'draft', assignedTo: ['emp_2'],
    blocks, updatedAt: '2026-12-19', createdBy: 'test', createdAt: serverTimestamp()
  });
  await sleep(1800); // give triggers time to (not) fire
  if ((await getDoc(doc(db, `organizations/${ORG}/notifications/trn_${trainingId}_emp_2`))).exists()) {
    throw new Error('Draft training must not notify employees');
  }

  // Answer key lives in a private subcollection (employers only).
  await setDoc(doc(db, `organizations/${ORG}/trainings/${trainingId}/answers/blk_tq`), { correctIndex: 1 });
  await setDoc(doc(db, `organizations/${ORG}/trainings/${trainingId}/answers/blk_multi`), { answer: [0, 2] });
  await updateDoc(doc(db, `organizations/${ORG}/trainings/${trainingId}`), { status: 'published' });

  const ntf = await waitFor(async () => {
    const snap = await getDoc(doc(db, `organizations/${ORG}/notifications/trn_${trainingId}_emp_2`));
    return snap.exists() ? snap.data() : null;
  }, { label: 'training assignment notification' });
  if (ntf.visibleTo !== 'employee' || ntf.recipientEmployeeId !== 'emp_2' || ntf.title !== 'New training assigned: Test Flow Module') {
    throw new Error('Unexpected training notification: ' + JSON.stringify(ntf));
  }
  const act = await waitFor(async () => {
    const snap = await getDoc(doc(db, `organizations/${ORG}/activityLog/trn_assign_${trainingId}_emp_2`));
    return snap.exists() ? snap.data() : null;
  }, { label: 'training assignment activity' });
  if (act.empId !== 'emp_2') throw new Error('Unexpected training activity: ' + JSON.stringify(act));

  // Assignee: can read the published module (without the answer key), and completes it via the callable.
  await signIn('marcus.reed@northline.demo');
  const trn = await getDoc(doc(db, `organizations/${ORG}/trainings/${trainingId}`));
  if (!trn.exists()) throw new Error('Assigned employee cannot read the published training');
  if (JSON.stringify(trn.data()).includes('correctIndex')) throw new Error('Answer key leaked into the training document');
  await getDoc(doc(db, `organizations/${ORG}/notifications/trn_${trainingId}_emp_2`));
  await expectFirestoreError(getDoc(doc(db, `organizations/${ORG}/trainings/${trainingId}/answers/blk_tq`)));

  await expectCallableError(call('submitTrainingCompletion', {
    orgId: ORG, trainingId, answers: { blk_tq: 0, blk_multi: [0, 2] }, checkedBlocks: {}
  }), 'failed-precondition');
  await expectCallableError(call('submitTrainingCompletion', {
    orgId: ORG, trainingId, answers: { blk_tq: 1, blk_multi: [0] }, checkedBlocks: {}
  }), 'failed-precondition');
  const done = await call('submitTrainingCompletion', { orgId: ORG, trainingId, answers: { blk_tq: 1, blk_multi: [0, 2] }, checkedBlocks: {} });
  if (done.data?.firstTime !== true) throw new Error('Expected first-time completion: ' + JSON.stringify(done.data));
  if (!done.data.updates.includes('skill profile')) throw new Error('Expected new skill in Growth');

  const growth = (await getDoc(doc(db, `organizations/${ORG}/growth/emp_2`))).data();
  if (!(growth.skills || []).some(s => s.name === 'Flow Skill' && s.level >= 80)) throw new Error('New skill not added to growth/emp_2');
  const prog = (await getDoc(doc(db, `organizations/${ORG}/trainingProgress/emp_2/modules/${trainingId}`))).data();
  if (prog?.completed !== true) throw new Error('Progress record missing');

  // With paths, only a complete valid path counts.
  await signIn('elena.vance@northline.demo');
  await setDoc(doc(db, `organizations/${ORG}/trainings/${trainingId}/grading/current`), {
    answers: {}, checks: {}, parts: [{ ways: [{ answers: { blk_tq: 1 }, checks: {} }, { answers: { blk_tq: 0 }, checks: { why_0: true } }] }]
  });
  await signIn('marcus.reed@northline.demo');
  await expectCallableError(call('submitTrainingCompletion', { orgId: ORG, trainingId, parts: [{ answers: { blk_tq: 0 }, checks: {} }] }), 'failed-precondition');
  await expectCallableError(call('submitTrainingCompletion', { orgId: ORG, trainingId, parts: [] }), 'failed-precondition');
  await call('submitTrainingCompletion', { orgId: ORG, trainingId, parts: [{ answers: { blk_tq: 0 }, checks: { why_0: true } }] });
});

/* ------------------------------------------------------------------ */

console.log('');
const failed = results.filter(r => !r.ok);
console.log(`${results.length - failed.length}/${results.length} function tests passed.`);
if (failed.length > 0) {
  console.log('\nFailures:');
  for (const f of failed) console.log(` - ${f.name}: ${String(f.err?.message || f.err).slice(0, 400)}`);
}
await deleteApp(app).catch(() => {});
process.exit(failed.length > 0 ? 1 : 0);
