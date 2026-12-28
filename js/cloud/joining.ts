/* Joining a workspace with a code, and managing who has access.
 *
 * organizations/{orgId}/invites/{code}      the invitation (readable by whoever knows the code)
 * inviteCodes/{code}                        { orgId }, to find the organization of a typed code
 * organizations/{orgId}/joinRequests/{uid}  someone used the team code and waits for an owner or admin
 *
 * A personal code belongs to one employee record. Whoever uses it becomes that employee, so the projects, tasks,
 * trainings and shifts already assigned to the record are theirs. firestore.rules enforce every step.
 */
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, Timestamp, updateDoc, writeBatch } from 'firebase/firestore';
import type { WriteBatch } from 'firebase/firestore';
import type { User } from 'firebase/auth';
// @ts-expect-error -- plain JavaScript module without type declarations
import { requireFirebase } from './firebase.js';
// @ts-expect-error -- plain JavaScript module without type declarations
import { createEmployee, mapEmployee } from './data.js';
// @ts-expect-error -- plain JavaScript module without type declarations
import { stageProfile, withMembership } from './registration.js';
import { tr } from '../i18n/i18n.ts';

export type Role = 'owner' | 'admin' | 'manager' | 'employee';
export interface Invite { code: string; orgId: string; orgName: string; kind: 'person' | 'team'; role: Role; employeeId: string | null; name: string; expires: number; auto?: boolean }
export interface JoinRequest { uid: string; email: string; displayName: string }
export interface Access { invites: Invite[]; requests: JoinRequest[] }
export interface Workspace { orgId: string; name: string; role: Role }
export interface Pending { orgId: string; orgName: string }
interface Employee { id: string; name: string; email: string; status: string; department: string; team: string }
interface Member { uid: string; displayName: string; email: string; role: Role; status: string; employeeId: string | null }
export interface AppState {
  cloudMode?: boolean;
  organization: { name: string; departments: string[]; teams: string[] };
  employees: Employee[];
  members: Member[];
  growthRecords: Record<string, unknown>;
  modal: { type: string; id?: string; code?: string; error?: string } | null;
  cloud: {
    orgId: string;
    membership: { uid: string; role: Role; employeeId: string | null };
    profile: { displayName: string };
    access: Access;
    workspaces: Workspace[];
    pending: Pending | null;
  };
}
type Profile = Record<string, unknown> & { displayName?: string; pendingJoin?: Pending | null };

const db = () => requireFirebase().db;
const org = (orgId: string, ...path: string[]) => doc(db(), 'organizations', orgId, ...path);
const pointer = (code: string) => doc(db(), 'inviteCodes', code);
const emailOf = (user: User) => String(user.email || '').trim().toLowerCase();

/* ------------------------------ codes ------------------------------ */

// Without 0, 1, I, L and O, which are easily mixed up.
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const VALID_DAYS = { person: 14, team: 30 };

function newCode(): string {
  let code = '';
  while (code.length < 12) {
    for (const byte of crypto.getRandomValues(new Uint8Array(24))) {
      // Bytes past the last full round would make the first letters more likely.
      if (byte < 256 - (256 % LETTERS.length) && code.length < 12) code += LETTERS[byte % LETTERS.length];
    }
  }
  return code;
}

/** A personal code and an open workspace link let people in at once. A closed one only sends a request. */
export const opensAtOnce = (invite: Invite) => invite.kind === 'person' || invite.auto === true;

