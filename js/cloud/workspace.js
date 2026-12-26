/* Firestore workspace data layer (Spark-compatible, client writes).
 *
 * Responsibilities:
 *  - create the organization (or personal workspace) + owner membership on sign-up
 *    using the exact shapes validated by firestore.rules;
 *  - resolve the signed-in user's membership (authorization source of truth) and profile;
 *  - load the real organization data used by Admin Home (employees, training progress,
 *    tasks, events, notifications, activity) and map it into the prototype state shape.
 */
import {
  collection,
  collectionGroup,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch
} from 'firebase/firestore';
import { requireFirebase } from './firebase.js';
import { fetchEmployerData, fetchEmployeeData, saveGrowth } from './data.js';

export { fetchEmployerData, fetchEmployeeData };

export const EMPLOYEE_ROUTES = [
  'employee_hub', 'growth', 'training', 'personnel', 'chatroom', 'space',
  'calendar', 'events', 'workload', 'notifications', 'profile', 'settings'
];

export const EMPLOYER_ROUTES = [
  'admin_home', 'growth', 'templates', 'training', 'personnel', 'chatroom', 'space',
  'calendar', 'events', 'workload', 'metrics', 'reporting', 'notifications', 'profile', 'settings'
];

export function isRouteAllowed(role, route) {
  return (role === 'employee' ? EMPLOYEE_ROUTES : EMPLOYER_ROUTES).includes(route);
}

export function isOrgAdmin(state) {
  const membership = state && state.cloud && state.cloud.membership;
  return !state || !state.cloudMode || (membership && ['owner', 'admin'].includes(membership.role));
}

export const FIELD_OPTIONS = [
  'Technology & Software',
  'Retail & Commercial',
  'Hospitality & Food Service',
  'Operations & Logistics',
  'Customer Experience & Support',
  'Administration & Office',
  'Finance & Professional Services',
  'Healthcare & Wellness',
  'Education & Training',
  'Construction & Real Estate',
  'Creative & Media',
  'Other'
];

export const TEAM_SIZE_OPTIONS = [
  'Just me (1)',
  '2–10 people',
  '11–50 people',
  '51–200 people',
  '201–500 people',
  '500+ people'
];

const DEFAULT_KPI_CONFIG = {
  showTrainingRate: true,
  showTaskRate: true,
  showActiveStaff: true,
  showUpcomingEvents: true
};

const DEFAULT_NOTIF_PREFS = {
  trainingAssigned: true,
  scheduleChanges: true,
  taskDeadlines: true,
  spaceAnnouncements: true
};

const AVATAR_TONES = ['blue', 'yellow', 'red', 'navy'];

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function firestore() {
  return requireFirebase().db;
}

export function initialsOf(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'WS';
  return parts.slice(0, 2).map(p => p[0].toUpperCase()).join('');
}

export function toISODate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function detectTimezoneLabel() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const offset = -new Date().getTimezoneOffset();
    const sign = offset >= 0 ? '+' : '-';
    const abs = Math.abs(offset);
    const hh = String(Math.floor(abs / 60)).padStart(2, '0');
    const mm = String(abs % 60).padStart(2, '0');
    return `UTC${sign}${hh}:${mm} (${tz})`;
  } catch {
    return 'UTC';
  }
}

function deriveUsername(user, displayName) {
  const raw = String(user.email || displayName || 'member').split('@')[0];
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 40);
  return cleaned.length >= 2 ? cleaned : 'member';
}

function timestampToDate(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  if (value instanceof Date) return value;
  if (typeof value === 'number') return new Date(value);
  if (typeof value === 'string') {
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof value.seconds === 'number') return new Date(value.seconds * 1000);
  return null;
}

