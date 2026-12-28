/* Worksemble Firestore data layer (Spark-compatible, client writes guarded by firestore.rules).
 *
 * Reads:
 *  - fetchEmployerData(orgId, uid): full tenant view for owner/admin/manager roles.
 *  - fetchEmployeeData(orgId, uid, employeeId): least-privilege view for employees
 *    (directory, published trainings assigned to them, own progress/growth/tasks/activity,
 *     accessible spaces & channels with their content, events, visible notifications).
 *
 * Writes:
 *  - every helper writes exactly the fields validated by firestore.rules. Rules are the
 *    security boundary; UI validation is only a convenience.
 */
import { answerKey } from '../modules/exercise-logic.ts';
import { cleanLook } from '../modules/look.ts';
import { ROUTED, needsParts, stepChecks, trainingParts, trainingProblem } from '../modules/paths.ts';
import { cleanLink, cleanLocations, cleanPlace } from '../modules/places.ts';
import { cleanColor } from '../modules/event-view.ts';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  deleteDoc,
  where,
  writeBatch
} from 'firebase/firestore';
import { requireFirebase } from './firebase.js';
import { reserveUsername, commitWithUsername } from './usernames.js';
import { tr, locale } from '../i18n/i18n.ts';

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

const db = () => requireFirebase().db;
const col = (orgId, ...seg) => collection(db(), 'organizations', orgId, ...seg);
const ref = (orgId, ...seg) => doc(db(), 'organizations', orgId, ...seg);
// Shared classic module (js/training-model.js) loaded before this ES module in the browser.
const trainingModel = () => window.Worksemble.TrainingModel;

function plain(value) {
  return JSON.parse(JSON.stringify(value === undefined ? null : value));
}

function makeId(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function dateToISO(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function todayISO() {
  return dateToISO(new Date());
}

function isISODate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function addDaysISO(days) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return dateToISO(d);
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

function isoFromTimestamp(value) {
  const d = timestampToDate(value);
  return d ? dateToISO(d) : '';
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

function timeLabel(date) {
  if (!date) return '';
  return date.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hour12: false });
}

function initialsOf(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'WS';
  return parts.slice(0, 2).map(p => p[0].toUpperCase()).join('');
}

function ctx(state) {
  const cloud = (state && state.cloud) || {};
  const membership = cloud.membership || {};
  const profile = cloud.profile || {};
  return {
    orgId: cloud.orgId,
    uid: membership.uid || profile.uid,
    role: membership.role || profile.role || 'employee',
    employeeId: membership.employeeId ?? null
  };
}

function isEmployerRole(role) {
  return role === 'owner' || role === 'admin' || role === 'manager';
}

function isAdminRole(role) {
  return role === 'owner' || role === 'admin';
}

// Friendly pre-checks so the UI fails with a readable message before Firestore rules deny the write.
function requireEmployer(role, message) {
  if (!isEmployerRole(role)) {
    throw new Error(message || tr('Only workspace owners, admins or managers can do this.'));
  }
}

function requireAdmin(role, message) {
  if (!isAdminRole(role)) {
    throw new Error(message || tr('Only workspace owners and admins can do this.'));
  }
}

/* ------------------------------------------------------------------ */
/* Mappers: Firestore documents -> prototype state shapes              */
/* ------------------------------------------------------------------ */

export function mapEmployee(emp) {
  const name = emp.name || 'Unnamed member';
  return {
    id: emp.id,
    name,
    initials: emp.initials || initialsOf(name),
    avatarTone: emp.avatarTone || 'blue',
    photoURL: emp.photoURL || '',
    title: emp.title || '',
    department: emp.department || '',
    team: emp.team || '',
    email: emp.email || '',
    phone: emp.phone || '',
    location: emp.location || '',
    roleLevel: emp.roleLevel || 'Employee',
    status: emp.status || 'Active',
    joined: emp.joined || '',
    skills: Array.isArray(emp.skills) ? plain(emp.skills) : [],
    certifications: Array.isArray(emp.certifications) ? plain(emp.certifications) : []
  };
}

function mapMember(m) {
  return {
    id: m.id,
    uid: m.uid || m.id,
    displayName: m.displayName || '',
    email: m.email || '',
    role: m.role || 'employee',
    status: m.status || 'active',
    employeeId: m.employeeId ?? null
  };
}

function mapTraining(t, grading) {
  // Legacy seeded trainings kept quiz keys out of the public document. Employers may read
  // grading/current, so restore the key in memory; saving the module persists it for employees.
  const answers = grading && grading.answers && typeof grading.answers === 'object' ? grading.answers : null;
  const restore = b => (b && b.type === 'quiz' && typeof b.correctIndex !== 'number' && answers && typeof answers[b.id] === 'number')
    ? { ...b, correctIndex: answers[b.id] }
    : b;
  const modules = trainingModel().normalizeModules(t).map(m => ({ ...m, blocks: m.blocks.map(restore) }));
  const blocks = trainingModel().flattenModules(modules);
  return {
    id: t.id,
    title: t.title || tr('Untitled training'),
    description: t.description || '',
    category: t.category || '',
    department: t.department || 'All Departments',
    skillName: t.skillName || '',
    durationMin: Number(t.durationMin) || 5,
    look: cleanLook(t.look),
    dueDate: t.dueDate || null,
    status: t.status || 'draft',
    assignedTo: Array.isArray(t.assignedTo) ? t.assignedTo : [],
    routed: t.routed === ROUTED, // its paths are in the private grading map
    updatedAt: isoFromTimestamp(t.updatedAt) || (typeof t.updatedAt === 'string' ? t.updatedAt : ''),
    modules,
    blocks
  };
}

function mapTemplate(t) {
  const modules = trainingModel().normalizeModules(t);
  return {
    id: t.id,
    title: t.title || tr('Untitled template'),
    industry: t.industry || 'Cross-Industry',
    type: t.type || 'Onboarding',
    durationMin: Number(t.durationMin) || 5,
    look: cleanLook(t.look),
    summary: t.summary || '',
    modules,
    blocks: trainingModel().flattenModules(modules)
  };
}

function mapProgress(m) {
  const checkedBlocks = m.checkedBlocks && typeof m.checkedBlocks === 'object' ? plain(m.checkedBlocks) : {};
  const quizDraft = m.quizDraft && typeof m.quizDraft === 'object' ? plain(m.quizDraft) : {};
  // A completed training with paths keeps its answers in parts, as the rules checked them.
  (Array.isArray(m.parts) ? m.parts : []).forEach(part => {
    Object.assign(checkedBlocks, plain(part.checks || {}));
    Object.assign(quizDraft, plain(part.answers || {}));
  });
  return {
    completed: !!m.completed,
    score: m.score ?? null,
    completedAt: m.completedAt || null,
    checkedBlocks,
    quizDraft,
    startedAt: m.startedAt || null
  };
}

function mapGrowth(g) {
  const data = g || {};
  return {
    skills: Array.isArray(data.skills) ? plain(data.skills) : [],
    goals: Array.isArray(data.goals) ? plain(data.goals) : [],
    milestones: Array.isArray(data.milestones) ? plain(data.milestones) : [],
    feedback: Array.isArray(data.feedback) ? plain(data.feedback) : [],
    adminCompensationNote: ''
  };
}

function spaceAccessLabel(access, value) {
  switch (access) {
    case 'all': return 'Public Company';
    case 'leads': return 'Operations & Leads';
    case 'department': return value || 'Department';
    case 'team': return `${value || 'Team'} Team`;
    default: return access || 'Public Company';
  }
}

function mapSpace(s) {
  return {
    id: s.id,
    name: s.name || 'Shared Space',
    access: spaceAccessLabel(s.access, s.accessValue),
    accessKey: s.access || 'all',
    accessValue: s.accessValue || null,
    description: s.description || ''
  };
}

function mapDepartment(d) {
  return {
    id: d.id,
    name: d.name || '',
    description: d.description || '',
    createdBy: d.createdBy || null
  };
}

function mapGroup(g) {
  return {
    id: g.id,
    name: g.name || '',
    description: g.description || '',
    memberEmployeeIds: Array.isArray(g.memberEmployeeIds) ? g.memberEmployeeIds : [],
    createdBy: g.createdBy || null
  };
}

function mapProject(p) {
  return {
    id: p.id,
    name: p.name || '',
    description: p.description || '',
    status: p.status || 'active',
    memberEmployeeIds: Array.isArray(p.memberEmployeeIds) ? p.memberEmployeeIds : [],
    memberRoles: p.memberRoles && typeof p.memberRoles === 'object' ? plain(p.memberRoles) : {},
    createdBy: p.createdBy || null
  };
}

function mapAnnouncement(a, spaceId) {
  const created = timestampToDate(a.createdAt);
  return {
    id: a.id,
    spaceId: a.spaceId || spaceId,
    title: a.title || '',
    body: a.body || '',
    author: a.author || 'Workspace Admin',
    date: a.date || (created ? dateToISO(created) : todayISO()),
    pinned: !!a.pinned,
    createdAtDate: created
  };
}

function mapSpaceDoc(d, spaceId) {
  const created = timestampToDate(d.createdAt);
  return {
    id: d.id,
    spaceId: d.spaceId || spaceId,
    folder: d.folder || 'General',
    title: d.title || '',
    updated: d.updated || (created ? dateToISO(created) : todayISO()),
    format: d.format || 'Document',
    createdAtDate: created
  };
}

function mapSpaceNote(n, spaceId) {
  const created = timestampToDate(n.createdAt);
  return {
    id: n.id,
    spaceId: n.spaceId || spaceId,
    title: n.title || '',
    body: n.body || '',
    author: n.author || 'Workspace Member',
    date: n.date || (created ? dateToISO(created) : todayISO()),
    createdAtDate: created
  };
}

function mapSpaceFolder(f, spaceId) {
  const created = timestampToDate(f.createdAt);
  return {
    id: f.id,
    spaceId: f.spaceId || spaceId,
    name: f.name || 'Folder',
    parentId: f.parentId ?? null,
    createdAtDate: created
  };
}

function mapChannel(c) {
  const memberEmployeeIds = Array.isArray(c.memberEmployeeIds) ? c.memberEmployeeIds : [];
  return {
    id: c.id,
    name: c.name || 'channel',
    kind: c.kind === 'Direct Message' ? 'Direct Message' : c.kind === 'Group Chat' ? 'Group Chat' : 'Team Channel',
    topic: c.topic || '',
    isOrgWide: !!c.isOrgWide,
    memberEmployeeIds,
    members: c.isOrgWide ? ['all'] : memberEmployeeIds,
    peerId: c.peerId || null,
    pinnedMessageIds: Array.isArray(c.pinnedMessageIds) ? c.pinnedMessageIds : []
  };
}

function mapMessage(m, channelId) {
  const created = timestampToDate(m.createdAt);
  const attachment = m.attachment
    ? (typeof m.attachment === 'string' ? m.attachment : (m.attachment.name || null))
    : null;
  return {
    id: m.id,
    channelId: m.channelId || channelId,
    senderUid: m.senderUid || null,
    senderEmployeeId: m.senderEmployeeId ?? null,
    senderName: m.senderName || 'Member',
    senderRole: m.senderRole || '',
    time: timeLabel(created) || (typeof m.time === 'string' ? m.time : ''),
    text: m.text || '',
    attachment,
    replyTo: m.replyTo || null,
    createdAtDate: created
  };
}

/** Only web addresses are ever shown as a link. */
function safeLink(link) {
  try { return cleanLink(link); } catch { return ''; }
}

function mapEvent(e) {
  return {
    id: e.id,
    title: e.title || tr('Untitled event'),
    type: e.type || 'group_meeting',
    date: e.date || '',
    start: e.start || '',
    end: e.end || '',
    location: e.location || '',
    place: cleanPlace(e.place),
    link: safeLink(e.link),
    color: cleanColor(e.color),
    recurrence: e.recurrence || 'One-time',
    participants: Array.isArray(e.participants) ? e.participants : [],
    audienceGroupIds: Array.isArray(e.audienceGroupIds) ? e.audienceGroupIds : [],
    audienceDepartmentIds: Array.isArray(e.audienceDepartmentIds) ? e.audienceDepartmentIds : [],
    description: e.description || ''
  };
}

function mapTask(t) {
  return {
    id: t.id,
    title: t.title || tr('Untitled task'),
    description: t.description || '',
    assigneeId: t.assigneeId ?? null,
    team: t.team || '',
    priority: t.priority || 'normal',
    status: t.status || 'todo',
    deadline: t.deadline || '',
    createdAt: isoFromTimestamp(t.createdAtTs) || (typeof t.createdAt === 'string' ? t.createdAt : ''),
    completedAt: t.completedAt || null
  };
}

function mapNotification(n, read) {
  const created = timestampToDate(n.createdAt);
  const visibleTo = n.visibleTo || (n.audience === 'employer' ? 'employer' : n.audience === 'employee' ? 'employee' : 'all');
  return {
    id: n.id,
    category: n.category || 'Update',
    title: n.title || '',
    detail: n.detail || '',
    route: n.route || 'notifications',
    targetId: n.targetId ?? null,
    visibleTo,
    audience: visibleTo === 'employer' ? 'employer' : visibleTo === 'employee' ? 'employee' : 'all',
    recipientEmployeeId: n.recipientEmployeeId ?? null,
    time: relativeTimeLabel(created) || (typeof n.time === 'string' ? n.time : ''),
    createdAtISO: created ? created.toISOString() : null,
    createdAtDate: created,
    read: !!read
  };
}

function mapActivity(a) {
  const created = timestampToDate(a.createdAt);
  return {
    id: a.id,
    empId: a.empId ?? null,
    type: a.type || 'system',
    text: a.text || '',
    date: a.date || (created ? dateToISO(created) : todayISO()),
    createdAtDate: created
  };
}

function sortActivity(items) {
  return [...items].sort((a, b) => {
    if (a.date !== b.date) return String(b.date).localeCompare(String(a.date));
    const at = a.createdAtDate ? a.createdAtDate.getTime() : 0;
    const bt = b.createdAtDate ? b.createdAtDate.getTime() : 0;
    return bt - at;
  });
}

function sortNotifications(items) {
  return [...items].sort((a, b) => {
    const at = a.createdAtDate ? a.createdAtDate.getTime() : 0;
    const bt = b.createdAtDate ? b.createdAtDate.getTime() : 0;
    return bt - at;
  });
}

/* ------------------------------------------------------------------ */
/* Shared subcollection readers                                        */
/* ------------------------------------------------------------------ */

async function readSpaceContent(orgId, rawSpaces) {
  const announcements = [];
  const spaceDocs = [];
  const spaceNotes = [];
  const spaceFolders = [];
  const safe = p => p.catch(() => ({ docs: [] }));

  await Promise.all(rawSpaces.map(async sp => {
    const [annSnap, docSnap, noteSnap, folderSnap] = await Promise.all([
      safe(getDocs(col(orgId, 'spaces', sp.id, 'announcements'))),
      safe(getDocs(col(orgId, 'spaces', sp.id, 'docs'))),
      safe(getDocs(col(orgId, 'spaces', sp.id, 'notes'))),
      safe(getDocs(col(orgId, 'spaces', sp.id, 'folders')))
    ]);
    annSnap.docs.forEach(d => announcements.push(mapAnnouncement({ id: d.id, ...d.data() }, sp.id)));
    docSnap.docs.forEach(d => spaceDocs.push(mapSpaceDoc({ id: d.id, ...d.data() }, sp.id)));
    noteSnap.docs.forEach(d => spaceNotes.push(mapSpaceNote({ id: d.id, ...d.data() }, sp.id)));
    folderSnap.docs.forEach(d => spaceFolders.push(mapSpaceFolder({ id: d.id, ...d.data() }, sp.id)));
  }));

  announcements.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return String(b.date).localeCompare(String(a.date));
  });
  spaceDocs.sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
  spaceNotes.sort((a, b) => {
    const ad = a.date || '';
    const bd = b.date || '';
    if (ad !== bd) return bd.localeCompare(ad);
    const at = a.createdAtDate ? a.createdAtDate.getTime() : 0;
    const bt = b.createdAtDate ? b.createdAtDate.getTime() : 0;
    return bt - at;
  });
  return { announcements, spaceDocs, spaceNotes, spaceFolders };
}

