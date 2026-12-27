/* Seeds a Worksemble organization into Firestore.
 *
 * Sources the demo content from the prototype seed in js/store.js and reshapes it into the
 * production multi-tenant schema (see docs/BACKEND.md): answer keys split out, HR notes moved to
 * hrPrivate/, memberships + users directory, settings, timestamps, etc.
 *
 * Usage:
 *   node scripts/seed-firestore.mjs --emulator                 # local emulators (default in emulators:exec)
 *   node scripts/seed-firestore.mjs --emulator --org-id myorg  # custom org id in a running emulator
 *   node scripts/seed-firestore.mjs --project worksemble --with-demo-users
 *   node scripts/seed-firestore.mjs --project worksemble --skip-users   # content only (no Auth accounts)
 *
 * Options:
 *   --emulator            Target the Firebase Emulator Suite (uses FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST)
 *   --project <id>        Target a real Firebase project via REST (uses the cached `firebase login` session)
 *   --org-id <id>         Organization document id (default: org_northline)
 *   --with-demo-users     Create Auth accounts + members for the demo people (always on for --emulator)
 *   --skip-users          Seed content only, without Auth accounts or members
 *   --password <pw>       Password for the demo accounts (default: WORKSEMBLE_DEMO_PASSWORD from the environment or .env.local)
 *   --api-key <key>       Web API key for remote Auth sign-ups (default: read from .env.local)
 *   --no-fresh            (emulator) Keep existing documents instead of clearing the demo org/users first
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* ------------------------------------------------------------------ */
/* Args                                                               */
/* ------------------------------------------------------------------ */

function parseArgs(argv) {
  const opts = { emulator: false, project: null, orgId: 'org_northline', users: null, password: null, apiKey: null, fresh: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--emulator') opts.emulator = true;
    else if (a === '--project') opts.project = argv[++i];
    else if (a === '--org-id') opts.orgId = argv[++i];
    else if (a === '--with-demo-users') opts.users = true;
    else if (a === '--skip-users') opts.users = false;
    else if (a === '--password') opts.password = argv[++i];
    else if (a === '--api-key') opts.apiKey = argv[++i];
    else if (a === '--no-fresh') opts.fresh = false;
    else if (a === '--help' || a === '-h') { printHelp(); process.exit(0); }
    else { console.error(`Unknown option: ${a}`); printHelp(); process.exit(1); }
  }
  if (!opts.emulator && !opts.project) {
    console.error('Specify --emulator or --project <id>.');
    printHelp();
    process.exit(1);
  }
  if (opts.emulator && opts.users === null) opts.users = true;
  if (!opts.emulator && opts.users === null) opts.users = false;
  return opts;
}

function printHelp() {
  console.log('Usage: node scripts/seed-firestore.mjs (--emulator | --project <projectId>) [--org-id id] [--with-demo-users | --skip-users] [--password pw] [--api-key key] [--no-fresh]');
}

function readDotEnvLocal(key) {
  try {
    const text = fs.readFileSync(path.join(root, '.env.local'), 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && m[1] === key) return m[2].replace(/^["']|["']$/g, '').trim();
    }
  } catch { /* ignore */ }
  return null;
}

/* ------------------------------------------------------------------ */
/* Load prototype seed data (js/store.js) in a sandbox                */
/* ------------------------------------------------------------------ */

function loadPrototypeSeed() {
  const sandbox = {
    window: null,
    localStorage: { getItem: () => null, setItem: () => {} },
    console
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const file of ['js/training-model.js', 'js/store.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), sandbox, { filename: file });
  }
  return {
    state: sandbox.window.Worksemble.Store.getState(),
    TrainingModel: sandbox.window.Worksemble.TrainingModel
  };
}

/* ------------------------------------------------------------------ */
/* Dataset builder                                                    */
/* ------------------------------------------------------------------ */

const EMULATOR_PASSWORD = 'Emulator-only-1'; // local emulators only; the live password is never in the code

/** Role mapping for the demo people; everyone else is an employee. */
const DEMO_ROLE_OVERRIDES = {
  'alex.morgan@northline.demo': 'owner',
  'sofia.l@northline.demo': 'admin',
  'elena.vance@northline.demo': 'manager'
};

const SPACE_ACCESS = {
  spc_all: { access: 'all', accessValue: null },
  spc_ops: { access: 'department', accessValue: 'Operations' },
  spc_cx: { access: 'department', accessValue: 'Customer Experience' }
};

function at(dateStr, hhmm) {
  return new Date(`${dateStr}T${hhmm || '09:00'}:00.000Z`);
}

function prune(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(prune);
  if (value instanceof Date) return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined) continue;
    out[k] = prune(v);
  }
  return out;
}