function relativeTimeLabel(date) {
  if (!date) return '';
  const diff = Date.now() - date.getTime();
  if (diff <= 0) return 'Just now';
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/* ------------------------------------------------------------------ */
/* Sign-up: create organization/personal workspace                     */
/* ------------------------------------------------------------------ */

/**
 * Creates the tenant on Spark with client writes only:
 *   1. batch: organizations/{orgId} + organizations/{orgId}/members/{uid} (bootstrap owner)
 *   2. organizations/{orgId}/employees/{employeeId} (owner's directory profile, admin-only create)
 *   3. users/{uid} (global profile with informational memberships[])
 */
export async function createWorkspaceForUser(user, input) {
  const db = firestore();
  const uid = user.uid;
  const email = String(user.email || input.email || '').trim().toLowerCase();
  const accountType = input.accountType === 'individual' ? 'individual' : 'organization';
  const isOrg = accountType === 'organization';
  const fullName = String(input.fullName || '').trim();
  const username = String(input.username || '').trim();
  const field = String(input.field || '').trim();
  const teamSize = String(input.teamSize || '').trim() || (accountType === 'individual' ? 'Just me (1)' : '');
  const firstName = String(input.firstName || '').trim();
  const lastName = String(input.lastName || '').trim();
  const birthDate = String(input.birthDate || '').trim();
  const nameFields = {
    ...(firstName ? { firstName } : {}),
    ...(lastName ? { lastName } : {}),
    ...(birthDate ? { birthDate } : {})
  };
  const orgName = isOrg ? String(input.organizationName || '').trim() : fullName;
  const roleTitle = String(input.roleTitle || '').trim() || (isOrg ? 'Owner / Administrator' : 'Independent Professional');

  const departments = isOrg ? ['General'] : ['Personal'];
  const teams = isOrg ? ['Core Team'] : ['Personal'];
  const employeeId = `emp_${uid.slice(0, 10)}`;

  const departmentDefault = departments[0];
  const teamDefault = teams[0];

  async function upsertOwnProfile(orgId) {
    const profileRef = doc(db, 'users', uid);
    const snapshot = await getDoc(profileRef);
    const membershipEntry = { orgId, orgName, role: 'owner', employeeId, status: 'active' };
    if (snapshot.exists()) {
      // Rules: email and accountType are immutable after creation; only whitelisted profile fields may change.
      const existingMemberships = Array.isArray(snapshot.data().memberships) ? snapshot.data().memberships : [];
      const memberships = [
        ...existingMemberships.filter(m => m && m.orgId !== orgId),
        membershipEntry
      ].slice(-10);
      await updateDoc(profileRef, {
        username,
        displayName: fullName,
        ...nameFields,
        field,
        teamSize,
        roleTitle,
        organizationName: orgName,
        memberships,
        updatedAt: serverTimestamp()
      });
    } else {
      await setDoc(profileRef, {
        email,
        username,
        displayName: fullName,
        ...nameFields,
        accountType,
        field,
        teamSize,
        roleTitle,
        organizationName: orgName,
        memberships: [membershipEntry],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }
  }

  // Retries / double submits: if this account already has an active membership, reuse it.
  const existing = await findMemberships(uid);
  const existingActive = existing.find(m => m.status === 'active');
  if (existingActive) {
    const existingOrgSnap = await getDoc(doc(db, 'organizations', existingActive.orgId));
    const existingOrgName = existingOrgSnap.exists() ? (existingOrgSnap.data().name || orgName) : orgName;
    await upsertOwnProfile(existingActive.orgId);
    return {
      orgId: existingActive.orgId,
      employeeId: existingActive.employeeId || employeeId,
      accountType,
      orgName: existingOrgName,
      reused: true
    };
  }

  const orgRef = doc(collection(db, 'organizations'));
  const orgId = orgRef.id;
  const batch = writeBatch(db);

  batch.set(orgRef, {
    name: orgName,
    industry: field,
    timezone: detectTimezoneLabel(),
    language: 'English (EN)',
    departments,
    teams,
    settings: {
      kpiConfig: { ...DEFAULT_KPI_CONFIG },
      notifPrefs: { ...DEFAULT_NOTIF_PREFS }
    },
    accountType,
    teamSize,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: uid
  });

  batch.set(doc(db, 'organizations', orgId, 'members', uid), {
    uid,
    email,
    displayName: fullName,
    role: 'owner',
    employeeId,
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdBy: uid
  });

  await batch.commit();

  // The owner is now an active admin member, so rules allow creating the directory record.
  try {
    await setDoc(doc(db, 'organizations', orgId, 'employees', employeeId), {
      id: employeeId,
      name: fullName,
      initials: initialsOf(fullName),
      avatarTone: 'navy',
      title: roleTitle,
      department: departmentDefault,
      team: teamDefault,
      email,
      phone: '',
      location: '',
      roleLevel: 'Owner',
      status: 'Active',
      joined: toISODate(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    // The membership is the source of truth; Admin Home still works without the directory row.
    console.warn('[Worksemble] Workspace created, but the owner employee record could not be saved:', err);
  }

  await upsertOwnProfile(orgId);

  return { orgId, employeeId, accountType, orgName, reused: false };
}

/* ------------------------------------------------------------------ */
/* Session resolution against the live backend                         */
/* ------------------------------------------------------------------ */

export async function findMemberships(uid) {
  const db = firestore();
  const snap = await getDocs(query(collectionGroup(db, 'members'), where('uid', '==', uid)));
  return snap.docs
    .map(d => ({
      ...d.data(),
      uid,
      orgId: d.ref.parent.parent ? d.ref.parent.parent.id : null
    }))
    .filter(m => Boolean(m.orgId));
}

export async function resolveSession(user) {
  const db = firestore();
  const memberships = await findMemberships(user.uid);
  const active = memberships.filter(m => m.status === 'active');
  if (!active.length) {
    return { status: memberships.length ? 'disabled' : 'onboarding', memberships };
  }

  // Prefer an owner/admin membership when the account belongs to several tenants.
  const roleRank = { owner: 0, admin: 1, manager: 2, employee: 3 };
  active.sort((a, b) => (roleRank[a.role] ?? 9) - (roleRank[b.role] ?? 9));
  const membership = active[0];

  const [profileSnap, orgSnap] = await Promise.all([
    getDoc(doc(db, 'users', user.uid)),
    getDoc(doc(db, 'organizations', membership.orgId))
  ]);

  return {
    status: 'workspace',
    membership,
    memberships: active,
    orgId: membership.orgId,
    org: orgSnap.exists() ? { id: orgSnap.id, ...orgSnap.data() } : null,
    userProfile: profileSnap.exists() ? profileSnap.data() : null
  };
}

/* ------------------------------------------------------------------ */
/* Live Admin Home data (employer roles only)                          */
/* ------------------------------------------------------------------ */

function sortByDateDesc(items) {
  return [...items].sort((a, b) => {
    const ad = a.date || '';
    const bd = b.date || '';
    if (ad !== bd) return bd.localeCompare(ad);
    const at = a.createdAtDate ? a.createdAtDate.getTime() : 0;
    const bt = b.createdAtDate ? b.createdAtDate.getTime() : 0;
    return bt - at;
  });
}

function sortByTimestampDesc(items) {
  return [...items].sort((a, b) => {
    const at = a.createdAtDate ? a.createdAtDate.getTime() : 0;
    const bt = b.createdAtDate ? b.createdAtDate.getTime() : 0;
    return bt - at;
  });
}

function buildDashboard(org, data) {
  const today = toISODate();
  const employees = data.employees || [];
  const members = data.members || [];
  const trainings = data.trainings || [];
  const trainingProgress = data.trainingProgress || {};
  const tasks = data.tasks || [];
  const rawEvents = data.events || [];
  const notifications = data.notifications || [];
  const activityLog = data.activityLog || [];

  const teamTotal = employees.length;
  const activeCount = employees.filter(e => String(e.status).toLowerCase() === 'active').length;
  const pendingCount = employees.filter(e => ['invited', 'onboarding'].includes(String(e.status).toLowerCase())).length;

  const publishedList = trainings.filter(t => t.status === 'published');
  const publishedTrainings = publishedList.length;
  const draftTrainings = trainings.filter(t => t.status === 'draft').length;

  // Completion is counted from real per-employee module progress for published assignments.
  let trainingCompleted = 0;
  let trainingAssigned = 0;
  for (const emp of employees) {
    const map = trainingProgress[emp.id] || {};
    for (const trn of publishedList) {
      const assignedTo = Array.isArray(trn.assignedTo) ? trn.assignedTo : [];
      if (!assignedTo.includes(emp.id) && !assignedTo.includes('all')) continue;
      trainingAssigned += 1;
      if (map[trn.id] && map[trn.id].completed) trainingCompleted += 1;
    }
  }
  const trainingPct = trainingAssigned > 0 ? Math.round((trainingCompleted / trainingAssigned) * 100) : 0;

  const taskTotal = tasks.length;
  const taskDone = tasks.filter(t => ['done', 'completed'].includes(String(t.status).toLowerCase())).length;
  const taskOpen = taskTotal - taskDone;
  const taskPct = taskTotal > 0 ? Math.round((taskDone / taskTotal) * 100) : 0;

  const upcoming = rawEvents
    .filter(e => e.date && e.date >= today)
    .sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')));
  const nextEvent = upcoming[0] || null;

  const deptCounts = new Map();
  for (const emp of employees) {
    const dept = emp.department || 'Unassigned';
    deptCounts.set(dept, (deptCounts.get(dept) || 0) + 1);
  }
  const departments = [...deptCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const maxDept = departments.reduce((m, d) => Math.max(m, d.count), 0) || 1;
  const deptBreakdown = departments.map(d => ({
    ...d,
    width: Math.round((d.count / maxDept) * 100),
    pct: teamTotal ? Math.round((d.count / teamTotal) * 100) : 0
  }));

  const employeeName = new Map(employees.map(e => [e.id, e.name]));
  const recentActivity = sortByDateDesc(activityLog).slice(0, 5).map(a => ({
    id: a.id,
    type: a.type,
    text: a.text,
    date: a.date,
    empName: a.empId ? (employeeName.get(a.empId) || null) : null
  }));

  const recentNotifications = sortByTimestampDesc(notifications).slice(0, 4).map(n => ({
    id: n.id,
    category: n.category,
    title: n.title,
    detail: n.detail,
    time: n.time || '',
    createdAt: n.createdAtDate ? n.createdAtDate.toISOString() : null
  }));

  return {
    generatedForDate: today,
    team: { total: teamTotal, active: activeCount, pending: pendingCount, memberships: members.length },
    training: {
      completed: trainingCompleted,
      assigned: trainingAssigned,
      pct: trainingPct,
      published: publishedTrainings,
      drafts: draftTrainings,
      total: trainings.length
    },
    tasks: { total: taskTotal, open: taskOpen, done: taskDone, pct: taskPct },
    events: { upcomingCount: upcoming.length, next: nextEvent, upcoming: upcoming.slice(0, 3) },
    departments: deptBreakdown,
    recentActivity,
    recentNotifications,
    totalMembers: members.length
  };
}

function buildCloudState(user, session, data) {
  const { membership, org, userProfile } = session;
  const orgName = (org && org.name) || (userProfile && userProfile.organizationName) || 'My Workspace';
  const accountType = (userProfile && userProfile.accountType) || (org && org.accountType) || 'organization';
  const field = (userProfile && userProfile.field) || (org && org.industry) || '';
  const teamSize = (userProfile && userProfile.teamSize) || (org && org.teamSize) || '';
  const isEmployee = membership.role === 'employee';
  const employees = data ? (data.employees || []) : [];
  const ownEmp = employees.find(e => e.id === membership.employeeId) || null;
  const displayName = (ownEmp && isEmployee && ownEmp.name)
    || (userProfile && userProfile.displayName)
    || membership.displayName
    || user.displayName
    || 'Workspace Member';
  const username = (userProfile && userProfile.username) || deriveUsername(user, displayName);
  const roleTitle = (userProfile && userProfile.roleTitle) || (isEmployee ? 'Team Member' : (accountType === 'organization' ? 'Owner / Administrator' : 'Independent Professional'));
  const email = user.email || membership.email || '';
  const departments = Array.isArray(org && org.departments) && org.departments.length ? org.departments : (accountType === 'individual' ? ['Personal'] : ['General']);
  const teams = Array.isArray(org && org.teams) && org.teams.length ? org.teams : (accountType === 'individual' ? ['Personal'] : ['Core Team']);
  const settings = (org && org.settings) || {};
  const cloudMembers = data ? (data.members || []) : [];

  const appState = {
    schemaVersion: 2,
    cloudMode: true,
    previewMode: false,
    role: isEmployee ? 'employee' : 'employer',
    activeEmployeeId: membership.employeeId || (employees[0] ? employees[0].id : null),
    route: isEmployee ? 'employee_hub' : 'admin_home',
    employeeHomeMode: true,
    collapsedGroups: {},
    theme: 'light',
    sidebarOpen: false,
    mobileMoreOpen: false,
    modal: null,
    toast: null,
    globalSearch: '',
    organization: {
      id: membership.orgId,
      name: orgName,
      industry: field,
      timezone: (org && org.timezone) || '',
      language: (org && org.language) || 'English (EN)',
      phaseMonths: Number(settings.phaseMonths) || 3,
      createdAt: org && org.createdAt && timestampToDate(org.createdAt) ? timestampToDate(org.createdAt).toISOString() : '',
      departments,
      teams,
      accountType,
      teamSize
    },
    employees,
    members: cloudMembers,
    departments: data ? (data.departments || []) : [],
    groups: data ? (data.groups || []) : [],
    projects: data ? (data.projects || []) : [],
    adminProfile: {
      id: membership.employeeId || user.uid,
      name: (ownEmp && ownEmp.name) || displayName,
      initials: (ownEmp && ownEmp.initials) || initialsOf(displayName),
      avatarTone: (ownEmp && ownEmp.avatarTone) || 'navy',
      title: (ownEmp && ownEmp.title) || roleTitle,
      department: (ownEmp && ownEmp.department) || departments[0],
      email,
      phone: (ownEmp && ownEmp.phone) || '',
      location: (ownEmp && ownEmp.location) || ''
    },
    trainings: data ? (data.trainings || []) : [],
    templates: data ? (data.templates || []) : [],
    trainingProgress: data ? (data.trainingProgress || {}) : {},
    growthRecords: data ? (data.growthRecords || {}) : {},
    channels: data ? (data.channels || []) : [],
    messages: data ? (data.messages || []) : [],
    spaces: data ? (data.spaces || []) : [],
    announcements: data ? (data.announcements || []) : [],
    spaceDocs: data ? (data.spaceDocs || []) : [],
    spaceNotes: data ? (data.spaceNotes || []) : [],
    events: data ? (data.events || []) : [],
    tasks: data ? (data.tasks || []) : [],
    notifications: data ? (data.notifications || []) : [],
    kpiConfig: { ...DEFAULT_KPI_CONFIG, ...(settings.kpiConfig || {}) },
    activityLog: data ? (data.activityLog || []) : [],
    notifPrefs: { ...DEFAULT_NOTIF_PREFS, ...(settings.notifPrefs || {}) },
    ui: {
      trainingMode: 'library',
      builderPreview: false,
      builderDraft: null,
      previewProgress: { checkedBlocks: {}, quizDraft: {} }
    },
    cloud: {
      orgId: membership.orgId,
      membership: {
        uid: user.uid,
        role: membership.role,
        employeeId: membership.employeeId ?? null,
        status: membership.status
      },
      memberships: (session.memberships || []).map(m => ({
        orgId: m.orgId,
        role: m.role,
        employeeId: m.employeeId ?? null,
        status: m.status
      })),
      profile: {
        uid: user.uid,
        username,
        displayName,
        email,
        emailVerified: Boolean(user.emailVerified),
        accountType,
        field,
        teamSize,
        roleTitle,
        organizationName: orgName,
        role: membership.role,
        joinedAt: timestampToDate(membership.createdAt) ? timestampToDate(membership.createdAt).toISOString() : null,
        firstName: (userProfile && userProfile.firstName) || '',
        lastName: (userProfile && userProfile.lastName) || '',
        birthDate: (userProfile && userProfile.birthDate) || '',
        gender: (userProfile && userProfile.gender) || '',
        nationality: (userProfile && userProfile.nationality) || '',
        city: (userProfile && userProfile.city) || '',
        professionalTitle: (userProfile && userProfile.professionalTitle) || '',
        professionalField: (userProfile && userProfile.professionalField) || '',
        skills: Array.isArray(userProfile && userProfile.skills) ? userProfile.skills : [],
        certifications: Array.isArray(userProfile && userProfile.certifications) ? userProfile.certifications : [],
        educationLevel: (userProfile && userProfile.educationLevel) || '',
        degree: (userProfile && userProfile.degree) || '',
        fieldOfStudy: (userProfile && userProfile.fieldOfStudy) || '',
        specialization: (userProfile && userProfile.specialization) || '',
        interests: Array.isArray(userProfile && userProfile.interests) ? userProfile.interests : []
      },
      loadedAt: new Date().toISOString(),
      members: cloudMembers,
      dashboard: data ? buildDashboard(org || {}, data) : null
    }
  };

  return appState;
}

/**
 * Spark-mode Growth reconciliation.
 *
 * Employees cannot write organizations/{orgId}/growth/{employeeId} (rules: employer-only),
 * so a completed training module is reflected in their Growth record the next time an
 * employer opens or refreshes the workspace. The cascade is idempotent:
 *  - the module's skill (skillName or category) reaches at least 80%;
 *  - goals linked to the module (goal.trainingId) are marked Completed;
 *  - a `Completed “<title>”` milestone is added.
 */
function mergeSkillLists(...lists) {
  const merged = new Map();
  lists.forEach(list => (Array.isArray(list) ? list : []).forEach(item => {
    const name = typeof item === 'string' ? item.trim() : String((item && item.name) || '').trim();
    if (!name) return;
    const raw = typeof item === 'string' ? 50 : Number(item && item.level);
    const level = Number.isFinite(raw) && raw > 0 ? Math.min(100, Math.round(raw)) : 50;
    const key = name.toLowerCase();
    const prev = merged.get(key);
    if (!prev || level > prev.level) merged.set(key, { name: prev ? prev.name : name, level });
  }));
  return Array.from(merged.values());
}

function skillsEqual(a, b) {
  const listA = Array.isArray(a) ? a : [];
  const listB = Array.isArray(b) ? b : [];
  if (listA.length !== listB.length) return false;
  return listA.every(item => listB.some(other =>
    other && String(other.name || '').toLowerCase() === String(item.name || '').toLowerCase()
    && Number(other.level) === Number(item.level)));
}

/** Ensures every skill acquired via Growth, goals or training also lands on the user's profile. */
async function reconcileOwnSkills(user, session, data) {
  const empId = session.membership.employeeId;
  const profileSkills = (session.userProfile && session.userProfile.skills) || [];
  const ownEmp = empId ? (data.employees || []).find(e => e.id === empId) || null : null;
  const lists = [profileSkills];
  if (ownEmp) lists.push(ownEmp.skills || []);
  if (empId && data.growthRecords && data.growthRecords[empId]) lists.push(data.growthRecords[empId].skills || []);
  const merged = mergeSkillLists(...lists);
  if (skillsEqual(merged, profileSkills)) return;
  try {
    const db = firestore();
    await updateDoc(doc(db, 'users', user.uid), { skills: merged, updatedAt: serverTimestamp() });
    session.userProfile.skills = merged;
    if (ownEmp) ownEmp.skills = merged;
    if (empId) {
      await updateDoc(doc(db, 'organizations', session.orgId, 'employees', empId), {
        skills: merged,
        updatedAt: serverTimestamp()
      }).catch(() => {});
    }
  } catch (err) {
    console.warn('[Worksemble] Own skill sync skipped:', err);
  }
}

function growthCascadeUpdates(data) {
  const today = toISODate();
  const trainings = data.trainings || [];
  const trainingProgress = data.trainingProgress || {};
  const growthRecords = data.growthRecords || {};
  const empIds = new Set((data.employees || []).map(e => e.id));
  // Also cover growth records for people not present in the directory snapshot.
  Object.keys(growthRecords).forEach(id => empIds.add(id));

  const pending = [];
  const employeesById = new Map((data.employees || []).map(e => [e.id, e]));
  for (const empId of empIds) {
    const map = trainingProgress[empId] || {};
    const completed = Object.entries(map).filter(([, rec]) => rec && rec.completed);
    const emp = employeesById.get(empId);
    const empSkills = (emp && Array.isArray(emp.skills)) ? emp.skills : [];
    if (!completed.length && !empSkills.length) continue;

    const base = growthRecords[empId];
    const next = {
      skills: (base && base.skills ? base.skills : []).map(s => ({ ...s })),
      goals: (base && base.goals ? base.goals : []).map(g => ({ ...g })),
      milestones: [...((base && base.milestones) || [])],
      feedback: (base && base.feedback ? base.feedback : []).map(f => ({ ...f }))
    };
    let changed = false;

    // Mirror profile skills from the employee directory into the Growth record first.
    empSkills.forEach(skill => {
      const name = typeof skill === 'string' ? skill.trim() : String((skill && skill.name) || '').trim();
      if (!name) return;
      const raw = typeof skill === 'string' ? 50 : Number(skill.level);
      const level = Number.isFinite(raw) && raw > 0 ? Math.min(100, Math.round(raw)) : 50;
      const existing = next.skills.find(s => String(s.name || '').toLowerCase() === name.toLowerCase());
      if (existing) {
        if (Number(existing.level) < level) { existing.level = level; changed = true; }
      } else {
        next.skills.push({ name, level });
        changed = true;
      }
    });

    for (const [trnId, rec] of completed) {
      const trn = trainings.find(t => t.id === trnId);
      if (!trn) continue;

      const skillName = String(trn.skillName || trn.category || '').trim();
      if (skillName) {
        const existing = next.skills.find(s => String(s.name || '').toLowerCase() === skillName.toLowerCase());
        if (existing) {
          if (Number(existing.level) < 80) { existing.level = 80; changed = true; }
        } else {
          next.skills.push({ name: skillName, level: 80 });
          changed = true;
        }
      }

      next.goals.forEach(goal => {
        if (goal.trainingId === trnId && goal.status !== 'Completed') {
          goal.status = 'Completed';
          goal.completedAt = rec.completedAt || today;
          changed = true;
        }
      });

      const milestone = `Completed “${trn.title}”`;
      if (!next.milestones.includes(milestone)) {
        next.milestones.push(milestone);
        changed = true;
      }
    }

    if (changed) pending.push({ empId, record: next });
  }
  return pending;
}

async function reconcileGrowth(session, data) {
  let pending = [];
  try {
    pending = growthCascadeUpdates(data);
  } catch (err) {
    console.warn('[Worksemble] Growth reconciliation skipped:', err);
    return;
  }
  if (!pending.length) return;
  const tempState = {
    cloud: {
      orgId: session.orgId,
      membership: {
        uid: session.membership.uid,
        role: session.membership.role,
        employeeId: session.membership.employeeId ?? null
      }
    }
  };
  for (const item of pending) {
    try {
      await saveGrowth(tempState, item.empId, item.record);
      const previousNote = data.growthRecords[item.empId] ? data.growthRecords[item.empId].adminCompensationNote : '';
      data.growthRecords[item.empId] = { ...item.record, adminCompensationNote: previousNote || '' };
    } catch (err) {
      console.warn('[Worksemble] Growth reconciliation failed for', item.empId, err);
    }
  }
}

/** Resolves the session and builds the full live state (throws on network/permission errors). */
export async function loadWorkspace(user) {
  const session = await resolveSession(user);
  if (session.status !== 'workspace') return session;

  const isEmployee = session.membership.role === 'employee';
  const data = isEmployee
    ? await fetchEmployeeData(session.orgId, user.uid, session.membership.employeeId)
    : await fetchEmployerData(session.orgId, user.uid);
  if (!isEmployee) {
    await reconcileGrowth(session, data);
  }
  try {
    await reconcileOwnSkills(user, session, data);
  } catch (err) {
    console.warn('[Worksemble] Own skill sync skipped:', err);
  }
  const appState = buildCloudState(user, session, data);

  return {
    ...session,
    status: 'workspace',
    role: appState.role,
    data,
    appState
  };
}

/** Refreshes only the Firestore data for an existing workspace state (used by the Refresh button). */
export async function refreshWorkspaceState(user, currentState) {
  const result = await loadWorkspace(user);
  if (result.status !== 'workspace') return result;
  // Keep local UI preferences (theme, collapsed groups, route when still valid, open views/filters).
  const prev = currentState || {};
  const next = result.appState;
  next.theme = prev.theme || next.theme;
  next.collapsedGroups = prev.collapsedGroups || {};
  if (prev.route && isRouteAllowed(next.cloud.membership.role, prev.route)) {
    next.route = prev.route;
  }
  if (prev.ui && typeof prev.ui === 'object') {
    next.ui = { ...next.ui, ...prev.ui };
  }
  return result;
}

/** Deterministic avatar tone helper for generated avatars. */
export function toneForId(id) {
  const str = String(id || '');
  let sum = 0;
  for (let i = 0; i < str.length; i++) sum += str.charCodeAt(i);
  return AVATAR_TONES[sum % AVATAR_TONES.length];
}
