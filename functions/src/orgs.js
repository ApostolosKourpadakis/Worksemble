/* Organization + membership lifecycle callables (owner / admin operations). */
import { onCall } from 'firebase-functions/v2/https';
import {
  db, auth, FieldValue, HttpsError,
  ROLE_VALUES, EMPLOYEE_STATUSES, AVATAR_TONES, MAX_OWNED_ORGS,
  requireAuth, requireAdmin, getMember, memberRef,
  syncCustomClaims, readUserDoc, upsertUserMembership,
  cleanString, cleanStringList, isEmail, generateTempPassword, initialsOf, toDateStr, writeAuditLog
} from './admin.js';

/* ------------------------------------------------------------------ */
/* createOrganization                                                  */
/* ------------------------------------------------------------------ */

export const createOrganization = onCall(async request => {
  const uid = requireAuth(request);
  const data = request.data || {};

  const name = cleanString(data.name, { min: 2, max: 100, field: 'Organization name' });
  const industry = cleanString(data.industry, { min: 1, max: 120, field: 'Industry', required: false }) || 'General';
  const timezone = cleanString(data.timezone, { min: 1, max: 60, field: 'Timezone', required: false }) || 'UTC';
  const language = cleanString(data.language, { min: 1, max: 40, field: 'Language', required: false }) || 'English (EN)';
  const departments = Array.isArray(data.departments) && data.departments.length
    ? cleanStringList(data.departments, { maxItems: 25, maxLength: 60, field: 'Departments' })
    : ['Operations', 'Administration'];
  const teams = Array.isArray(data.teams) && data.teams.length
    ? cleanStringList(data.teams, { maxItems: 30, maxLength: 60, field: 'Teams' })
    : ['General'];

  const userDoc = await readUserDoc(uid);
  const memberships = Array.isArray(userDoc?.memberships) ? userDoc.memberships : [];
  const ownedCount = memberships.filter(m => m.role === 'owner' && m.status === 'active').length;
  if (ownedCount >= MAX_OWNED_ORGS) {
    throw new HttpsError('resource-exhausted', `An account can own at most ${MAX_OWNED_ORGS} organizations.`);
  }

  let authUser;
  try {
    authUser = await auth.getUser(uid);
  } catch {
    throw new HttpsError('unauthenticated', 'Your account could not be verified. Please sign in again.');
  }

  const email = authUser.email || request.auth.token.email || '';
  const displayName = authUser.displayName || (email ? email.split('@')[0] : 'Owner');
  const orgRef = db.collection('organizations').doc();
  const orgId = orgRef.id;
  const now = FieldValue.serverTimestamp();

  const batch = db.batch();
  batch.set(orgRef, {
    name,
    industry,
    timezone,
    language,
    departments,
    teams,
    settings: {
      kpiConfig: { showTrainingRate: true, showTaskRate: true, showActiveStaff: true, showUpcomingEvents: true },
      notifPrefs: { trainingAssigned: true, scheduleChanges: true, taskDeadlines: true, spaceAnnouncements: true }
    },
    createdAt: now,
    updatedAt: now,
    createdBy: uid
  });
  batch.set(orgRef.collection('members').doc(uid), {
    uid,
    email,
    displayName,
    role: 'owner',
    employeeId: null,
    status: 'active',
    createdAt: now,
    updatedAt: now,
    createdBy: uid
  });
  batch.set(orgRef.collection('activityLog').doc(), {
    empId: null,
    type: 'system',
    text: `Organization “${name}” created`,
    date: toDateStr(),
    actorUid: uid,
    createdAt: now
  });
  await batch.commit();

  await upsertUserMembership(
    uid,
    { orgId, orgName: name, role: 'owner', employeeId: null, status: 'active' },
    { email, displayName }
  );
  await syncCustomClaims(uid, orgId, 'owner');

  return { ok: true, orgId };
});

/* ------------------------------------------------------------------ */
/* provisionEmployeeAccount                                            */
/* ------------------------------------------------------------------ */