async function readChannelMessages(orgId, rawChannels) {
  const messages = [];
  const safe = p => p.catch(() => ({ docs: [] }));
  await Promise.all(rawChannels.map(async ch => {
    const snap = await safe(getDocs(col(orgId, 'channels', ch.id, 'messages')));
    snap.docs.forEach(d => messages.push(mapMessage({ id: d.id, ...d.data() }, ch.id)));
  }));
  messages.sort((a, b) => {
    const at = a.createdAtDate ? a.createdAtDate.getTime() : 0;
    const bt = b.createdAtDate ? b.createdAtDate.getTime() : 0;
    return at - bt;
  });
  return messages;
}

async function readNotificationMarks(orgId, uid, rawNotifications) {
  return Promise.all(rawNotifications.map(n =>
    getDoc(ref(orgId, 'notifications', n.id, 'reads', uid))
      .then(s => (s.exists() ? true : false))
      .catch(() => false)
  ));
}

function dedupeDocs(snaps) {
  const map = new Map();
  snaps.forEach(snap => {
    (snap && snap.docs ? snap.docs : []).forEach(d => map.set(d.id, { id: d.id, ...d.data() }));
  });
  return [...map.values()];
}

/* ------------------------------------------------------------------ */
/* Employer (owner/admin/manager) workspace read                       */
/* ------------------------------------------------------------------ */

