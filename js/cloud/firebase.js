/* Firebase client bootstrap.
 * Reads VITE_FIREBASE_* values from .env.local (never commit that file) and initialises the SDK.
 * Set VITE_USE_FIREBASE_EMULATORS=true to point Auth / Firestore / Storage / Functions at local emulators.
 */
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import { getStorage, connectStorageEmulator } from 'firebase/storage';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';

const env = import.meta.env;

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: env.VITE_FIREBASE_PROJECT_ID || '',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: env.VITE_FIREBASE_APP_ID || ''
};

export const isFirebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);

const useEmulators = String(env.VITE_USE_FIREBASE_EMULATORS || '').toLowerCase() === 'true';
const functionsRegion = env.VITE_FIREBASE_FUNCTIONS_REGION || 'us-central1';

export const firebase = {
  app: null,
  auth: null,
  db: null,
  storage: null,
  functions: null,
  useEmulators,
  functionsRegion
};

if (isFirebaseConfigured) {
  firebase.app = initializeApp(firebaseConfig);
  firebase.auth = getAuth(firebase.app);
  firebase.db = getFirestore(firebase.app);
  firebase.storage = getStorage(firebase.app);
  firebase.functions = getFunctions(firebase.app, functionsRegion);

  if (useEmulators) {
    connectAuthEmulator(firebase.auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(firebase.db, '127.0.0.1', 8080);
    connectStorageEmulator(firebase.storage, '127.0.0.1', 9199);
    connectFunctionsEmulator(firebase.functions, '127.0.0.1', 5001);
  }
}

/** Returns the initialized Firebase services, throwing a clear error if env config is missing. */
export function requireFirebase() {
  if (!isFirebaseConfigured || !firebase.app) {
    throw new Error('Firebase is not configured. Copy .env.example to .env.local and fill in the VITE_FIREBASE_* values.');
  }
  return firebase;
}