/**
 * Splits a training's blocks into the public blocks list and the grading map:
 *  - answers: quiz block id -> correct option index
 *  - checks:  every checklist key (`${blockId}_${index}`) and acknowledgment key (`ack_${blockId}`)
 *             that must be true for completion
 * The grading document is employer-only; Firestore rules compare client submissions with it.
 * Spark trade-off: the public blocks keep correctIndex so employees can grade locally
 * (there is no server-side grading without Cloud Functions).
 */
function splitBlocks(blocks) {
  const answers = {};
  const checks = {};
  const publicBlocks = (Array.isArray(blocks) ? blocks : []).map(block => {
    const copy = { ...block };
    if (copy.type === 'quiz' && typeof copy.correctIndex === 'number') {
      answers[copy.id] = copy.correctIndex;
    }
    if (copy.type === 'checklist') {
      (copy.items || []).forEach((_, i) => { checks[`${copy.id}_${i}`] = true; });
    }
    if (copy.type === 'ack') checks[`ack_${copy.id}`] = true;
    return copy;
  });
  return { blocks: publicBlocks, answers, checks };
}

function buildDemoAccounts(state) {
  const accounts = [];
  const admin = state.adminProfile;
  accounts.push({
    employeeId: admin.id,
    name: admin.name,
    email: admin.email,
    role: 'owner',
    password: null,
    uid: null
  });
  for (const emp of state.employees) {
    accounts.push({
      employeeId: emp.id,
      name: emp.name,
      email: emp.email,
      role: DEMO_ROLE_OVERRIDES[emp.email] || 'employee',
      password: null,
      uid: null
    });
  }
  return accounts;
}

/**
 * @returns {{ docs: Array<[string, object]>, accounts: Array<object> }}
 */