export async function fetchEmployerData(orgId, uid) {
  const [empSnap, memberSnap, trainingSnap, templateSnap, growthSnap, spaceSnap, channelSnap, eventSnap, taskSnap, notifSnap, activitySnap, deptSnap, groupSnap, projSnap, hrSnap] = await Promise.all([
    getDocs(col(orgId, 'employees')),
    getDocs(col(orgId, 'members')),
    getDocs(col(orgId, 'trainings')),
    getDocs(col(orgId, 'templates')),
    getDocs(col(orgId, 'growth')),
    getDocs(col(orgId, 'spaces')),
    getDocs(col(orgId, 'channels')),
    getDocs(col(orgId, 'events')),
    getDocs(col(orgId, 'tasks')),
    getDocs(col(orgId, 'notifications')),
    getDocs(col(orgId, 'activityLog')),
    getDocs(col(orgId, 'departments')),
    getDocs(col(orgId, 'groups')),
    getDocs(col(orgId, 'projects')),
    getDocs(col(orgId, 'hrPrivate')).catch(() => ({ docs: [] }))
  ]);

  const employees = empSnap.docs.map(d => mapEmployee({ id: d.id, ...d.data() }));
  const members = memberSnap.docs.map(d => mapMember({ id: d.id, ...d.data() }));

  const trainingsRaw = trainingSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  const gradings = await Promise.all(trainingsRaw.map(t =>
    getDoc(ref(orgId, 'trainings', t.id, 'grading', 'current'))
      .then(s => (s.exists() ? s.data() : null))
      .catch(() => null)
  ));
  const trainings = trainingsRaw.map((t, i) => mapTraining(t, gradings[i]));
  const templates = templateSnap.docs.map(d => mapTemplate({ id: d.id, ...d.data() }));

  // Per-employee module progress lives in trainingProgress/{empId}/modules/{trainingId}.
  const trainingProgress = {};
  await Promise.all(employees.map(async emp => {
    const map = {};
    try {
      const snap = await getDocs(col(orgId, 'trainingProgress', emp.id, 'modules'));
      snap.docs.forEach(d => { map[d.id] = mapProgress({ id: d.id, ...d.data() }); });
    } catch (err) {
      console.warn('[Worksemble] Could not read training progress for', emp.id, err);
    }
    trainingProgress[emp.id] = map;
  }));

  const hrById = {};
  hrSnap.docs.forEach(d => { hrById[d.id] = d.data().compensationNote || ''; });
  const growthRecords = {};
  growthSnap.docs.forEach(d => { growthRecords[d.id] = mapGrowth(d.data()); });
  employees.forEach(emp => {
    growthRecords[emp.id] ||= mapGrowth({}); // people who joined with the workspace link have none yet
    if (hrById[emp.id]) growthRecords[emp.id].adminCompensationNote = hrById[emp.id] || '';
  });

  const spacesRaw = spaceSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  const spaces = spacesRaw.map(mapSpace);
  const channelsRaw = channelSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  const channels = channelsRaw.map(mapChannel);

  const [spaceContent, messages, rawNotifs, activity] = await Promise.all([
    readSpaceContent(orgId, spacesRaw),
    readChannelMessages(orgId, channelsRaw),
    Promise.resolve(notifSnap.docs.map(d => ({ id: d.id, ...d.data() }))),
    Promise.resolve(activitySnap.docs.map(d => mapActivity({ id: d.id, ...d.data() })))
  ]);

  const marks = await readNotificationMarks(orgId, uid, rawNotifs);
  const notifications = sortNotifications(rawNotifs.map((n, i) => mapNotification(n, marks[i])));

  return {
    employees,
    members,
    trainings,
    templates,
    trainingProgress,
    growthRecords,
    spaces,
    announcements: spaceContent.announcements,
    spaceDocs: spaceContent.spaceDocs,
    spaceNotes: spaceContent.spaceNotes,
    spaceFolders: spaceContent.spaceFolders,
    channels,
    messages,
    events: eventSnap.docs.map(d => mapEvent({ id: d.id, ...d.data() })),
    tasks: taskSnap.docs.map(d => mapTask({ id: d.id, ...d.data() })),
    departments: deptSnap.docs.map(d => mapDepartment({ id: d.id, ...d.data() })),
    groups: groupSnap.docs.map(d => mapGroup({ id: d.id, ...d.data() })),
    projects: projSnap.docs.map(d => mapProject({ id: d.id, ...d.data() })),
    notifications,
    activityLog: sortActivity(activity)
  };
}

/* ------------------------------------------------------------------ */
/* Employee workspace read (least privilege, query-constrained)        */
/* ------------------------------------------------------------------ */

export async function fetchEmployeeData(orgId, uid, employeeId) {
  const empSnap = await getDocs(col(orgId, 'employees'));
  const employeeDocs = empSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  const employees = employeeDocs.map(mapEmployee);
  const ownRaw = employeeDocs.find(e => e.id === employeeId) || null;
  const ownDept = ownRaw ? ownRaw.department : '';
  const ownTeam = ownRaw ? ownRaw.team : '';

  const emptySnap = Promise.resolve({ docs: [] });
  const hasEmp = Boolean(employeeId);

  const [
    trnMineSnap, trnAllSnap, modSnap, growthSnap,
    spacesAllSnap, spacesDeptSnap, spacesTeamSnap,
    channelsOrgSnap, channelsMineSnap,
    eventSnap, taskSnap, notifAllSnap, notifEmpSnap, activitySnap, deptSnap, groupSnap, projSnap
  ] = await Promise.all([
    hasEmp ? getDocs(query(col(orgId, 'trainings'), where('status', '==', 'published'), where('assignedTo', 'array-contains', employeeId))) : emptySnap,
    getDocs(query(col(orgId, 'trainings'), where('status', '==', 'published'), where('assignedTo', 'array-contains', 'all'))),
    hasEmp ? getDocs(col(orgId, 'trainingProgress', employeeId, 'modules')) : emptySnap,
    hasEmp ? getDoc(ref(orgId, 'growth', employeeId)).catch(() => null) : Promise.resolve(null),
    getDocs(query(col(orgId, 'spaces'), where('access', '==', 'all'))),
    ownDept ? getDocs(query(col(orgId, 'spaces'), where('access', '==', 'department'), where('accessValue', '==', ownDept))) : emptySnap,
    ownTeam ? getDocs(query(col(orgId, 'spaces'), where('access', '==', 'team'), where('accessValue', '==', ownTeam))) : emptySnap,
    getDocs(query(col(orgId, 'channels'), where('isOrgWide', '==', true))),
    hasEmp ? getDocs(query(col(orgId, 'channels'), where('memberEmployeeIds', 'array-contains', employeeId))) : emptySnap,
    getDocs(col(orgId, 'events')),
    hasEmp ? getDocs(query(col(orgId, 'tasks'), where('assigneeId', '==', employeeId))) : emptySnap,
    getDocs(query(col(orgId, 'notifications'), where('visibleTo', '==', 'all'), orderBy('createdAt', 'desc'))),
    hasEmp ? getDocs(query(col(orgId, 'notifications'), where('visibleTo', '==', 'employee'), where('recipientEmployeeId', '==', employeeId), orderBy('createdAt', 'desc'))) : emptySnap,
    hasEmp ? getDocs(query(col(orgId, 'activityLog'), where('empId', '==', employeeId))) : emptySnap,
    getDocs(col(orgId, 'departments')),
    getDocs(col(orgId, 'groups')),
    getDocs(col(orgId, 'projects'))
  ]);

  const trainings = dedupeDocs([trnMineSnap, trnAllSnap]).map(t => mapTraining(t, null));

  const trainingProgress = {};
  if (hasEmp) {
    const map = {};
    modSnap.docs.forEach(d => { map[d.id] = mapProgress({ id: d.id, ...d.data() }); });
    trainingProgress[employeeId] = map;
  }

  const growthRecords = {};
  if (hasEmp) {
    growthRecords[employeeId] = growthSnap && growthSnap.exists() ? mapGrowth(growthSnap.data()) : mapGrowth({});
  }

  let spacesRaw = dedupeDocs([spacesAllSnap, spacesDeptSnap, spacesTeamSnap]);
  // Dedupe may lose raw shape only if a space matches several queries; it keeps the doc data.
  const spaces = spacesRaw.map(mapSpace);

  let channelsRaw = dedupeDocs([channelsOrgSnap, channelsMineSnap]);
  const channels = channelsRaw.map(mapChannel);

  const [spaceContent, messages, rawNotifs] = await Promise.all([
    readSpaceContent(orgId, spacesRaw),
    readChannelMessages(orgId, channelsRaw),
    Promise.resolve(dedupeDocs([notifAllSnap, notifEmpSnap]))
  ]);
  const marks = await readNotificationMarks(orgId, uid, rawNotifs);
  const notifications = sortNotifications(rawNotifs.map((n, i) => mapNotification(n, marks[i])));

  return {
    employees,
    members: [],
    trainings,
    templates: [],
    trainingProgress,
    growthRecords,
    spaces,
    announcements: spaceContent.announcements,
    spaceDocs: spaceContent.spaceDocs,
    spaceNotes: spaceContent.spaceNotes,
    spaceFolders: spaceContent.spaceFolders,
    channels,
    messages,
    events: eventSnap.docs.map(d => mapEvent({ id: d.id, ...d.data() })),
    tasks: taskSnap.docs.map(d => mapTask({ id: d.id, ...d.data() })),
    departments: deptSnap.docs.map(d => mapDepartment({ id: d.id, ...d.data() })),
    groups: groupSnap.docs.map(d => mapGroup({ id: d.id, ...d.data() })),
    projects: projSnap.docs.map(d => mapProject({ id: d.id, ...d.data() })),
    notifications,
    activityLog: sortActivity(activitySnap.docs.map(d => mapActivity({ id: d.id, ...d.data() })))
  };
}

