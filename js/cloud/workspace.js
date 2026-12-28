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
  updateDoc,
  where,
  writeBatch
} from 'firebase/firestore';
import { requireFirebase } from './firebase.js';
import { reserveUsername, commitWithUsername } from './usernames.js';
import { isValidUsername } from './profile-model.ts';
import { fetchEmployerData, fetchEmployeeData, saveGrowth } from './data.js';
import { fetchAccess, findPending, rememberWorkspace, rememberedWorkspace } from './joining.ts';
import { stageProfile, withMembership } from './registration.js';
import { tr, locale } from '../i18n/i18n.ts';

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
  if (diff <= 0) return tr('Just now');
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return tr('Just now');
  if (mins < 60) return tr('{0}m ago', mins);
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return tr('{0}h ago', hrs);
  const days = Math.floor(hrs / 24);
  if (days === 1) return tr('Yesterday');
  if (days < 7) return tr('{0}d ago', days);
  return date.toLocaleDateString(locale(), { month: 'short', day: 'numeric' });
}

/* ------------------------------------------------------------------ */
/* Sign-up: create organization/personal workspace                     */
/* ------------------------------------------------------------------ */

/**
 * Creates everything a new account needs in ONE atomic batch:
 *   users/{uid}                                  private profile
 *   usernames/{username}                         unique username reservation
 *   organizations/{orgId}                        organization or personal workspace
 *   organizations/{orgId}/members/{uid}          owner membership (authorization source of truth)
 *   organizations/{orgId}/employees/{employeeId} directory record
 *
 * Either all of it exists or none of it does. If the write fails after Firebase Auth created
 * the account, calling this again (retry button, or the next sign-in) finishes the setup.
 * An account that already has an active membership only gets its missing profile.
 */