function buildDataset(state, { orgId, accounts, now, TrainingModel, orgNameFallback = 'Northline Group' }) {
  const docs = [];
  const add = (docPath, data) => docs.push([docPath, prune(data)]);

  const uidByEmail = new Map(accounts.filter(a => a.uid).map(a => [a.email, a.uid]));
  const uidByName = new Map(accounts.filter(a => a.uid).map(a => [a.name, a.uid]));
  const empIdByName = new Map(accounts.map(a => [a.name, a.employeeId]));

  const org = state.organization;
  const ownerUid = uidByEmail.get('alex.morgan@northline.demo') || 'seed';

  /* ---- Organization + settings ---- */
  add(`organizations/${orgId}`, {
    name: org.name || orgNameFallback,
    industry: org.industry,
    timezone: org.timezone,
    language: org.language,
    departments: org.departments,
    teams: org.teams,
    settings: {
      kpiConfig: { ...state.kpiConfig },
      notifPrefs: { ...state.notifPrefs }
    },
    createdAt: at(shiftDay(state, -240), '09:00'),
    updatedAt: now,
    createdBy: ownerUid
  });

  /* ---- Members + user directory (only when Auth accounts exist) ---- */
  for (const acc of accounts) {
    if (!acc.uid) continue;
    add(`organizations/${orgId}/members/${acc.uid}`, {
      uid: acc.uid,
      email: acc.email,
      displayName: acc.name,
      role: acc.role,
      employeeId: acc.employeeId,
      status: 'active',
      createdAt: now,
      updatedAt: now,
      createdBy: 'seed'
    });
    add(`users/${acc.uid}`, {
      email: acc.email,
      displayName: acc.name,
      memberships: [
        { orgId, orgName: org.name, role: acc.role, employeeId: acc.employeeId, status: 'active' }
      ],
      createdAt: now,
      updatedAt: now
    });
  }

  /* ---- Employees (admin profile becomes an employee too) ---- */
  const allEmployees = [
    {
      id: state.adminProfile.id,
      name: state.adminProfile.name,
      initials: state.adminProfile.initials,
      avatarTone: 'navy',
      title: state.adminProfile.title,
      department: state.adminProfile.department,
      team: org.teams[org.teams.length - 1] || 'Core Onboarding',
      email: state.adminProfile.email,
      phone: state.adminProfile.phone,
      location: state.adminProfile.location,
      roleLevel: 'Admin',
      status: 'Active',
      joined: state.employees[0]?.joined || shiftDay(state, -365)
    },
    ...state.employees
  ];

  const uidByEmpId = new Map(accounts.map(a => [a.employeeId, a.uid || null]));

  for (const emp of allEmployees) {
    add(`organizations/${orgId}/employees/${emp.id}`, {
      id: emp.id,
      name: emp.name,
      initials: emp.initials,
      avatarTone: emp.avatarTone,
      title: emp.title,
      department: emp.department,
      team: emp.team,
      email: emp.email,
      phone: emp.phone || '',
      location: emp.location || '',
      roleLevel: emp.roleLevel,
      status: emp.status,
      joined: emp.joined,
      authUid: uidByEmpId.get(emp.id) || null,
      createdAt: now,
      updatedAt: now
    });
  }

  /* ---- HR-private notes + Growth profiles (sensitive notes separated) ---- */
  for (const [empId, growth] of Object.entries(state.growthRecords || {})) {
    if (growth.adminCompensationNote) {
      add(`organizations/${orgId}/hrPrivate/${empId}`, {
        compensationNote: growth.adminCompensationNote,
        updatedAt: now
      });
    }
    add(`organizations/${orgId}/growth/${empId}`, {
      skills: growth.skills || [],
      goals: growth.goals || [],
      milestones: growth.milestones || [],
      feedback: growth.feedback || [],
      updatedAt: now
    });
  }

  /* ---- Trainings + private quiz answer keys + rule-grading map ---- */
  for (const trn of state.trainings) {
    const modules = TrainingModel.normalizeModules(trn);
    const allBlocks = TrainingModel.flattenModules(modules);
    const { answers, checks } = splitBlocks(allBlocks);
    const { id, ...rest } = trn;
    add(`organizations/${orgId}/trainings/${id}`, {
      ...rest,
      modules,
      blocks: allBlocks,
      createdBy: 'seed',
      updatedBy: 'seed',
      createdAt: at(trn.updatedAt || shiftDay(state, -10), '09:00'),
      publishedAt: trn.status === 'published' ? at(trn.updatedAt || shiftDay(state, -10), '10:00') : null
    });
    for (const [blockId, correctIndex] of Object.entries(answers)) {
      add(`organizations/${orgId}/trainings/${id}/answers/${blockId}`, { correctIndex });
    }
    // Spark-mode grading document: employers maintain it when saving a module;
    // employees never read it, but Firestore rules compare submissions against it.
    add(`organizations/${orgId}/trainings/${id}/grading/current`, { answers, checks, updatedAt: now });
  }

  /* ---- Templates (employer-only) ---- */
  for (const tpl of state.templates) {
    add(`organizations/${orgId}/templates/${tpl.id}`, {
      ...tpl,
      modules: TrainingModel.normalizeModules(tpl),
      createdBy: 'seed',
      createdAt: now,
      updatedAt: now
    });
  }

  /* ---- Training progress summaries + module drafts/completions ---- */
  const publishedTrainings = state.trainings.filter(t => t.status === 'published');
  for (const empId of state.employees.map(e => e.id)) {
    const assigned = publishedTrainings.filter(t => (t.assignedTo || []).includes(empId) || (t.assignedTo || []).includes('all'));
    const progressMap = (state.trainingProgress && state.trainingProgress[empId]) || {};
    const completedCount = assigned.filter(t => progressMap[t.id]?.completed).length;
    const totalAssigned = assigned.length;
    add(`organizations/${orgId}/trainingProgress/${empId}`, {
      completedCount,
      totalAssigned,
      pct: totalAssigned ? Math.round((completedCount / totalAssigned) * 100) : 0,
      updatedAt: now
    });

    for (const [trainingId, rec] of Object.entries(progressMap)) {
      const completedAt = rec.completedAt || null;
      const startedAt = rec.startedAt || completedAt || shiftDay(state, -1);
      add(`organizations/${orgId}/trainingProgress/${empId}/modules/${trainingId}`, {
        completed: Boolean(rec.completed),
        score: rec.completed ? (rec.score ?? 100) : null,
        completedAt,
        completedAtTs: completedAt ? at(completedAt, '12:00') : null,
        checkedBlocks: rec.checkedBlocks || {},
        quizDraft: rec.quizDraft || {},
        startedAt,
        updatedAt: now
      });
    }
  }

  /* ---- Activity log ---- */
  for (const entry of state.activityLog || []) {
    add(`organizations/${orgId}/activityLog/${entry.id}`, {
      empId: entry.empId ?? null,
      type: entry.type || 'system',
      text: entry.text,
      date: entry.date,
      actorUid: 'seed',
      createdAt: at(entry.date, '12:00')
    });
  }

  /* ---- Spaces + announcements/docs/notes ---- */
  for (const space of state.spaces || []) {
    const mapping = SPACE_ACCESS[space.id] || { access: 'all', accessValue: null };
    const name = space.id === 'spc_cx' ? 'Customer Experience Desk' : space.name;
    add(`organizations/${orgId}/spaces/${space.id}`, {
      name,
      description: space.description || '',
      access: mapping.access,
      accessValue: mapping.accessValue,
      createdBy: 'seed',
      createdAt: at(shiftDay(state, -120), '09:00'),
      updatedAt: now
    });
  }

  for (const ann of state.announcements || []) {
    add(`organizations/${orgId}/spaces/${ann.spaceId}/announcements/${ann.id}`, {
      title: ann.title,
      body: ann.body,
      author: ann.author,
      authorUid: uidByName.get(ann.author) || 'seed',
      date: ann.date,
      pinned: Boolean(ann.pinned),
      createdAt: at(ann.date, '10:00'),
      updatedAt: at(ann.date, '10:00')
    });
  }

  for (const doc of state.spaceDocs || []) {
    add(`organizations/${orgId}/spaces/${doc.spaceId}/docs/${doc.id}`, {
      title: doc.title,
      folder: doc.folder,
      format: doc.format,
      updated: doc.updated,
      authorUid: 'seed',
      createdAt: at(doc.updated, '10:00'),
      updatedAt: at(doc.updated, '10:00')
    });
  }

  for (const note of state.spaceNotes || []) {
    add(`organizations/${orgId}/spaces/${note.spaceId}/notes/${note.id}`, {
      title: note.title,
      body: note.body,
      author: note.author,
      authorUid: uidByName.get(note.author) || 'seed',
      date: note.date,
      createdAt: at(note.date, '10:00'),
      updatedAt: at(note.date, '10:00')
    });
  }

  /* ---- Chat channels + messages ---- */
  const channelMembers = {
    dm_elena: ['emp_1', 'admin_1'],
    dm_marcus: ['emp_2', 'admin_1']
  };

  for (const ch of state.channels || []) {
    const isDirect = ch.kind === 'Direct Message';
    const isOrgWide = !isDirect && Array.isArray(ch.members) && ch.members.includes('all');
    const memberEmployeeIds = isOrgWide ? [] : (channelMembers[ch.id] || (ch.members || []).filter(m => m !== 'all'));
    add(`organizations/${orgId}/channels/${ch.id}`, {
      name: ch.name,
      kind: ch.kind,
      topic: ch.topic || '',
      isOrgWide,
      isDirect,
      peerId: ch.peerId || null,
      memberEmployeeIds,
      createdBy: 'seed',
      createdAt: at(shiftDay(state, -60), '09:00'),
      updatedAt: now
    });
  }

  for (const msg of state.messages || []) {
    const created = messageTimestamp(state, msg.time, now);
    add(`organizations/${orgId}/channels/${msg.channelId}/messages/${msg.id}`, {
      senderUid: uidByName.get(msg.senderName) || null,
      senderEmployeeId: empIdByName.get(msg.senderName) || null,
      senderName: msg.senderName,
      senderRole: msg.senderRole || '',
      text: msg.text,
      attachment: msg.attachment || null,
      createdAt: created
    });
  }

  /* ---- Events ---- */
  for (const evt of state.events || []) {
    add(`organizations/${orgId}/events/${evt.id}`, {
      ...evt,
      createdBy: 'seed',
      createdAt: at(evt.date, '08:00'),
      updatedAt: now
    });
  }

  /* ---- Tasks ---- */
  for (const task of state.tasks || []) {
    add(`organizations/${orgId}/tasks/${task.id}`, {
      ...task,
      createdBy: 'seed',
      createdAtTs: at(task.createdAt || shiftDay(state, -3), '09:00'),
      updatedAt: now
    });
  }

  /* ---- Notifications (visibleTo replaces the prototype audience/read flags) ---- */
  for (const ntf of state.notifications || []) {
    add(`organizations/${orgId}/notifications/${ntf.id}`, {
      category: ntf.category,
      title: ntf.title,
      detail: ntf.detail || '',
      route: ntf.route,
      targetId: ntf.targetId ?? null,
      visibleTo: ntf.audience === 'employer' ? 'employer' : 'all',
      createdBy: 'seed',
      createdAt: relativeTime(ntf.time, now)
    });
  }

  return { docs, accounts };
}

