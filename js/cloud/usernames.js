/* Unique usernames.
 *
 * Every username is reserved by usernames/{lowercase username}. A reservation is always written
 * in the same batch as users/{uid}, and firestore.rules reject the batch when the name is taken,
 * so two people can never hold the same username even if they submit at the same moment.
 */
import { doc, getDoc, serverTimestamp } from 'firebase/firestore';
import { requireFirebase } from './firebase.js';
import { usernameKey } from './profile-model.ts';
import { tr } from '../i18n/i18n.ts';

const reservationRef = username => doc(requireFirebase().db, 'usernames', usernameKey(username));

export async function isUsernameAvailable(username) {
  return !(await getDoc(reservationRef(username))).exists();
}

/** Adds the reservation change to `batch` and returns the username fields for users/{uid}. */
export function reserveUsername(batch, username, currentKey = '') {
  const key = usernameKey(username);
  if (key !== currentKey) {
    batch.set(reservationRef(username), { createdAt: serverTimestamp() });
    if (currentKey) batch.delete(reservationRef(currentKey));
    return { username, usernameLower: key };
  }
  return { username };
}

export function usernameTakenError() {
  const err = new Error(tr('That username is already taken. Choose another one.'));
  err.code = 'username-taken';
  return err;
}

/** Commits a batch that may claim a username, turning a lost race into a clear error. */
export async function commitWithUsername(batch, username, currentKey = '') {
  try {
    await batch.commit();
  } catch (err) {
    if (usernameKey(username) !== currentKey && err && err.code === 'permission-denied') {
      const available = await isUsernameAvailable(username).catch(() => true);
      if (!available) throw usernameTakenError();
    }
    throw err;
  }
}