function validateNewEmployee(org, input = {}) {
  const name = cleanString(input.name, { min: 2, max: 120, field: 'Employee name' });
  const title = cleanString(input.title, { min: 1, max: 120, field: 'Job title', required: false }) || 'Team Member';
  const department = cleanString(input.department, { min: 1, max: 60, field: 'Department' });
  const team = cleanString(input.team, { min: 1, max: 60, field: 'Team' });
  const orgDepartments = org.departments || [];
  const orgTeams = org.teams || [];
  if (!orgDepartments.includes(department)) {
    throw new HttpsError('invalid-argument', `Department must be one of: ${orgDepartments.join(', ')}.`);
  }
  if (!orgTeams.includes(team)) {
    throw new HttpsError('invalid-argument', `Team must be one of: ${orgTeams.join(', ')}.`);
  }
  const roleLevel = cleanString(input.roleLevel, { min: 1, max: 60, field: 'Role level', required: false }) || 'Employee';
  const status = input.status === undefined ? 'Active' : input.status;
  if (!EMPLOYEE_STATUSES.includes(status)) {
    throw new HttpsError('invalid-argument', `Status must be one of: ${EMPLOYEE_STATUSES.join(', ')}.`);
  }
  const phone = cleanString(input.phone, { min: 0, max: 40, field: 'Phone', required: false });
  const location = cleanString(input.location, { min: 0, max: 80, field: 'Location', required: false }) || team;
  return { name, title, department, team, roleLevel, status, phone, location };
}