function shiftDay(state, offset) {
  // state seed uses dates relative to today; derive from an arbitrary seed date field
  const base = new Date();
  base.setUTCHours(12, 0, 0, 0);
  base.setUTCDate(base.getUTCDate() + offset);
  return base.toISOString().slice(0, 10);
}

function relativeTime(label, now) {
  const text = String(label || '').trim().toLowerCase();
  if (text === 'yesterday') return new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const m = text.match(/^(\d+)\s*(m|min|minute|h|hour|d|day)s?\s*ago$/);
  if (m) {
    const n = Number(m[1]);
    const unit = m[2];
    const ms = unit.startsWith('m') ? 60 * 1000 : unit.startsWith('h') ? 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
    return new Date(now.getTime() - n * ms);
  }
  return new Date(now.getTime() - 60 * 60 * 1000);
}

function messageTimestamp(state, timeLabel, now) {
  const text = String(timeLabel || '').trim().toLowerCase();
  if (text === 'yesterday') return new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const m = text.match(/^(\d{1,2}):(\d{2})$/);
  if (m) {
    const d = new Date(now);
    d.setUTCHours(Number(m[1]), Number(m[2]), 0, 0);
    if (d.getTime() > now.getTime()) d.setUTCDate(d.getUTCDate() - 1); // keep seeded messages in the past
    return d;
  }
  return new Date(now.getTime() - 60 * 60 * 1000);
}

