/* Firebase Authentication helpers (email/password).
 * Wraps the SDK calls used by the sign-in / sign-up screens and returns
 * human-friendly error messages instead of raw Firebase codes.
 */
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
  onAuthStateChanged
} from 'firebase/auth';
import { requireFirebase } from './firebase.js';

function auth() {
  return requireFirebase().auth;
}

export function onAuthChange(callback) {
  return onAuthStateChanged(auth(), callback);
}

export async function signInWithEmail(email, password) {
  const credential = await signInWithEmailAndPassword(auth(), email, password);
  return credential.user;
}

export async function createAuthAccount(email, password, displayName) {
  const credential = await createUserWithEmailAndPassword(auth(), email, password);
  const user = credential.user;
  if (displayName) {
    try {
      await updateProfile(user, { displayName });
    } catch (err) {
      console.warn('[Worksemble] Could not update Auth display name:', err);
    }
  }
  return user;
}

export async function sendAccountVerification(user) {
  if (!user || user.emailVerified) return false;
  await sendEmailVerification(user);
  return true;
}

export async function resendPasswordReset(email) {
  await sendPasswordResetEmail(auth(), email);
}

export async function refreshAuthUser(user) {
  if (!user) return null;
  await user.reload();
  await user.getIdToken(true);
  return auth().currentUser || user;
}

export async function signOutAccount() {
  await signOut(auth());
}

export function friendlyAuthError(err) {
  const code = String(err && err.code ? err.code : '');
  switch (code) {
    case 'auth/invalid-email':
    case 'auth/missing-email':
      return 'Enter a valid email address.';
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Choose a stronger password (at least 8 characters).';
    case 'auth/missing-password':
      return 'Enter your password.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a few minutes and try again.';
    case 'auth/network-request-failed':
      return 'Network error. Check your connection and try again.';
    case 'auth/operation-not-allowed':
      return 'Email/password sign-in is not enabled for this Firebase project.';
    case 'auth/user-disabled':
      return 'This account has been disabled.';
    case 'unavailable':
      return 'Cannot reach the server right now. Check your connection and try again.';
    default:
      if (code === 'permission-denied' || code === 'firestore/permission-denied') {
        return 'The database refused this request. The latest Firestore security rules may not be deployed yet.';
      }
      return (err && err.message) ? String(err.message) : 'Something went wrong. Please try again.';
  }
}