export const provisionEmployeeAccount = onCall(async request => {
  const uid = requireAuth(request);
  const data = request.data || {};
  const orgId = cleanString(data.orgId, { min: 1, max: 128, field: 'Organization id' });
  const caller = await requireAdmin(orgId, uid);

  const memberRole = data.memberRole || 'employee';
  if (!ROLE_VALUES.includes(memberRole)) {
    throw new HttpsError('invalid-argument', 'Invalid role.');
  }
  if ((memberRole === 'owner' || memberRole === 'admin') && caller.role !== 'owner') {
    throw new HttpsError('permission-denied', 'Only an organization owner can add admins or other owners.');
  }

  const orgSnap = await db.doc(`organizations/${orgId}`).get();
  if (!orgSnap.exists) throw new HttpsError('not-found', 'Organization not found.');
  const org = orgSnap.data();

  const employeeInput = data.employee || {};
  const existingEmployeeId = data.employeeId || null;

  /* Resolve the employee record this account will represent. */
  let employeeId;
  let existingEmployee = null;
  let newEmployeeFields = null;

  if (existingEmployeeId) {
    employeeId = cleanString(existingEmployeeId, { min: 1, max: 128, field: 'Employee id' });
    const snap = await db.doc(`organizations/${orgId}/employees/${employeeId}`).get();
    if (!snap.exists) throw new HttpsError('not-found', 'Employee record not found.');
    existingEmployee = snap.data();
    if (existingEmployee.authUid) {
      throw new HttpsError('already-exists', 'This employee already has a linked sign-in account.');
    }
  } else {
    employeeId = db.collection(`organizations/${orgId}/employees`).doc().id;
    newEmployeeFields = validateNewEmployee(org, employeeInput);
  }

  const rawEmail = employeeInput.email || existingEmployee?.email || '';
  const email = String(rawEmail).trim().toLowerCase();
  if (!isEmail(email)) throw new HttpsError('invalid-argument', 'A valid employee email is required.');

  /* One member per email within an organization. */
  const duplicateEmail = await db.collection(`organizations/${orgId}/members`).where('email', '==', email).limit(1).get();
  if (!duplicateEmail.empty) {
    throw new HttpsError('already-exists', 'This email already belongs to a member of this organization.');
  }

  /* Resolve or create the Firebase Auth user. */
  let authUser = null;
  try {
    authUser = await auth.getUserByEmail(email);
  } catch (err) {
    if (err?.code !== 'auth/user-not-found') throw err;
  }

  let createdAuthUser = false;
  let generatedPassword = null;
  if (!authUser) {
    const password = typeof data.password === 'string' && data.password.length >= 8 ? data.password : null;
    if (data.password !== undefined && !password) {
      throw new HttpsError('invalid-argument', 'Password must be at least 8 characters.');
    }
    generatedPassword = password || generateTempPassword();
    try {
      authUser = await auth.createUser({
        email,
        password: generatedPassword,
        displayName: newEmployeeFields?.name || existingEmployee?.name || 'Team Member',
        emailVerified: false
      });
      createdAuthUser = true;
    } catch (err) {
      if (err?.code === 'auth/email-already-exists') {
        authUser = await auth.getUserByEmail(email);
      } else {
        throw err;
      }
    }
  }
  const targetUid = authUser.uid;

  const alreadyMember = await memberRef(orgId, targetUid).get();
  if (alreadyMember.exists) {
    if (createdAuthUser) await auth.deleteUser(targetUid).catch(() => {});
    throw new HttpsError('already-exists', 'This user is already a member of this organization.');
  }

  const now = FieldValue.serverTimestamp();
  const displayName = existingEmployee?.name || newEmployeeFields?.name || authUser.displayName || email.split('@')[0];
  const avatarTone = AVATAR_TONES[Math.floor(Math.random() * AVATAR_TONES.length)];

  try {
    if (newEmployeeFields) {
      await db.doc(`organizations/${orgId}/employees/${employeeId}`).set({
        id: employeeId,
        ...newEmployeeFields,
        initials: initialsOf(newEmployeeFields.name),
        avatarTone,
        email,
        joined: toDateStr(),
        authUid: targetUid,
        createdAt: now,
        updatedAt: now
      });
    } else {
      await db.doc(`organizations/${orgId}/employees/${employeeId}`).set({
        email,
        authUid: targetUid,
        updatedAt: now
      }, { merge: true });
    }

    const compensationNote = cleanString(employeeInput.compensationNote, { min: 0, max: 500, field: 'Compensation note', required: false });
    if (compensationNote) {
      await db.doc(`organizations/${orgId}/hrPrivate/${employeeId}`).set({
        compensationNote,
        updatedAt: now
      }, { merge: true });
    }

    await memberRef(orgId, targetUid).set({
      uid: targetUid,
      email,
      displayName,
      role: memberRole,
      employeeId,
      status: 'active',
      createdAt: now,
      updatedAt: now,
      createdBy: uid
    });

    // An existing Auth account may have been disabled when it lost its last membership; re-enable it
    // now that it belongs to an active organization again.
    if (!createdAuthUser && authUser.disabled) {
      await auth.updateUser(targetUid, { disabled: false });
    }

    await upsertUserMembership(
      targetUid,
      { orgId, orgName: org.name || '', role: memberRole, employeeId, status: 'active' },
      { email, displayName }
    );
    await syncCustomClaims(targetUid, orgId, memberRole);
    await writeAuditLog(orgId, {
      empId: employeeId,
      type: 'system',
      text: `Provisioned ${memberRole} account for ${displayName}`,
      actorUid: uid
    });
  } catch (err) {
    if (createdAuthUser) await auth.deleteUser(targetUid).catch(() => {});
    throw err;
  }

  return {
    ok: true,
    uid: targetUid,
    employeeId,
    role: memberRole,
    created: createdAuthUser,
    tempPassword: generatedPassword
  };
});

/* ------------------------------------------------------------------ */
/* setMemberRole                                                       */
/* ------------------------------------------------------------------ */