/** Accepts a code in any spelling, or the whole invitation link. */
export function cleanCode(text: unknown): string {
  const raw = String(text ?? '');
  return (raw.match(/[?&]code=([^&\s]+)/)?.[1] ?? raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
}
export const showCode = (code: string) => code.replace(/(.{4})(?=.)/g, '$1-');
export const inviteLink = (code: string) => `${location.origin}${location.pathname}#/join?code=${showCode(code)}`;

const LINK_KEY = 'worksemble-join-code';
/** An invitation link stays remembered in this tab until it is used, also through signing up. */
export const linkCode = () => { try { return sessionStorage.getItem(LINK_KEY) || ''; } catch { return ''; } };
export function setLinkCode(code: string): void {
  try {
    if (code) sessionStorage.setItem(LINK_KEY, code);
    else sessionStorage.removeItem(LINK_KEY);
  } catch { /* private mode */ }
}

function toInvite(orgId: string, code: string, data: Record<string, unknown>): Invite {
  return { ...(data as unknown as Invite), code, orgId, expires: (data.expiresAt as Timestamp).toMillis() };
}

/** Finds what a code is for. Throws a message for people when it does not work. */
export async function findInvite(text: unknown): Promise<Invite> {
  const code = cleanCode(text);
  if (!code) throw new Error(tr('Enter your invitation code.'));
  const unknown = () => new Error(tr('This code does not work. It may have been used, cancelled or replaced. Ask for a new one.'));
  if (code.length !== 12) throw new Error(tr('An invitation code has 12 letters and numbers.'));
  const found = await getDoc(pointer(code));
  if (!found.exists()) throw unknown();
  const { orgId } = found.data() as { orgId: string };
  const snap = await getDoc(org(orgId, 'invites', code));
  if (!snap.exists()) throw unknown();
  const invite = toInvite(orgId, code, snap.data());
  if (invite.expires <= Date.now()) throw new Error(tr('This code has expired. Ask for a new one.'));
  return invite;
}

/* ------------------------------ joining ------------------------------ */

/**
 * Uses a code. A personal code and an open workspace link open the workspace at once; otherwise it sends a request.
 * `input` holds the registration details when the account has no profile yet.
 */
export async function joinWorkspace(user: User, invite: Invite, input: Record<string, string> | null): Promise<'joined' | 'requested'> {
  const email = emailOf(user);
  const profileRef = doc(db(), 'users', user.uid);
  const [profileSnap, memberSnap] = await Promise.all([getDoc(profileRef), getDoc(org(invite.orgId, 'members', user.uid))]);
  if (memberSnap.exists()) {
    throw new Error(memberSnap.data().status === 'active'
      ? tr('You are already in this workspace.')
      : tr('Your access to this workspace is paused. Ask an owner or admin to turn it on again.'));
  }
  const profile = profileSnap.exists() ? profileSnap.data() as Profile : null;
  const typed = input ? `${input.firstName || ''} ${input.lastName || ''}`.trim() : '';
  const displayName = (typed || profile?.displayName || user.displayName || email).slice(0, 120);
  const batch = writeBatch(db());
  let extra: Record<string, unknown>;

  if (invite.kind === 'person') {
    const employeeId = invite.employeeId as string;
    batch.set(org(invite.orgId, 'members', user.uid), {
      uid: user.uid, email, displayName, role: invite.role, employeeId, status: 'active',
      inviteCode: invite.code, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: user.uid
    });
    batch.update(org(invite.orgId, 'employees', employeeId), { authUid: user.uid, email, status: 'Active', updatedAt: serverTimestamp() });
    batch.delete(org(invite.orgId, 'invites', invite.code));
    batch.delete(pointer(invite.code));
    extra = { memberships: withMembership(profile, { orgId: invite.orgId, orgName: invite.orgName, role: invite.role, employeeId, status: 'active' }) };
  } else if (invite.auto) {
    // The department stays open until an owner or admin chooses it (firestore.rules require this).
    const employeeId = `emp_${user.uid}_${Date.now().toString(36)}`;
    batch.set(org(invite.orgId, 'employees', employeeId), {
      id: employeeId, name: displayName, initials: displayName.split(/\s+/).slice(0, 2).map(word => word[0].toUpperCase()).join(''), avatarTone: 'blue',
      title: '', department: 'Unassigned', team: '', roleLevel: 'Employee', status: 'Active', phone: '', location: '', email, authUid: user.uid,
      joined: new Date().toISOString().slice(0, 10), createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    });
    batch.set(org(invite.orgId, 'members', user.uid), {
      uid: user.uid, email, displayName, role: 'employee', employeeId, status: 'active',
      inviteCode: invite.code, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: user.uid
    });
    extra = { memberships: withMembership(profile, { orgId: invite.orgId, orgName: invite.orgName, role: 'employee', employeeId, status: 'active' }), pendingJoin: null };
  } else {
    const request = org(invite.orgId, 'joinRequests', user.uid);
    if (!(await getDoc(request)).exists()) {
      batch.set(request, { uid: user.uid, email, displayName, code: invite.code, createdAt: serverTimestamp() });
    }
    extra = { pendingJoin: { orgId: invite.orgId, orgName: invite.orgName } };
  }

  if (input) {
    await stageProfile(batch, user, profile, input, { accountType: 'individual', field: '', teamSize: '', roleTitle: '', ...extra })();
  } else {
    batch.update(profileRef, { ...extra, updatedAt: serverTimestamp() });
    await batch.commit();
  }
  setLinkCode('');
  if (!opensAtOnce(invite)) return 'requested';
  rememberWorkspace(user.uid, invite.orgId);
  return 'joined';
}

/** The workspace someone asked to join, while nobody has answered yet. */
export async function findPending(uid: string, profile: Profile | null): Promise<Pending | null> {
  const pending = profile?.pendingJoin;
  if (!pending?.orgId) return null;
  const snap = await getDoc(org(pending.orgId, 'joinRequests', uid)).catch(() => null);
  return snap?.exists() ? pending : null;
}

export async function cancelRequest(uid: string, pending: Pending): Promise<void> {
  const batch = writeBatch(db());
  batch.delete(org(pending.orgId, 'joinRequests', uid));
  batch.update(doc(db(), 'users', uid), { pendingJoin: null, updatedAt: serverTimestamp() });
  await batch.commit();
}

const lastKey = (uid: string) => `worksemble-workspace-${uid}`;
/** Which of someone's workspaces opens on this device. */
export const rememberedWorkspace = (uid: string) => { try { return localStorage.getItem(lastKey(uid)); } catch { return null; } };
export function rememberWorkspace(uid: string, orgId: string): void {
  try { localStorage.setItem(lastKey(uid), orgId); } catch { /* private mode */ }
}

/* ------------------------------ managing access (owners and admins) ------------------------------ */

export async function fetchAccess(orgId: string): Promise<Access> {
  const [invites, requests] = await Promise.all([
    getDocs(collection(db(), 'organizations', orgId, 'invites')),
    getDocs(collection(db(), 'organizations', orgId, 'joinRequests'))
  ]);
  return {
    invites: invites.docs.map(d => toInvite(orgId, d.id, d.data())),
    requests: requests.docs.map(d => ({ ...(d.data() as JoinRequest), uid: d.id }))
  };
}

const removeInvite = (batch: WriteBatch, invite: Invite) => {
  batch.delete(org(invite.orgId, 'invites', invite.code));
  batch.delete(pointer(invite.code));
};
/** The invitations for one employee, or the team codes when there is none. */
const invitesFor = (state: AppState, employeeId: string | null) => state.cloud.access.invites.filter(invite => invite.employeeId === employeeId);

/** The invitation that can be used right now. */
export const openInvite = (state: AppState, employeeId: string | null) =>
  invitesFor(state, employeeId).find(invite => invite.expires > Date.now());
/** The real person behind an employee record. */
export const memberOf = (state: AppState, employeeId: string) =>
  state.members.find(member => member.employeeId === employeeId && member.status === 'active');
export const isAdmin = (state: AppState) => !!state.cloudMode && ['owner', 'admin'].includes(state.cloud.membership.role);
/** Owners manage everyone else; admins manage managers and employees. */
export const canManage = (state: AppState, member: Member) => isAdmin(state) && member.uid !== state.cloud.membership.uid
  && (state.cloud.membership.role === 'owner' || ['manager', 'employee'].includes(member.role));

/** Makes a new code for an employee record, or for the whole team. Earlier ones stop working. */
export async function createInvite(state: AppState, employeeId: string | null, role: Role, auto = false): Promise<Invite> {
  const { orgId, membership } = state.cloud;
  const kind = employeeId ? 'person' : 'team';
  const old = invitesFor(state, employeeId);
  const code = newCode();
  const expiresAt = Timestamp.fromMillis(Date.now() + VALID_DAYS[kind] * 86400000);
  const data = {
    kind, role, employeeId, expiresAt, auto: kind === 'team' && auto,
    orgName: state.organization.name,
    name: state.employees.find(emp => emp.id === employeeId)?.name || '',
    createdBy: membership.uid,
    createdAt: serverTimestamp()
  };
  const batch = writeBatch(db());
  old.forEach(invite => removeInvite(batch, invite));
  batch.set(org(orgId, 'invites', code), data);
  batch.set(pointer(code), { orgId });
  await batch.commit();
  const invite = toInvite(orgId, code, data);
  state.cloud.access.invites = [...state.cloud.access.invites.filter(other => !old.includes(other)), invite];
  return invite;
}

export async function cancelInvites(state: AppState, employeeId: string | null): Promise<void> {
  const old = invitesFor(state, employeeId);
  const batch = writeBatch(db());
  old.forEach(invite => removeInvite(batch, invite));
  await batch.commit();
  state.cloud.access.invites = state.cloud.access.invites.filter(invite => !old.includes(invite));
}

/** Lets someone in who asked: as an existing employee record, or as a new one. */
export async function acceptRequest(state: AppState, request: JoinRequest, employeeId: string | null, role: Role, details: { title: string; department: string }): Promise<void> {
  const { orgId, membership } = state.cloud;
  const admit = (batch: WriteBatch, id: string) => {
    batch.set(org(orgId, 'members', request.uid), {
      uid: request.uid, email: request.email, displayName: request.displayName, role, employeeId: id, status: 'active',
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: membership.uid
    });
    batch.delete(org(orgId, 'joinRequests', request.uid));
    invitesFor(state, id).forEach(invite => removeInvite(batch, invite));
  };
  let id = employeeId;
  if (id) {
    const batch = writeBatch(db());
    batch.update(org(orgId, 'employees', id), { authUid: request.uid, email: request.email, status: 'Active', updatedAt: serverTimestamp() });
    admit(batch, id);
    await batch.commit();
    Object.assign(state.employees.find(emp => emp.id === id) || {}, { email: request.email, status: 'Active' });
  } else {
    const created = await createEmployee(state, { ...details, name: request.displayName, email: request.email }, (batch: WriteBatch, newId: string) => {
      admit(batch, newId);
      return { authUid: request.uid, status: 'Active' };
    });
    id = created.employee.id as string;
    state.employees.push(created.employee);
    state.growthRecords[id] = created.growth;
  }
  state.members.push({ uid: request.uid, displayName: request.displayName, email: request.email, role, status: 'active', employeeId: id });
  state.cloud.access.requests = state.cloud.access.requests.filter(other => other.uid !== request.uid);
  state.cloud.access.invites = state.cloud.access.invites.filter(invite => invite.employeeId !== id);
}

export async function declineRequest(state: AppState, uid: string): Promise<void> {
  await deleteDoc(org(state.cloud.orgId, 'joinRequests', uid));
  state.cloud.access.requests = state.cloud.access.requests.filter(request => request.uid !== uid);
}

export async function changeRole(state: AppState, member: Member, role: Role): Promise<void> {
  await updateDoc(org(state.cloud.orgId, 'members', member.uid), { role, updatedAt: serverTimestamp() });
  member.role = role;
}

/** Ends someone's access at once. Their employee record and history stay, and can be connected again. */
export async function removeAccess(state: AppState, member: Member): Promise<void> {
  const batch = writeBatch(db());
  batch.delete(org(state.cloud.orgId, 'members', member.uid));
  if (member.employeeId) batch.update(org(state.cloud.orgId, 'employees', member.employeeId), { authUid: null, status: 'Inactive', updatedAt: serverTimestamp() });
  await batch.commit();
  state.members = state.members.filter(other => other.uid !== member.uid);
  const employee = state.employees.find(emp => emp.id === member.employeeId);
  if (employee) employee.status = 'Inactive';
}

/** Reads the people again, for example to see whether someone has joined meanwhile. */
export async function refreshPeople(state: AppState): Promise<void> {
  const { orgId } = state.cloud;
  const list = (name: string) => getDocs(collection(db(), 'organizations', orgId, name));
  const [access, members, employees] = await Promise.all([fetchAccess(orgId), list('members'), list('employees')]);
  state.cloud.access = access;
  state.members = members.docs.map(d => ({ employeeId: null, status: 'active', displayName: '', ...d.data(), uid: d.id }) as unknown as Member);
  state.employees = employees.docs.map(d => mapEmployee({ id: d.id, ...d.data() }) as Employee);
}
