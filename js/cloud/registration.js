/* The private profile (users/{uid}) that every new account gets, shared by "create a workspace" and "join a workspace". */
import { doc, serverTimestamp } from 'firebase/firestore';
import { requireFirebase } from './firebase.js';
import { reserveUsername, commitWithUsername } from './usernames.js';

/**
 * Adds the profile to `batch` and returns a function that commits the batch.
 * `extra` holds the fields that differ, such as memberships or a pending request.
 */
export function stageProfile(batch, user, profile, input, extra) {
  const clean = key => String(input[key] || '').trim();
  const username = clean('username');
  const currentKey = (profile && profile.usernameLower) || '';
  const profileRef = doc(requireFirebase().db, 'users', user.uid);
  const data = {
    ...reserveUsername(batch, username, currentKey),
    firstName: clean('firstName'),
    lastName: clean('lastName'),
    displayName: `${clean('firstName')} ${clean('lastName')}`.trim().slice(0, 120),
    birthDate: clean('birthDate'),
    updatedAt: serverTimestamp()
  };
  if (profile) {
    // The account type never changes once the profile exists.
    const { accountType: _accountType, field: _field, teamSize: _teamSize, roleTitle: _roleTitle, ...changes } = extra;
    batch.update(profileRef, { ...data, ...changes });
  } else {
    batch.set(profileRef, { ...data, ...extra, email: String(user.email || input.email || '').trim().toLowerCase(), createdAt: serverTimestamp() });
  }
  return () => commitWithUsername(batch, username, currentKey);
}

/** users/{uid}.memberships is a convenience copy; the rules only read organizations/{orgId}/members. */
export const withMembership = (profile, entry) =>
  [...((profile && profile.memberships) || []).filter(m => m && m.orgId !== entry.orgId), entry].slice(-10);
