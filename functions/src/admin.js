/* Shared Admin SDK initialisation and helpers for Worksemble Cloud Functions. */
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { setGlobalOptions } from 'firebase-functions/v2';
import { HttpsError } from 'firebase-functions/v2/https';
import crypto from 'node:crypto';

initializeApp();

// Applied before any function is declared (every function module imports this file first).
setGlobalOptions({ region: 'us-central1', maxInstances: 10 });

export const db = getFirestore();
export const auth = getAuth();
export { FieldValue, HttpsError };

export const ROLE_VALUES = ['owner', 'admin', 'manager', 'employee'];
export const EMPLOYEE_STATUSES = ['Active', 'Onboarding', 'Invited', 'Inactive'];
export const AVATAR_TONES = ['blue', 'yellow', 'red', 'navy'];
export const MAX_OWNED_ORGS = 3;

/* ------------------------------------------------------------------ */
/* Dates                                                              */
/* ------------------------------------------------------------------ */

/** YYYY-MM-DD in UTC. Client-facing date fields in Worksemble are plain ISO dates. */
export function toDateStr(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function addDaysToDateStr(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return toDateStr(d);
}

/* ------------------------------------------------------------------ */
/* Auth helpers                                                       */
/* ------------------------------------------------------------------ */

export function requireAuth(request) {
  if (!request.auth?.uid) {
    throw new HttpsError('unauthenticated', 'You must be signed in.');
  }
  return request.auth.uid;
}

export function memberRef(orgId, uid) {
  return db.doc(`organizations/${orgId}/members/${uid}`);
}

export async function getMember(orgId, uid) {
  const snap = await memberRef(orgId, uid).get();
  return snap.exists ? { uid, ...snap.data() } : null;
}

export async function requireMember(orgId, uid) {
  const member = await getMember(orgId, uid);
  if (!member || member.status !== 'active') {
    throw new HttpsError('permission-denied', 'You do not have access to this organization.');
  }
  return member;
}

export async function requireEmployer(orgId, uid) {
  const member = await requireMember(orgId, uid);
  if (!['owner', 'admin', 'manager'].includes(member.role)) {
    throw new HttpsError('permission-denied', 'This action requires an employer role (owner, admin or manager).');
  }
  return member;
}

export async function requireAdmin(orgId, uid) {
  const member = await requireMember(orgId, uid);
  if (!['owner', 'admin'].includes(member.role)) {
    throw new HttpsError('permission-denied', 'This action requires an administrator role (owner or admin).');
  }
  return member;
}

/* ------------------------------------------------------------------ */
/* Custom claims (mirrors membership; rules use memberships as source) */
/* ------------------------------------------------------------------ */

export async function syncCustomClaims(uid, orgId, roleOrNull) {
  const user = await auth.getUser(uid);
  const existing = user.customClaims || {};
  const orgs = { ...(existing.orgs || {}) };
  if (roleOrNull) orgs[orgId] = roleOrNull;
  else delete orgs[orgId];
  const nextClaims = { ...existing, orgs };
  if (Object.keys(orgs).length === 0) delete nextClaims.orgs;
  await auth.setCustomUserClaims(uid, nextClaims);
}

/* ------------------------------------------------------------------ */
/* users/{uid} profile + membership directory                         */
/* ------------------------------------------------------------------ */

export async function getOrInitUserDoc(user) {
  const ref = db.doc(`users/${user.uid}`);
  const snap = await ref.get();
  if (snap.exists) return snap.data();
  const now = FieldValue.serverTimestamp();
  const profile = {
    email: user.email || '',
    displayName: user.displayName || (user.email ? user.email.split('@')[0] : 'Member'),
    memberships: [],
    createdAt: now,
    updatedAt: now
  };
  await ref.set(profile, { merge: true });
  return profile;
}

/**
 * Inserts or updates one organization entry in users/{uid}.memberships.
 * Entry = { orgId, orgName, role, employeeId, status }. status 'removed' deletes the entry.
 * profile ({ email, displayName }) is only used when the user document does not exist yet.
 */
export async function upsertUserMembership(uid, entry, profile = {}) {
  const ref = db.doc(`users/${uid}`);
  await db.runTransaction(async txn => {
    const snap = await txn.get(ref);
    const existing = snap.exists ? snap.data() : {};
    const existingList = Array.isArray(existing.memberships) ? existing.memberships : [];
    const prev = existingList.find(m => m.orgId === entry.orgId) || null;
    const memberships = existingList.filter(m => m.orgId !== entry.orgId);
    if (entry.status !== 'removed') {
      memberships.push({
        orgId: entry.orgId,
        orgName: entry.orgName || prev?.orgName || '',
        role: entry.role,
        employeeId: entry.employeeId ?? null,
        status: entry.status || 'active'
      });
    }
    const base = snap.exists
      ? {}
      : {
          email: profile.email || '',
          displayName: profile.displayName || (profile.email ? profile.email.split('@')[0] : 'Member'),
          createdAt: FieldValue.serverTimestamp()
        };
    txn.set(ref, { ...base, memberships, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
}

export async function readUserDoc(uid) {
  const snap = await db.doc(`users/${uid}`).get();
  return snap.exists ? snap.data() : null;
}

/* ------------------------------------------------------------------ */
/* Validation / small utilities                                       */
/* ------------------------------------------------------------------ */

export function cleanString(value, { min = 0, max = 200, field = 'value', required = true } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new HttpsError('invalid-argument', `${field} is required.`);
    return '';
  }
  if (typeof value !== 'string') throw new HttpsError('invalid-argument', `${field} must be text.`);
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw new HttpsError('invalid-argument', `${field} must be between ${min} and ${max} characters.`);
  }
  if (!required && trimmed.length === 0) return '';
  return trimmed;
}

export function cleanStringList(value, { maxItems = 40, maxLength = 80, field = 'list' } = {}) {
  if (!Array.isArray(value)) throw new HttpsError('invalid-argument', `${field} must be a list.`);
  const out = [];
  for (const item of value) {
    if (typeof item !== 'string') throw new HttpsError('invalid-argument', `${field} must contain text values.`);
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > maxLength) throw new HttpsError('invalid-argument', `${field} contains an invalid entry.`);
    if (!out.includes(trimmed)) out.push(trimmed);
  }
  if (out.length === 0) throw new HttpsError('invalid-argument', `${field} cannot be empty.`);
  if (out.length > maxItems) throw new HttpsError('invalid-argument', `${field} cannot contain more than ${maxItems} entries.`);
  return out;
}

export function isEmail(value) {
  return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 320;
}

export function generateTempPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(12);
  let body = '';
  for (let i = 0; i < 10; i++) body += alphabet[bytes[i] % alphabet.length];
  return `Ws-${body}!7aA`;
}

export function initialsOf(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export async function writeAuditLog(orgId, { empId = null, type = 'system', text, actorUid = 'system' }) {
  await db.collection(`organizations/${orgId}/activityLog`).add({
    empId,
    type,
    text,
    date: toDateStr(),
    actorUid,
    createdAt: FieldValue.serverTimestamp()
  });
}

/* ------------------------------------------------------------------ */
/* Notification helper (notifications are written only by Functions)  */
/* ------------------------------------------------------------------ */

/**
 * Executes queued write callbacks (batch => void) in chunks, using a fresh WriteBatch per chunk.
 * Keeps every trigger/scheduled function well under Firestore's 500-write batch limit.
 */
export async function flushOps(ops, chunkSize = 250) {
  for (let i = 0; i < ops.length; i += chunkSize) {
    const batch = db.batch();
    for (const apply of ops.slice(i, i + chunkSize)) apply(batch);
    await batch.commit();
  }
}

export async function queueNotification(batch, orgId, { id = null, visibleTo, recipientEmployeeId = null, category, title, detail = '', route, targetId = null }) {
  if (!['all', 'employer', 'employee'].includes(visibleTo)) throw new Error(`Invalid notification audience: ${visibleTo}`);
  const ref = id
    ? db.doc(`organizations/${orgId}/notifications/${id}`)
    : db.collection(`organizations/${orgId}/notifications`).doc();
  batch.set(ref, {
    category,
    title,
    detail,
    route,
    targetId,
    visibleTo,
    ...(visibleTo === 'employee' ? { recipientEmployeeId } : {}),
    createdAt: FieldValue.serverTimestamp(),
    createdBy: 'system'
  });
  return ref;
}