export const setMemberRole = onCall(async request => {
  const uid = requireAuth(request);
  const data = request.data || {};
  const orgId = cleanString(data.orgId, { min: 1, max: 128, field: 'Organization id' });
  const targetUid = cleanString(data.uid, { min: 1, max: 128, field: 'Member uid' });
  const role = data.role;
  if (!ROLE_VALUES.includes(role)) throw new HttpsError('invalid-argument', 'Invalid role.');

  const caller = await requireAdmin(orgId, uid);
  if (targetUid === uid) {
    throw new HttpsError('failed-precondition', 'You cannot change your own role. Ask another owner to do it.');
  }

  const target = await getMember(orgId, targetUid);
  if (!target) throw new HttpsError('not-found', 'Member not found.');
  if (target.status !== 'active') throw new HttpsError('failed-precondition', 'This member is not active.');
  if (target.role === role) return { ok: true, role, unchanged: true };

  const involvesOwnerOrAdmin = ['owner', 'admin'].includes(target.role) || ['owner', 'admin'].includes(role);
  if (involvesOwnerOrAdmin && caller.role !== 'owner') {
    throw new HttpsError('permission-denied', 'Only an organization owner can grant or change admin/owner roles.');
  }

  if (target.role === 'owner' && role !== 'owner') {
    const owners = await db.collection(`organizations/${orgId}/members`).where('role', '==', 'owner').get();
    const otherOwners = owners.docs.filter(doc => doc.id !== targetUid && doc.data().status === 'active');
    if (otherOwners.length === 0) {
      throw new HttpsError('failed-precondition', 'An organization must keep at least one active owner.');
    }
  }

  await memberRef(orgId, targetUid).set({ role, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  await upsertUserMembership(targetUid, {
    orgId,
    orgName: data.orgName || target.orgName || '',
    role,
    employeeId: target.employeeId ?? null,
    status: 'active'
  });
  await syncCustomClaims(targetUid, orgId, role);

  await writeAuditLog(orgId, {
    empId: target.employeeId ?? null,
    type: 'system',
    text: `Changed role for ${target.displayName || target.email} from ${target.role} to ${role}`,
    actorUid: uid
  });

  return { ok: true, role };
});

/* ------------------------------------------------------------------ */
/* removeMember                                                        */
/* ------------------------------------------------------------------ */

export const removeMember = onCall(async request => {
  const uid = requireAuth(request);
  const data = request.data || {};
  const orgId = cleanString(data.orgId, { min: 1, max: 128, field: 'Organization id' });
  const targetUid = cleanString(data.uid, { min: 1, max: 128, field: 'Member uid' });

  const caller = await requireAdmin(orgId, uid);
  if (targetUid === uid) {
    throw new HttpsError('failed-precondition', 'You cannot remove your own membership.');
  }

  const target = await getMember(orgId, targetUid);
  if (!target) throw new HttpsError('not-found', 'Member not found.');

  if (target.role === 'owner') {
    if (caller.role !== 'owner') throw new HttpsError('permission-denied', 'Only an owner can remove an owner.');
    const owners = await db.collection(`organizations/${orgId}/members`).where('role', '==', 'owner').get();
    const otherActiveOwners = owners.docs.filter(doc => doc.id !== targetUid && doc.data().status === 'active');
    if (otherActiveOwners.length === 0) {
      throw new HttpsError('failed-precondition', 'An organization must keep at least one active owner.');
    }
  } else if (target.role === 'admin' && caller.role !== 'owner') {
    throw new HttpsError('permission-denied', 'Only an owner can remove an admin.');
  }

  const now = FieldValue.serverTimestamp();
  const batch = db.batch();
  batch.set(memberRef(orgId, targetUid), { status: 'disabled', disabledAt: now, updatedAt: now, disabledBy: uid }, { merge: true });
  if (target.employeeId) {
    batch.set(db.doc(`organizations/${orgId}/employees/${target.employeeId}`), { authUid: null, updatedAt: now }, { merge: true });
  }
  batch.set(db.collection(`organizations/${orgId}/activityLog`).doc(), {
    empId: target.employeeId ?? null,
    type: 'system',
    text: `Removed ${target.displayName || target.email} from the organization`,
    date: toDateStr(),
    actorUid: uid,
    createdAt: now
  });
  await batch.commit();

  /* Remove this org from the user's directory, then lock the Auth account only when no active orgs remain. */
  await upsertUserMembership(targetUid, { orgId, status: 'removed' });
  await syncCustomClaims(targetUid, orgId, null);

  const afterDoc = await readUserDoc(targetUid);
  const activeRemaining = (Array.isArray(afterDoc?.memberships) ? afterDoc.memberships : []).filter(m => m.status === 'active');
  try {
    await auth.revokeRefreshTokens(targetUid);
    if (activeRemaining.length === 0) {
      await auth.updateUser(targetUid, { disabled: true });
    }
  } catch (err) {
    if (err?.code !== 'auth/user-not-found') throw err;
  }

  return { ok: true, disabledAuthAccount: activeRemaining.length === 0 };
});