/* ------------------------------------------------------------------ */
/* Employees                                                           */
/* ------------------------------------------------------------------ */

/** `also(batch, id)` can add writes to the same step and return extra fields for the record. */
export async function createEmployee(state, input, also = null) {
  const { orgId, uid, role } = ctx(state);
  requireAdmin(role, tr('Only workspace owners and admins can add employees.'));
  const id = makeId('emp');
  const today = todayISO();
  const name = String(input.name || '').trim().slice(0, 120);
  if (!name) throw new Error(tr('Employee name is required.'));
  const email = String(input.email || '').trim().slice(0, 320);
  if (!email) throw new Error(tr('Work email is required.'));
  const team = input.team || (state.organization && state.organization.teams && state.organization.teams[0]) || 'Core Team';
  const department = input.department || (state.organization && state.organization.departments && state.organization.departments[0]) || 'General';

  const empData = {
    id,
    name,
    initials: initialsOf(name),
    avatarTone: 'blue',
    title: input.title || '',
    department,
    team,
    email,
    phone: input.phone || '',
    location: team,
    roleLevel: input.roleLevel || 'Employee',
    status: 'Onboarding',
    joined: today,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  const growthPlain = {
    skills: [{ name: 'Core Onboarding', level: 20 }],
    goals: [{ id: makeId('g'), title: tr('Complete Workplace Orientation'), status: 'In Progress', due: addDaysISO(7) }],
    milestones: ['Joined Organization'],
    feedback: []
  };

  const activityId = makeId('act');
  const activityText = `Added ${name} to Members`;
  const activityData = {
    empId: id,
    type: 'team',
    text: activityText,
    date: today,
    actorUid: uid,
    createdAt: serverTimestamp()
  };

  const batch = writeBatch(db());
  if (also) Object.assign(empData, also(batch, id));
  batch.set(ref(orgId, 'employees', id), empData);
  batch.set(ref(orgId, 'growth', id), { ...plain(growthPlain), updatedAt: serverTimestamp() });
  batch.set(ref(orgId, 'activityLog', activityId), activityData);
  await batch.commit();

  return {
    employee: mapEmployee(empData),
    growth: { ...plain(growthPlain), adminCompensationNote: '' },
    activity: { id: activityId, empId: id, type: 'team', text: activityText, date: today }
  };
}

/* ------------------------------------------------------------------ */
/* Growth (employer-managed; employees only read their own)            */
/* ------------------------------------------------------------------ */

export async function saveGrowth(state, employeeId, growthRecord) {
  const { orgId, role } = ctx(state);
  requireEmployer(role, tr('Only workspace owners, admins or managers can update Growth records.'));
  if (!employeeId) throw new Error(tr('Employee record is required.'));
  const data = {
    skills: plain(growthRecord.skills || []),
    goals: plain(growthRecord.goals || []),
    milestones: plain(growthRecord.milestones || []),
    feedback: plain(growthRecord.feedback || []),
    updatedAt: serverTimestamp()
  };
  await setDoc(ref(orgId, 'growth', employeeId), data);
}

/* ------------------------------------------------------------------ */
/* Templates                                                           */
/* ------------------------------------------------------------------ */

export async function createTemplate(state, tpl) {
  const { orgId, uid, role } = ctx(state);
  requireEmployer(role, tr('Only workspace owners, admins or managers can create templates.'));
  const id = tpl.id || makeId('tpl');
  const modules = trainingModel().normalizeModules(tpl);
  const data = {
    title: String(tpl.title || 'Custom Template').trim().slice(0, 160),
    industry: tpl.industry || 'Cross-Industry',
    type: tpl.type || 'Onboarding',
    durationMin: Math.max(1, Number(tpl.durationMin) || 5),
    look: cleanLook(tpl.look),
    summary: String(tpl.summary || '').slice(0, 1000),
    modules: plain(modules),
    blocks: plain(trainingModel().flattenModules(modules)),
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  await setDoc(ref(orgId, 'templates', id), data);
  return { id, title: data.title, industry: data.industry, type: data.type, durationMin: data.durationMin, look: data.look, summary: data.summary, modules: data.modules, blocks: data.blocks };
}

export async function updateTemplate(state, id, patch) {
  const { orgId, role } = ctx(state);
  requireEmployer(role, tr('Only workspace owners, admins or managers can update templates.'));
  const modules = trainingModel().normalizeModules(patch);
  const data = {
    title: String(patch.title || 'Custom Template').trim().slice(0, 160),
    industry: patch.industry || 'Cross-Industry',
    type: patch.type || 'Onboarding',
    durationMin: Math.max(1, Number(patch.durationMin) || 5),
    look: cleanLook(patch.look),
    summary: String(patch.summary || '').slice(0, 1000),
    modules: plain(modules),
    blocks: plain(trainingModel().flattenModules(modules)),
    updatedAt: serverTimestamp()
  };
  await setDoc(ref(orgId, 'templates', id), data, { merge: true });
}

export async function deleteTemplate(state, id) {
  const { orgId, role } = ctx(state);
  requireEmployer(role, tr('Only workspace owners, admins or managers can delete templates.'));
  await deleteDoc(ref(orgId, 'templates', id));
}

/* ------------------------------------------------------------------ */
/* Trainings + private grading map                                     */
/* ------------------------------------------------------------------ */

/**
 * Splits blocks into the grading maps compared by Firestore rules:
 *  - answers: question block id -> right answer (see answerKey)
 *  - checks:  checklist item keys (`${blockId}_${index}`) + ack keys (`ack_${blockId}`)
 * Spark trade-off: the public blocks keep correctIndex so employees can grade locally;
 * grading/current and answers/* are still kept in sync for rule-enforced completion.
 */
export function buildGrading(blocks) {
  const answers = {};
  const checks = {};
  (Array.isArray(blocks) ? blocks : []).forEach(block => {
    if (!block || !block.id) return;
    const key = answerKey(block);
    if (key !== undefined) answers[block.id] = key;
    stepChecks(block).forEach(id => { checks[id] = true; });
  });
  // With paths, any complete path counts. The rules look each part of it up in this list.
  const parts = needsParts(blocks || []) ? trainingParts(blocks)?.parts : null;
  return parts ? { answers, checks, parts } : { answers, checks };
}

async function stageGrading(batch, orgId, trainingId, blocks) {
  const { answers, ...grading } = buildGrading(blocks);
  const answersPath = ['trainings', trainingId, 'answers'];
  let existingIds = [];
  try {
    const snap = await getDocs(col(orgId, ...answersPath));
    existingIds = snap.docs.map(d => d.id);
  } catch (err) {
    existingIds = [];
  }
  existingIds.forEach(blockId => {
    if (!(blockId in answers)) batch.delete(ref(orgId, ...answersPath, blockId));
  });
  Object.entries(answers).forEach(([blockId, key]) => {
    batch.set(ref(orgId, ...answersPath, blockId), typeof key === 'number' ? { correctIndex: key } : { answer: key });
  });
  batch.set(ref(orgId, 'trainings', trainingId, 'grading', 'current'), {
    answers,
    ...grading,
    updatedAt: serverTimestamp()
  });
}

function trainingWriteData(trn) {
  const modules = trainingModel().normalizeModules(trn);
  return {
    title: String(trn.title || '').trim().slice(0, 160),
    description: String(trn.description || '').slice(0, 2000),
    category: trn.category || 'Onboarding',
    department: trn.department || 'All Departments',
    skillName: trn.skillName || '',
    durationMin: Math.max(1, Number(trn.durationMin) || 5),
    look: cleanLook(trn.look),
    dueDate: trn.dueDate || null,
    status: trn.status === 'published' ? 'published' : 'draft',
    assignedTo: Array.isArray(trn.assignedTo) ? trn.assignedTo : [],
    modules: plain(modules),
    blocks: plain(trainingModel().flattenModules(modules)),
    routed: ROUTED,
    updatedAt: serverTimestamp()
  };
}

function requireReady(trn) {
  const problem = trn.status === 'published' ? trainingProblem(trn.blocks) : '';
  if (problem) throw new Error(problem);
}

export async function saveTraining(state, trn, { isNew = false } = {}) {
  const { orgId, uid, role } = ctx(state);
  requireEmployer(role, tr('Only workspace owners, admins or managers can save training modules.'));
  if (!trn || !trn.id) throw new Error(tr('Training module id is required.'));
  const data = trainingWriteData(trn);
  if (!data.title) throw new Error(tr('Training title is required.'));
  requireReady(data);
  if (isNew) {
    data.createdBy = uid;
    data.createdAt = serverTimestamp();
    if (data.status === 'published') data.publishedAt = serverTimestamp();
  }
  const batch = writeBatch(db());
  batch.set(ref(orgId, 'trainings', trn.id), data, { merge: !isNew });
  await stageGrading(batch, orgId, trn.id, data.blocks);
  await batch.commit();
}

export async function publishTraining(state, trn) {
  const { orgId, role } = ctx(state);
  requireEmployer(role, tr('Only workspace owners, admins or managers can publish training modules.'));
  requireReady({ ...trn, status: 'published' });
  const blocks = plain(trn.blocks || []);
  const batch = writeBatch(db());
  batch.set(ref(orgId, 'trainings', trn.id), {
    status: 'published',
    blocks,
    routed: ROUTED,
    publishedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }, { merge: true });
  await stageGrading(batch, orgId, trn.id, blocks);
  await batch.commit();
}

export async function deleteTraining(state, id) {
  const { orgId, role } = ctx(state);
  requireAdmin(role, tr('Only workspace owners and admins can delete training modules.'));
  const batch = writeBatch(db());
  batch.delete(ref(orgId, 'trainings', id));
  try {
    const [answersSnap, gradingSnap] = await Promise.all([
      getDocs(col(orgId, 'trainings', id, 'answers')),
      getDocs(col(orgId, 'trainings', id, 'grading'))
    ]);
    answersSnap.docs.forEach(d => batch.delete(d.ref));
    gradingSnap.docs.forEach(d => batch.delete(d.ref));
  } catch (err) {
    // Subcollection cleanup is best-effort; deleting the training is the meaningful action.
  }
  await batch.commit();
}

/* ------------------------------------------------------------------ */
/* Training progress (employees write their own module records)        */
/* ------------------------------------------------------------------ */

export async function saveProgressDraft(state, trainingId, employeeId, rec) {
  const { orgId } = ctx(state);
  if (!employeeId) throw new Error(tr('Your account is not linked to an employee record.'));
  const startedAt = isISODate(rec.startedAt) ? rec.startedAt : todayISO();
  const data = {
    completed: false,
    score: null,
    completedAt: null,
    checkedBlocks: plain(rec.checkedBlocks || {}),
    quizDraft: plain(rec.quizDraft || {}),
    startedAt,
    updatedAt: serverTimestamp()
  };
  await setDoc(ref(orgId, 'trainingProgress', employeeId, 'modules', trainingId), data);
  return startedAt;
}

export async function completeTrainingProgress(state, trainingId, employeeId, submission) {
  const { orgId } = ctx(state);
  if (!employeeId) throw new Error(tr('Your account is not linked to an employee record.'));
  const data = {
    completed: true,
    score: 100,
    completedAt: todayISO(),
    completedAtTs: serverTimestamp(),
    checkedBlocks: plain(submission.checkedBlocks || {}),
    quizDraft: plain(submission.quizDraft || {}),
    ...(submission.parts ? { parts: plain(submission.parts) } : {}),
    startedAt: isISODate(submission.startedAt) ? submission.startedAt : todayISO(),
    updatedAt: serverTimestamp()
  };
  await setDoc(ref(orgId, 'trainingProgress', employeeId, 'modules', trainingId), data);
}

/* ------------------------------------------------------------------ */
/* Activity log (immutable)                                            */
/* ------------------------------------------------------------------ */

export async function logActivity(state, entry) {
  const { orgId, uid, role, employeeId } = ctx(state);
  const empId = entry.empId ?? null;
  if (role === 'employee' && empId !== employeeId) {
    throw new Error(tr('Employees can only record activity for their own profile.'));
  }
  const allowedForEmployee = ['training', 'task', 'goal'];
  const allowedForEmployer = ['training', 'task', 'goal', 'feedback', 'team', 'system'];
  let type = entry.type || 'system';
  if (role === 'employee') {
    if (!allowedForEmployee.includes(type)) type = 'training';
  } else if (!allowedForEmployer.includes(type)) {
    type = 'system';
  }
  const text = String(entry.text || '').trim().slice(0, 500);
  if (!text) throw new Error(tr('Activity text is required.'));
  const date = isISODate(entry.date) ? entry.date : todayISO();
  const id = entry.id || makeId('act');
  const data = {
    empId,
    type,
    text,
    date,
    actorUid: uid,
    createdAt: serverTimestamp()
  };
  await setDoc(ref(orgId, 'activityLog', id), data);
  return { id, empId, type, text, date, createdAtDate: new Date() };
}

/* ------------------------------------------------------------------ */
/* Notifications + per-user read markers                               */
/* ------------------------------------------------------------------ */

export async function createNotification(state, payload) {
  const { orgId, uid, role } = ctx(state);
  // Employers write notices. Employees can only tell someone that they were mentioned in a chat (see firestore.rules).
  if (role === 'employee' && !(payload.category === 'Mention' && payload.route === 'chatroom')) return null;
  const visibleTo = payload.audience === 'employee' ? 'employee' : payload.audience === 'employer' ? 'employer' : 'all';
  if (visibleTo === 'employee' && !payload.recipientEmployeeId) return null;
  const category = String(payload.category || 'Update').trim().slice(0, 40) || 'Update';
  const title = String(payload.title || 'Workspace update').trim().slice(0, 160) || 'Workspace update';
  const detail = String(payload.detail || '').trim().slice(0, 500);
  const route = String(payload.route || 'notifications').trim().slice(0, 40) || 'notifications';
  const data = {
    category,
    title,
    detail,
    route,
    visibleTo,
    createdBy: uid,
    createdAt: serverTimestamp()
  };
  if (payload.targetId) data.targetId = String(payload.targetId).slice(0, 120);
  if (visibleTo === 'employee') data.recipientEmployeeId = String(payload.recipientEmployeeId);
  const newRef = doc(col(orgId, 'notifications'));
  await setDoc(newRef, data);
  return {
    id: newRef.id,
    category,
    title,
    detail,
    route,
    targetId: data.targetId ?? null,
    visibleTo,
    audience: visibleTo,
    recipientEmployeeId: data.recipientEmployeeId ?? null,
    time: 'Just now',
    createdAtISO: new Date().toISOString(),
    createdAtDate: new Date(),
    read: false
  };
}

export async function markNotificationRead(state, notificationId) {
  const { orgId, uid } = ctx(state);
  await setDoc(ref(orgId, 'notifications', notificationId, 'reads', uid), { readAt: serverTimestamp() }, { merge: true });
}

export async function markAllNotificationsRead(state, notificationIds) {
  const { orgId, uid } = ctx(state);
  if (!notificationIds.length) return;
  const batch = writeBatch(db());
  notificationIds.forEach(id => {
    batch.set(ref(orgId, 'notifications', id, 'reads', uid), { readAt: serverTimestamp() }, { merge: true });
  });
  await batch.commit();
}

/* ------------------------------------------------------------------ */
/* Global user profile (self-service)                                  */
/* ------------------------------------------------------------------ */

const USER_PROFILE_KEYS = [
  'firstName', 'lastName', 'displayName', 'username', 'photoURL', 'field', 'teamSize',
  'roleTitle', 'organizationName', 'birthDate', 'gender', 'nationality', 'city',
  'professionalTitle', 'professionalField', 'skills', 'certifications',
  'educationLevel', 'school', 'degree', 'fieldOfStudy', 'specialization', 'studyStart', 'studyEnd', 'interests'
];

/**
 * Saves the signed-in user's private profile, then shares only what colleagues need
 * (picture, skills, certifications) with the directory record of the current organization.
 * Employers also keep their own directory name in sync and may set their own department.
 */
export async function saveUserProfile(state, patch, { department } = {}) {
  const { orgId, uid, role, employeeId } = ctx(state);
  if (!uid) throw new Error(tr('You need to be signed in to update your profile.'));
  const profile = state.cloud.profile;
  const data = {};
  USER_PROFILE_KEYS.forEach(key => {
    if (patch[key] !== undefined) data[key] = plain(patch[key]);
  });
  if (!Object.keys(data).length) throw new Error(tr('There is nothing to update.'));

  const batch = writeBatch(db());
  const currentKey = profile.usernameLower || '';
  if (data.username !== undefined) Object.assign(data, reserveUsername(batch, data.username, currentKey));
  data.updatedAt = serverTimestamp();
  batch.update(doc(db(), 'users', uid), data);
  if (data.username !== undefined) await commitWithUsername(batch, data.username, currentKey);
  else await batch.commit();
  if (data.usernameLower) profile.usernameLower = data.usernameLower;

  if (!employeeId) return { directorySynced: true };
  const shared = { updatedAt: serverTimestamp() };
  ['photoURL', 'skills', 'certifications'].forEach(key => {
    if (data[key] !== undefined) shared[key] = data[key];
  });
  const writes = [updateDoc(ref(orgId, 'employees', employeeId), shared)];
  if (isEmployerRole(role)) {
    const own = { updatedAt: serverTimestamp() };
    if (data.displayName) Object.assign(own, { name: data.displayName, initials: initialsOf(data.displayName) });
    if (department) own.department = department;
    writes.push(updateDoc(ref(orgId, 'employees', employeeId), own));
  }
  const results = await Promise.allSettled(writes);
  const failed = results.filter(result => result.status === 'rejected');
  failed.forEach(result => console.warn('[Worksemble] Profile saved, but the team directory was not updated:', result.reason));
  return { directorySynced: !failed.length };
}

/* ------------------------------------------------------------------ */
/* Organization settings (owner/admin only per rules)                  */
/* ------------------------------------------------------------------ */

export async function updateOrganization(state, patch) {
  const { orgId, role } = ctx(state);
  requireAdmin(role, tr('Only workspace owners and admins can update workspace settings.'));
  const allowed = ['name', 'industry', 'timezone', 'language', 'departments', 'teams', 'settings', 'teamSize'];
  const data = {};
  allowed.forEach(key => {
    if (patch[key] !== undefined) data[key] = plain(patch[key]);
  });
  if (data.name !== undefined) {
    const name = String(data.name || '').trim();
    if (name.length < 2 || name.length > 100) throw new Error(tr('Workspace name must be between 2 and 100 characters.'));
    data.name = name;
  }
  if (data.timezone !== undefined) data.timezone = String(data.timezone || '');
  if (data.language !== undefined) data.language = String(data.language || '');
  if (data.departments !== undefined) {
    if (!Array.isArray(data.departments) || !data.departments.length) {
      throw new Error(tr('At least one department is required.'));
    }
    const cleaned = Array.from(new Set(data.departments.map(d => String(d || '').trim()).filter(Boolean)));
    if (!cleaned.length) throw new Error(tr('At least one department is required.'));
    if (cleaned.length > 25) throw new Error(tr('A workspace can have at most 25 departments.'));
    data.departments = cleaned;
  }
  if (data.teams !== undefined) {
    if (!Array.isArray(data.teams) || !data.teams.length) {
      throw new Error(tr('At least one team is required.'));
    }
    const cleaned = Array.from(new Set(data.teams.map(t => String(t || '').trim()).filter(Boolean)));
    if (!cleaned.length) throw new Error(tr('At least one team is required.'));
    if (cleaned.length > 30) throw new Error(tr('A workspace can have at most 30 teams.'));
    data.teams = cleaned;
  }
  data.updatedAt = serverTimestamp();
  await updateDoc(ref(orgId), data);
}

export async function saveOrgSettings(state, { kpiConfig, notifPrefs, phaseMonths, locations }) {
  await updateOrganization(state, {
    settings: {
      kpiConfig: { ...(kpiConfig || {}) },
      notifPrefs: { ...(notifPrefs || {}) },
      phaseMonths: Math.max(1, Math.min(12, Number(phaseMonths ?? (state.organization && state.organization.phaseMonths)) || 3)),
      locations: plain(cleanLocations(locations ?? (state.organization && state.organization.locations)))
    }
  });
}

/** Saves the workspace's list of places (stores, offices) that events can use. */
export async function saveLocations(state, locations) {
  const list = cleanLocations(locations);
  await saveOrgSettings(state, { kpiConfig: state.kpiConfig, notifPrefs: state.notifPrefs, locations: list });
  return list;
}

/* ------------------------------------------------------------------ */
/* Departments (first-class team structure)                            */
/* ------------------------------------------------------------------ */

export async function createDepartment(state, { name, description }) {
  const { orgId, uid, role } = ctx(state);
  requireAdmin(role, tr('Only workspace owners and admins can create departments.'));
  const cleanName = String(name || '').trim().slice(0, 60);
  if (!cleanName) throw new Error(tr('Department name is required.'));
  const existing = (state.organization && state.organization.departments) || [];
  if (existing.some(d => String(d).toLowerCase() === cleanName.toLowerCase())) {
    throw new Error(tr('A department with that name already exists.'));
  }
  const id = makeId('dept');
  const descriptionText = String(description || '').trim().slice(0, 300);
  const batch = writeBatch(db());
  batch.set(ref(orgId, 'departments', id), {
    name: cleanName,
    description: descriptionText,
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
  // Keep the workspace's department name list (filters, spaces, events, settings) in sync atomically.
  batch.update(ref(orgId), { departments: [...existing, cleanName], updatedAt: serverTimestamp() });
  await batch.commit();
  return { id, name: cleanName, description: descriptionText, createdBy: uid };
}

/**
 * Changes a department's name and description. Everything that refers to a department does so by its name,
 * so members, spaces, trainings, events and announcements move along.
 */
export async function updateDepartment(state, oldName, { name, description }) {
  const { orgId, uid, role } = ctx(state);
  requireAdmin(role, tr('Only workspace owners and admins can change departments.'));
  const newName = String(name || '').trim().slice(0, 60);
  if (!newName) throw new Error(tr('Department name is required.'));
  const names = state.organization.departments || [];
  if (names.some(other => other !== oldName && other.toLowerCase() === newName.toLowerCase())) {
    throw new Error(tr('A department with that name already exists.'));
  }
  const text = String(description || '').trim().slice(0, 300);
  const at = { updatedAt: serverTimestamp() };
  const doc = (state.departments || []).find(d => d.name === oldName);
  const swap = list => list.map(value => (value === oldName ? newName : value));
  const writes = [];
  if (newName !== oldName) {
    const update = (path, data) => writes.push(batch => batch.update(ref(orgId, ...path), data));
    update([], { departments: swap(names.includes(oldName) ? names : [...names, oldName]), ...at });
    state.employees.filter(emp => emp.department === oldName).forEach(emp => update(['employees', emp.id], { department: newName, ...at }));
    state.spaces.filter(space => space.accessKey === 'department' && space.accessValue === oldName).forEach(space => update(['spaces', space.id], { accessValue: newName, ...at }));
    state.trainings.filter(trn => trn.department === oldName).forEach(trn => update(['trainings', trn.id], { department: newName, ...at }));
    const addressed = item => (item.audienceDepartmentIds || []).includes(oldName);
    state.events.filter(addressed).forEach(ev => update(['events', ev.id], { audienceDepartmentIds: swap(ev.audienceDepartmentIds), ...at }));
    state.announcements.filter(addressed).forEach(ann => update(['spaces', ann.spaceId, 'announcements', ann.id], { audienceDepartmentIds: swap(ann.audienceDepartmentIds) }));
  }
  const id = doc ? doc.id : makeId('dept');
  writes.push(batch => (doc
    ? batch.update(ref(orgId, 'departments', id), { name: newName, description: text, ...at })
    : batch.set(ref(orgId, 'departments', id), { name: newName, description: text, createdBy: uid, createdAt: serverTimestamp(), ...at })));
  // Firestore takes up to 500 changes at once.
  for (let i = 0; i < writes.length; i += 400) {
    const batch = writeBatch(db());
    writes.slice(i, i + 400).forEach(write => write(batch));
    await batch.commit();
  }
  return { id, name: newName, description: text, createdBy: doc ? doc.createdBy : uid };
}

/** The tasks as they are now, for a page that was opened before someone assigned or finished one. */
export async function fetchTasks(state) {
  const { orgId, role, employeeId } = ctx(state);
  if (!isEmployerRole(role) && !employeeId) return [];
  const tasks = col(orgId, 'tasks');
  const snap = await getDocs(isEmployerRole(role) ? tasks : query(tasks, where('assigneeId', '==', employeeId)));
  return snap.docs.map(d => mapTask({ id: d.id, ...d.data() }));
}

export async function deleteDepartment(state, department) {
  const { orgId, role } = ctx(state);
  requireAdmin(role, tr('Only workspace owners and admins can delete departments.'));
  if (!department || !department.id) throw new Error(tr('Department is required.'));
  const assigned = (state.employees || []).filter(e => e.department === department.name);
  if (assigned.length) throw new Error(tr('Move this department’s members to another department first.'));
  const existing = (state.organization && state.organization.departments) || [];
  const remaining = existing.filter(d => d !== department.name);
  const batch = writeBatch(db());
  batch.delete(ref(orgId, 'departments', department.id));
  if (remaining.length && remaining.length !== existing.length) {
    batch.update(ref(orgId), { departments: remaining, updatedAt: serverTimestamp() });
  }
  await batch.commit();
  return remaining;
}

/** Moves the checked members into the department and the unchecked ones out of it. */
export async function setDepartmentMembers(state, departmentName, memberIds) {
  const { orgId, role } = ctx(state);
  requireAdmin(role, tr('Only workspace owners and admins can change department members.'));
  const wanted = new Set(memberIds || []);
  const fallback = ((state.organization && state.organization.departments) || []).find(d => d !== departmentName) || 'Unassigned';
  const changes = [];
  (state.employees || []).forEach(emp => {
    const shouldBeIn = wanted.has(emp.id);
    const isIn = emp.department === departmentName;
    if (shouldBeIn && !isIn) changes.push({ id: emp.id, department: departmentName });
    else if (!shouldBeIn && isIn) changes.push({ id: emp.id, department: fallback });
  });
  if (!changes.length) return [];
  const batch = writeBatch(db());
  changes.forEach(change => {
    batch.update(ref(orgId, 'employees', change.id), {
      department: change.department,
      updatedAt: serverTimestamp()
    });
  });
  await batch.commit();
  return changes;
}

/* ------------------------------------------------------------------ */
/* Groups (cross-functional collections of members)                    */
/* ------------------------------------------------------------------ */

function cleanGroupInput(input) {
  const name = String(input.name || '').trim().slice(0, 60);
  if (!name) throw new Error(tr('Group name is required.'));
  return {
    name,
    description: String(input.description || '').trim().slice(0, 300),
    memberEmployeeIds: Array.from(new Set((input.memberEmployeeIds || []).map(String).filter(Boolean))).slice(0, 200)
  };
}

export async function createGroup(state, input) {
  const { orgId, uid, role } = ctx(state);
  requireAdmin(role, tr('Only workspace owners and admins can create groups.'));
  const cleaned = cleanGroupInput(input);
  const id = makeId('grp');
  const data = { ...cleaned, createdBy: uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
  await setDoc(ref(orgId, 'groups', id), data);
  return { id, ...cleaned, createdBy: uid };
}

export async function updateGroup(state, groupId, input) {
  const { orgId, role } = ctx(state);
  requireAdmin(role, tr('Only workspace owners and admins can update groups.'));
  if (!groupId) throw new Error(tr('Group is required.'));
  const cleaned = cleanGroupInput(input);
  await updateDoc(ref(orgId, 'groups', groupId), { ...cleaned, updatedAt: serverTimestamp() });
  return { id: groupId, ...cleaned };
}

export async function deleteGroup(state, groupId) {
  const { orgId, role } = ctx(state);
  requireAdmin(role, tr('Only workspace owners and admins can delete groups.'));
  await deleteDoc(ref(orgId, 'groups', groupId));
}

/* ------------------------------------------------------------------ */
/* Projects (workstreams with per-member roles)                        */
/* ------------------------------------------------------------------ */

const PROJECT_ROLES = ['Admin', 'Editor', 'Viewer'];

function cleanProjectInput(input) {
  const name = String(input.name || '').trim().slice(0, 80);
  if (!name) throw new Error(tr('Project name is required.'));
  const memberEmployeeIds = Array.from(new Set((input.memberEmployeeIds || []).map(String).filter(Boolean))).slice(0, 200);
  const roles = input.memberRoles && typeof input.memberRoles === 'object' ? input.memberRoles : {};
  const memberRoles = {};
  memberEmployeeIds.forEach(id => {
    memberRoles[id] = PROJECT_ROLES.includes(roles[id]) ? roles[id] : 'Viewer';
  });
  return {
    name,
    description: String(input.description || '').trim().slice(0, 500),
    status: ['active', 'paused', 'completed'].includes(input.status) ? input.status : 'active',
    memberEmployeeIds,
    memberRoles
  };
}

export async function createProject(state, input) {
  const { orgId, uid, role } = ctx(state);
  requireEmployer(role, tr('Only workspace owners, admins or managers can create projects.'));
  const cleaned = cleanProjectInput(input);
  const id = makeId('prj');
  await setDoc(ref(orgId, 'projects', id), {
    ...cleaned,
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });
  return { id, ...cleaned, createdBy: uid };
}

export async function updateProject(state, projectId, input) {
  const { orgId, role } = ctx(state);
  requireEmployer(role, tr('Only workspace owners, admins or managers can update projects.'));
  if (!projectId) throw new Error(tr('Project is required.'));
  const cleaned = cleanProjectInput(input);
  await updateDoc(ref(orgId, 'projects', projectId), { ...cleaned, updatedAt: serverTimestamp() });
  return { id: projectId, ...cleaned };
}

export async function deleteProject(state, projectId) {
  const { orgId, role } = ctx(state);
  requireAdmin(role, tr('Only workspace owners and admins can delete projects.'));
  await deleteDoc(ref(orgId, 'projects', projectId));
}

/* ------------------------------------------------------------------ */
/* Spaces: spaces, announcements, documents, notes                     */
/* ------------------------------------------------------------------ */

export async function createSpace(state, { name, description, access, accessValue }) {
  const { orgId, uid, role } = ctx(state);
  requireEmployer(role, tr('Only workspace owners, admins or managers can create spaces.'));
  const id = makeId('spc');
  const cleanName = String(name || '').trim().slice(0, 80);
  if (!cleanName) throw new Error(tr('Space name is required.'));
  const accessKey = ['all', 'leads', 'department', 'team'].includes(access) ? access : 'all';
  const data = {
    name: cleanName,
    description: String(description || '').trim().slice(0, 500),
    access: accessKey,
    accessValue: accessKey === 'department' || accessKey === 'team' ? String(accessValue || 'General') : null,
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  await setDoc(ref(orgId, 'spaces', id), data);
  return mapSpace({ id, ...data });
}

export async function updateSpace(state, spaceId, patch) {
  const { orgId, role } = ctx(state);
  requireEmployer(role, tr('Only workspace owners, admins or managers can update spaces.'));
  const data = {};
  if (patch.name !== undefined) {
    const name = String(patch.name || '').trim().slice(0, 80);
    if (!name) throw new Error(tr('Space name is required.'));
    data.name = name;
  }
  if (patch.description !== undefined) data.description = String(patch.description || '').trim().slice(0, 500);
  if (patch.access !== undefined) {
    const access = ['all', 'leads', 'department', 'team'].includes(patch.access) ? patch.access : 'all';
    data.access = access;
    if (patch.accessValue !== undefined) {
      data.accessValue = (access === 'department' || access === 'team') ? String(patch.accessValue || 'General') : null;
    } else if (access === 'all' || access === 'leads') {
      data.accessValue = null;
    }
  } else if (patch.accessValue !== undefined) {
    data.accessValue = patch.accessValue === null ? null : String(patch.accessValue);
  }
  data.updatedAt = serverTimestamp();
  await updateDoc(ref(orgId, 'spaces', spaceId), data);
}

export async function deleteSpace(state, spaceId) {
  const { orgId, role } = ctx(state);
  requireAdmin(role, tr('Only workspace owners and admins can delete spaces.'));
  await deleteDoc(ref(orgId, 'spaces', spaceId));
}

export async function createAnnouncement(state, { spaceId, title, body, pinned, attachments, audienceGroupIds, audienceDepartmentIds }) {
  const { orgId, uid, employeeId, role } = ctx(state);
  requireEmployer(role, tr('Only workspace owners, admins or managers can post announcements.'));
  const cleanTitle = String(title || '').trim().slice(0, 180);
  const cleanBody = String(body || '').trim().slice(0, 6000);
  if (!cleanTitle) throw new Error(tr('Announcement title is required.'));
  if (!cleanBody) throw new Error(tr('Announcement message is required.'));
  const id = makeId('ann');
  const date = todayISO();
  const own = state.employees.find(e => e.id === employeeId);
  const authorName = (state.cloud && state.cloud.profile && state.cloud.profile.displayName)
    || (own && own.name) || (state.adminProfile && state.adminProfile.name) || 'Workspace Admin';
  const fileList = Array.isArray(attachments)
    ? attachments.map(a => String(a || '').trim()).filter(Boolean).slice(0, 20)
    : [];
  const groupList = Array.isArray(audienceGroupIds) ? audienceGroupIds.filter(Boolean) : [];
  const deptList = Array.isArray(audienceDepartmentIds) ? audienceDepartmentIds.filter(Boolean) : [];
  const data = {
    title: cleanTitle,
    body: cleanBody,
    author: authorName,
    authorUid: uid,
    date,
    pinned: !!pinned,
    attachments: fileList,
    audienceGroupIds: groupList,
    audienceDepartmentIds: deptList,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  await setDoc(ref(orgId, 'spaces', spaceId, 'announcements', id), data);
  return {
    id, spaceId, title: data.title, body: data.body, author: authorName, date, pinned: data.pinned,
    attachments: fileList, audienceGroupIds: groupList, audienceDepartmentIds: deptList,
    createdAtDate: new Date()
  };
}

export async function createSpaceDoc(state, { spaceId, title, folder, format, folderId }) {
  const { orgId, uid, role } = ctx(state);
  requireEmployer(role, tr('Only workspace owners, admins or managers can add space resources.'));
  const cleanTitle = String(title || '').trim().slice(0, 180);
  if (!cleanTitle) throw new Error(tr('Document title is required.'));
  const id = makeId('doc');
  const date = todayISO();
  const data = {
    title: cleanTitle,
    folder: String(folder || 'General').trim().slice(0, 80) || 'General',
    folderId: folderId || null,
    format: String(format || 'Document').slice(0, 40),
    updated: date,
    authorUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  await setDoc(ref(orgId, 'spaces', spaceId, 'docs', id), data);
  return { id, spaceId, folder: data.folder, folderId: data.folderId, title: data.title, format: data.format, updated: date };
}

export async function createSpaceFolder(state, { spaceId, name, parentId }) {
  const { orgId, uid, role } = ctx(state);
  requireEmployer(role, tr('Only workspace owners, admins or managers can create folders.'));
  const cleanName = String(name || '').trim().slice(0, 80);
  if (!cleanName) throw new Error(tr('Folder name is required.'));
  const id = makeId('fld');
  const data = {
    name: cleanName,
    parentId: parentId || null,
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  await setDoc(ref(orgId, 'spaces', spaceId, 'folders', id), data);
  return { id, spaceId, name: cleanName, parentId: data.parentId, createdAtDate: new Date() };
}

export async function deleteSpaceFolder(state, spaceId, folderId) {
  const { orgId, role } = ctx(state);
  requireEmployer(role, tr('Only workspace owners, admins or managers can delete folders.'));
  await deleteDoc(ref(orgId, 'spaces', spaceId, 'folders', folderId));
}

export async function createSpaceNote(state, { spaceId, title, body, author }) {
  const { orgId, uid } = ctx(state);
  const cleanTitle = String(title || '').trim().slice(0, 140);
  if (!cleanTitle) throw new Error(tr('Note title is required.'));
  const id = makeId('note');
  const date = todayISO();
  const data = {
    title: cleanTitle,
    body: String(body || '').slice(0, 4000),
    author: String(author || 'Workspace Member').slice(0, 120),
    authorUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  await setDoc(ref(orgId, 'spaces', spaceId, 'notes', id), data);
  return { id, spaceId, title: data.title, body: data.body, author: data.author, date, createdAtDate: new Date() };
}

/* ------------------------------------------------------------------ */
/* Chatroom channels + messages                                        */
/* ------------------------------------------------------------------ */

export async function createChannel(state, { kind, name, topic, peerEmployeeId, memberEmployeeIds: selectedMembers }) {
  const { orgId, uid, employeeId, role } = ctx(state);
  requireEmployer(role, tr('Only workspace owners, admins or managers can create conversations.'));
  const id = makeId('ch');
  const isDirect = kind === 'Direct Message';
  const isGroup = kind === 'Group Chat';
  const rawName = String(name || '').trim();
  const finalName = (isDirect || isGroup
    ? rawName
    : rawName.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-_]/g, '')).slice(0, 60) || 'conversation';
  const cleanTopic = String(topic || '').trim().slice(0, 160)
    || (isDirect ? 'Direct message thread' : isGroup ? 'Group conversation' : 'Team conversation');
  let memberEmployeeIds = [];
  if (isDirect) {
    // Resolve the person named in the form so both sides can open the direct thread.
    const wanted = rawName.toLowerCase();
    const peer = state.employees.find(e => e && e.id !== employeeId
      && (e.id === peerEmployeeId || (wanted && e.name.toLowerCase() === wanted)));
    memberEmployeeIds = Array.from(new Set([employeeId, peer && peer.id].filter(Boolean)));
  } else if (isGroup) {
    memberEmployeeIds = Array.from(new Set([employeeId, ...(selectedMembers || [])].filter(Boolean)));
  }
  const data = {
    name: finalName,
    kind: isDirect ? 'Direct Message' : isGroup ? 'Group Chat' : 'Team Channel',
    topic: cleanTopic,
    isOrgWide: !isDirect && !isGroup,
    isDirect,
    peerId: isDirect && memberEmployeeIds.length > 1 ? memberEmployeeIds.find(e => e !== employeeId) || null : null,
    memberEmployeeIds,
    pinnedMessageIds: [],
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  await setDoc(ref(orgId, 'channels', id), data);
  return mapChannel({ id, ...data });
}

export async function sendMessage(state, { channelId, text, attachment, replyTo }) {
  const { orgId, uid, role, employeeId } = ctx(state);
  if (!channelId) throw new Error(tr('Choose a conversation first.'));
  const cleanText = String(text || '').trim().slice(0, 4000);
  if (!cleanText) throw new Error(tr('Message text is required.'));
  const isEmployee = role === 'employee';
  if (isEmployee && !employeeId) throw new Error(tr('Your account is not linked to an employee record.'));
  const own = state.employees.find(e => e.id === employeeId);
  const admin = state.adminProfile || {};
  const senderName = (isEmployee ? (own && own.name) : admin.name)
    || (state.cloud && state.cloud.profile && state.cloud.profile.displayName)
    || 'Workspace Member';
  const senderRole = isEmployee ? ((own && own.roleLevel) || 'Employee') : 'Admin';
  const attachmentName = attachment ? String(attachment).slice(0, 200) : null;
  const replyId = replyTo ? String(replyTo).slice(0, 120) : null;
  const data = {
    senderUid: uid,
    senderEmployeeId: employeeId ?? null,
    senderName,
    senderRole,
    text: cleanText,
    attachment: attachmentName ? { name: attachmentName } : null,
    ...(replyId ? { replyTo: replyId } : {}),
    createdAt: serverTimestamp()
  };
  const id = makeId('msg');
  await setDoc(ref(orgId, 'channels', channelId, 'messages', id), data);
  return {
    id,
    channelId,
    senderUid: uid,
    senderEmployeeId: employeeId ?? null,
    senderName,
    senderRole,
    time: timeLabel(new Date()),
    text: data.text,
    attachment: attachmentName,
    replyTo: replyId,
    createdAtDate: new Date()
  };
}

export async function deleteMessage(state, channelId, messageId) {
  const { orgId } = ctx(state);
  if (!channelId || !messageId) throw new Error(tr('Message is required.'));
  await deleteDoc(ref(orgId, 'channels', channelId, 'messages', messageId));
}

export async function pinMessage(state, channelId, messageId, pinned) {
  const { orgId, role } = ctx(state);
  requireEmployer(role, tr('Only workspace owners, admins or managers can pin messages.'));
  const channel = (state.channels || []).find(c => c.id === channelId);
  if (!channel) throw new Error(tr('Conversation not found.'));
  const current = Array.isArray(channel.pinnedMessageIds) ? channel.pinnedMessageIds : [];
  const next = pinned
    ? Array.from(new Set([...current, messageId])).slice(0, 50)
    : current.filter(id => id !== messageId);
  await updateDoc(ref(orgId, 'channels', channelId), { pinnedMessageIds: next, updatedAt: serverTimestamp() });
  return next;
}

/* ------------------------------------------------------------------ */
/* Calendar events                                                     */
/* ------------------------------------------------------------------ */

function eventData(input) {
  const title = String(input.title || '').trim().slice(0, 140);
  if (!title) throw new Error(tr('Event title is required.'));
  const start = String(input.start || '').trim() || '09:00';
  const end = String(input.end || '').trim() || '10:00';
  if (!(end > start)) throw new Error(tr('End time must be later than the start time.'));
  const list = value => (Array.isArray(value) ? value.filter(Boolean) : []);
  return {
    title,
    type: input.type || 'meeting',
    date: isISODate(input.date) ? input.date : todayISO(),
    start,
    end,
    location: String(input.location || '').slice(0, 160),
    place: cleanPlace(input.place),
    link: cleanLink(input.link),
    color: cleanColor(input.color),
    recurrence: input.recurrence || 'One-time',
    participants: list(input.participants),
    audienceGroupIds: list(input.audienceGroupIds),
    audienceDepartmentIds: list(input.audienceDepartmentIds),
    description: String(input.description || '').slice(0, 2000),
    updatedAt: serverTimestamp()
  };
}

export async function createEvent(state, input) {
  const { orgId, uid, role } = ctx(state);
  requireEmployer(role, tr('Only workspace owners, admins or managers can create events.'));
  const id = makeId('evt');
  const data = { ...eventData(input), createdBy: uid, createdAt: serverTimestamp() };
  await setDoc(ref(orgId, 'events', id), data);
  return mapEvent({ id, ...data });
}

export async function updateEvent(state, id, input) {
  const { orgId, role } = ctx(state);
  requireEmployer(role, tr('Only workspace owners, admins or managers can change events.'));
  const data = eventData(input);
  await updateDoc(ref(orgId, 'events', id), data);
  return mapEvent({ id, ...data });
}

export async function deleteEvent(state, id) {
  const { orgId, role } = ctx(state);
  requireAdmin(role, tr('Only workspace owners and admins can delete events.'));
  await deleteDoc(ref(orgId, 'events', id));
}

/* ------------------------------------------------------------------ */
/* Tasks / workload                                                    */
/* ------------------------------------------------------------------ */

export async function createTask(state, input) {
  const { orgId, uid, role } = ctx(state);
  requireEmployer(role, tr('Only workspace owners, admins or managers can assign tasks.'));
  const title = String(input.title || '').trim().slice(0, 160);
  if (!title) throw new Error(tr('Task title is required.'));
  if (!input.assigneeId) throw new Error(tr('Choose an employee to assign this task to.'));
  const emp = state.employees.find(e => e.id === input.assigneeId) || null;
  const id = makeId('tsk');
  const today = todayISO();
  const priority = ['low', 'normal', 'medium', 'high'].includes(input.priority) ? input.priority : 'medium';
  const deadline = isISODate(input.deadline) ? input.deadline : addDaysISO(7);
  const data = {
    title,
    description: String(input.description || '').slice(0, 2000),
    assigneeId: input.assigneeId,
    team: emp ? emp.team : 'Operations',
    priority,
    status: 'todo',
    deadline,
    createdAt: today,
    completedAt: null,
    createdBy: uid,
    createdAtTs: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  await setDoc(ref(orgId, 'tasks', id), data);
  return {
    id,
    title: data.title,
    description: data.description,
    assigneeId: data.assigneeId,
    team: data.team,
    priority: data.priority,
    status: 'todo',
    deadline: data.deadline,
    createdAt: today,
    completedAt: null
  };
}

export async function advanceTask(state, taskId, nextStatus) {
  const { orgId, role, employeeId } = ctx(state);
  if (!['todo', 'in_progress', 'done'].includes(nextStatus)) {
    throw new Error(tr('Unknown task status.'));
  }
  if (role === 'employee') {
    const task = (state.tasks || []).find(t => t.id === taskId);
    if (!task || task.assigneeId !== employeeId) {
      throw new Error(tr('You can only update tasks assigned to you.'));
    }
  }
  const completedAt = nextStatus === 'done' ? todayISO() : null;
  await updateDoc(ref(orgId, 'tasks', taskId), {
    status: nextStatus,
    completedAt,
    updatedAt: serverTimestamp()
  });
  return { status: nextStatus, completedAt };
}