/* ------------------------------------------------------------------ */
/* Emulator writer (Admin SDK)                                        */
/* ------------------------------------------------------------------ */

async function runEmulator(opts) {
  const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || 'demo-worksemble';
  if (!process.env.FIRESTORE_EMULATOR_HOST) process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
  if (!process.env.FIREBASE_AUTH_EMULATOR_HOST) process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';

  const { initializeApp, deleteApp } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const { getAuth } = await import('firebase-admin/auth');

  const app = initializeApp({ projectId }, 'worksemble-seed');
  const db = getFirestore(app);
  const adminAuth = getAuth(app);

  const { state, TrainingModel } = loadPrototypeSeed();
  const accounts = buildDemoAccounts(state);
  const password = opts.password || process.env.WORKSEMBLE_DEMO_PASSWORD || EMULATOR_PASSWORD;
  const now = new Date();

  /* ---- Fresh: clear the seeded org + demo accounts ---- */
  if (opts.fresh) {
    await db.recursiveDelete(db.doc(`organizations/${opts.orgId}`));
    const existing = await adminAuth.listUsers(1000);
    for (const user of existing.users) {
      if (user.email && user.email.endsWith('@northline.demo')) {
        await db.doc(`users/${user.uid}`).delete().catch(() => {});
        await adminAuth.deleteUser(user.uid).catch(() => {});
      }
    }
  }

  /* ---- Auth accounts ---- */
  if (opts.users) {
    for (const acc of accounts) {
      try {
        const existing = await adminAuth.getUserByEmail(acc.email);
        acc.uid = existing.uid;
      } catch {
        const created = await adminAuth.createUser({ email: acc.email, password, displayName: acc.name, emailVerified: true });
        acc.uid = created.uid;
      }
      acc.password = password;
      await adminAuth.setCustomUserClaims(acc.uid, { orgs: { [opts.orgId]: acc.role } });
    }
  }

  const { docs } = buildDataset(state, { orgId: opts.orgId, accounts, now, TrainingModel });

  /* ---- Write documents in batches of 400 ---- */
  let written = 0;
  for (let i = 0; i < docs.length; i += 400) {
    const batch = db.batch();
    for (const [docPath, data] of docs.slice(i, i + 400)) {
      batch.set(db.doc(docPath), data);
      written += 1;
    }
    await batch.commit();
  }

  printSummary({ mode: 'emulator', projectId, orgId: opts.orgId, written, accounts, password, users: opts.users });
  await deleteApp(app);
}

/* ------------------------------------------------------------------ */
/* Remote writer (Firestore REST + Identity Toolkit, CLI OAuth)       */
/* ------------------------------------------------------------------ */

function encodeValue(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (typeof value === 'string') return { stringValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  if (typeof value === 'object') return { mapValue: { fields: encodeFields(value) } };
  throw new Error(`Cannot encode value of type ${typeof value}`);
}

function encodeFields(obj) {
  const fields = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined) continue;
    fields[key] = encodeValue(value);
  }
  return fields;
}