export async function createWorkspaceForUser(user, input) {
  const db = firestore();
  const uid = user.uid;
  const email = String(user.email || input.email || '').trim().toLowerCase();
  const clean = key => String(input[key] || '').trim();
  const firstName = clean('firstName');
  const lastName = clean('lastName');
  const fullName = `${firstName} ${lastName}`.trim();
  const field = clean('field');
  const roleTitleInput = clean('roleTitle');

  const profileRef = doc(db, 'users', uid);
  const [profileSnap, memberships] = await Promise.all([getDoc(profileRef), findMemberships(uid)]);
  const profile = profileSnap.exists() ? profileSnap.data() : null;
  const membership = memberships.find(m => m.status === 'active') || null;

  // The account type never changes once the profile exists.
  const accountType = (profile && profile.accountType) || (input.accountType === 'individual' ? 'individual' : 'organization');
  const isOrg = accountType === 'organization';
  const teamSize = clean('teamSize') || (isOrg ? '' : 'Just me (1)');
  const roleTitle = roleTitleInput || (isOrg ? 'Owner / Administrator' : 'Independent Professional');

  const batch = writeBatch(db);
  let entry;
  if (membership) {
    const orgSnap = await getDoc(doc(db, 'organizations', membership.orgId));
    entry = {
      orgId: membership.orgId,
      orgName: orgSnap.exists() ? (orgSnap.data().name || '') : '',
      role: membership.role,
      employeeId: membership.employeeId ?? null,
      status: 'active'
    };
  } else {
    const orgRef = doc(collection(db, 'organizations'));
    entry = {
      orgId: orgRef.id,
      orgName: isOrg ? clean('organizationName') : fullName.slice(0, 100),
      role: 'owner',
      employeeId: `emp_${uid.slice(0, 10)}`,
      status: 'active'
    };
    const departments = isOrg ? ['General'] : ['Personal'];
    const teams = isOrg ? ['Core Team'] : ['Personal'];
    batch.set(orgRef, {
      name: entry.orgName,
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
    batch.set(doc(orgRef, 'members', uid), {
      uid,
      email,
      displayName: fullName,
      role: 'owner',
      employeeId: entry.employeeId,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: uid
    });
    batch.set(doc(orgRef, 'employees', entry.employeeId), {
      id: entry.employeeId,
      name: fullName.slice(0, 120),
      initials: initialsOf(fullName),
      avatarTone: 'navy',
      title: roleTitle,
      department: departments[0],
      team: teams[0],
      email,
      phone: '',
      location: '',
      roleLevel: 'Owner',
      status: 'Active',
      joined: toISODate(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  }

  await stageProfile(batch, user, profile, input, {
    accountType,
    field,
    teamSize,
    roleTitle,
    organizationName: entry.orgName,
    memberships: withMembership(profile, entry)
  })();
  rememberWorkspace(uid, entry.orgId);
  return { orgId: entry.orgId, employeeId: entry.employeeId, accountType, orgName: entry.orgName, reused: Boolean(membership) };
}

/** Accounts created before unique usernames existed reserve theirs on the next visit, if it is free. */
async function reserveLegacyUsername(user, profile) {
  if (!profile || profile.usernameLower || !isValidUsername(profile.username)) return;
  try {
    const db = firestore();
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', user.uid), {
      ...reserveUsername(batch, profile.username),
      updatedAt: serverTimestamp()
    });
    await commitWithUsername(batch, profile.username);
    profile.usernameLower = profile.username.toLowerCase();
  } catch (err) {
    console.warn('[Worksemble] Existing username could not be reserved; it must be changed on the next profile save:', err);
  }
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
  const profileSnap = await getDoc(doc(db, 'users', user.uid));
  const userProfile = profileSnap.exists() ? profileSnap.data() : null;
  const pending = await findPending(user.uid, userProfile);
  if (!active.length) {
    if (pending) return { status: 'waiting', memberships, userProfile, pending };
    return { status: memberships.length ? 'disabled' : 'onboarding', memberships, userProfile };
  }

  // Several workspaces: the one opened last on this device, otherwise the one with the highest role.
  const roleRank = { owner: 0, admin: 1, manager: 2, employee: 3 };
  active.sort((a, b) => (roleRank[a.role] ?? 9) - (roleRank[b.role] ?? 9));
  const last = rememberedWorkspace(user.uid);
  const membership = active.find(m => m.orgId === last) || active[0];

  const orgs = await Promise.all(active.map(m => getDoc(doc(db, 'organizations', m.orgId))
    .then(snap => (snap.exists() ? { id: snap.id, ...snap.data() } : null))
    .catch(err => { if (m === membership) throw err; return null; })));
  const org = orgs[active.indexOf(membership)];

  // Every account needs a profile. If it is missing, collect it before opening the workspace.
  if (!userProfile) {
    const accountType = membership.role === 'owner' && org ? org.accountType : 'individual';
    return { status: 'onboarding', profileOnly: true, memberships: active, userProfile: { accountType } };
  }

  return {
    status: 'workspace',
    membership,
    memberships: active,
    workspaces: active.map((m, i) => ({ orgId: m.orgId, name: (orgs[i] && orgs[i].name) || '', role: m.role })),
    pending,
    orgId: membership.orgId,
    org,
    userProfile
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
      // Describes the workspace; the person's own account type is cloud.profile.accountType.
      accountType: (org && org.accountType) || accountType,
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
      location: (ownEmp && ownEmp.location) || '',
      photoURL: (userProfile && userProfile.photoURL) || ''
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
      workspaces: session.workspaces || [],
      pending: session.pending || null,
      access: session.access || { invites: [], requests: [] },
      memberships: (session.memberships || []).map(m => ({
        orgId: m.orgId,
        role: m.role,
        employeeId: m.employeeId ?? null,
        status: m.status
      })),
      profile: {
        uid: user.uid,
        username,
        usernameLower: (userProfile && userProfile.usernameLower) || '',
        photoURL: (userProfile && userProfile.photoURL) || '',
        displayName,
        email,
        emailVerified: Boolean(user.emailVerified),
        accountType,
        field: (userProfile && userProfile.field) || '',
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

  await reserveLegacyUsername(user, session.userProfile);
  const isEmployee = session.membership.role === 'employee';
  const data = isEmployee
    ? await fetchEmployeeData(session.orgId, user.uid, session.membership.employeeId)
    : await fetchEmployerData(session.orgId, user.uid);
  if (!isEmployee) {
    await reconcileGrowth(session, data);
  }
  if (['owner', 'admin'].includes(session.membership.role)) {
    session.access = await fetchAccess(session.orgId).catch(err => {
      console.warn('[Worksemble] Invitations could not be read:', err);
      return null;
    });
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