async function runRemote(opts) {
  const { googleApi, PROJECT_ID } = await import('./lib/google-api.mjs');
  const projectId = opts.project || PROJECT_ID;
  const apiKey = opts.apiKey || readDotEnvLocal('VITE_FIREBASE_API_KEY');
  const password = opts.password || process.env.WORKSEMBLE_DEMO_PASSWORD || readDotEnvLocal('WORKSEMBLE_DEMO_PASSWORD');
  if (opts.users && !password) throw new Error('Set WORKSEMBLE_DEMO_PASSWORD in .env.local or pass --password.');
  const { state, TrainingModel } = loadPrototypeSeed();
  const accounts = buildDemoAccounts(state);
  const now = new Date();

  const identityBase = `https://identitytoolkit.googleapis.com/v1/projects/${projectId}`;

  async function lookupUidByEmail(email) {
    try {
      const data = await googleApi(`${identityBase}/accounts:lookup`, { method: 'POST', body: { email: [email] } });
      return data?.users?.[0]?.localId || null;
    } catch {
      return null;
    }
  }

  /* ---- Auth accounts (must exist before memberships are written) ---- */
  if (opts.users) {
    if (!apiKey) throw new Error('No Web API key available. Pass --api-key or set VITE_FIREBASE_API_KEY in .env.local.');
    for (const acc of accounts) {
      const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: acc.email, password, returnSecureToken: true })
      });
      const data = await res.json().catch(() => ({}));
      let uid = null;
      if (res.ok && data.localId) {
        uid = data.localId;
        await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:update?key=${encodeURIComponent(apiKey)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: data.idToken, displayName: acc.name, returnSecureToken: false })
        }).catch(() => {});
      } else if (data?.error?.message === 'EMAIL_EXISTS') {
        uid = await lookupUidByEmail(acc.email);
        if (!uid) throw new Error(`Account ${acc.email} exists but its uid could not be looked up.`);
        console.warn(`  ! ${acc.email} already exists — keeping its current password and linking it as ${acc.role}.`);
      } else {
        throw new Error(`Could not create Auth user ${acc.email}: ${data?.error?.message || res.status}`);
      }
      acc.uid = uid;
      acc.password = password;
    }
  }

  const { docs } = buildDataset(state, { orgId: opts.orgId, accounts, now, TrainingModel });

  /* ---- Custom claims (best effort; memberships are the source of truth in rules) ---- */
  if (opts.users) {
    for (const acc of accounts) {
      try {
        await googleApi(`${identityBase}/accounts:update`, {
          method: 'POST',
          body: { localId: acc.uid, customAttributes: JSON.stringify({ orgs: { [opts.orgId]: acc.role } }) }
        });
      } catch (err) {
        console.warn(`  ! Could not set custom claims for ${acc.email}: ${String(err.message).slice(0, 160)}`);
      }
    }
  }

  /* ---- Write documents via Firestore REST commit in chunks of 250 ---- */
  let written = 0;
  for (let i = 0; i < docs.length; i += 250) {
    const chunk = docs.slice(i, i + 250);
    const writes = chunk.map(([docPath, data]) => ({
      update: {
        name: `projects/${projectId}/databases/(default)/documents/${docPath}`,
        fields: encodeFields(data)
      }
    }));
    try {
      await googleApi(`https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:commit`, {
        method: 'POST',
        body: { writes }
      });
    } catch (err) {
      throw new Error(`Firestore commit failed: ${err.message}`);
    }
    written += chunk.length;
  }

  printSummary({ mode: 'remote', projectId, orgId: opts.orgId, written, accounts, password, users: opts.users });
}

/* ------------------------------------------------------------------ */

function printSummary({ mode, projectId, orgId, written, accounts, password, users }) {
  console.log('');
  console.log(`Worksemble seed complete (${mode})`);
  console.log(`  project: ${projectId}`);
  console.log(`  organization: organizations/${orgId}`);
  console.log(`  documents written: ${written}`);
  if (users) {
    console.log('  demo accounts (email / role / password):');
    for (const acc of accounts) {
      console.log(`    ${acc.email}  ·  ${acc.role.padEnd(8)}  ·  ${password}`);
    }
    console.log('  NOTE: demo accounts share a known password. Delete or disable them before real use.');
  } else {
    console.log('  Auth accounts: skipped (content-only seed).');
  }
  console.log('');
}

/* ------------------------------------------------------------------ */

const opts = parseArgs(process.argv.slice(2));
if (opts.emulator) {
  await runEmulator(opts);
} else {
  await runRemote(opts);
}
