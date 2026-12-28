/* Loads every Worksemble module, in order. main.js imports this once the language is known.
 * The existing modules are classic IIFEs that attach to window.Worksemble.
 * Importing them in order preserves the original script-order behaviour while letting Vite bundle the app.
 */
import './pwa.js';
import './icons.js';
import './catalog.js';
import './training-model.js';
import './store.js';
import './components.js';
import './widgets.js';
import './modules/development.js';
import './modules/team.js';
import './modules/schedule.js';
import './modules/monitor.js';
import './modules/account.js';
import './modules/employee.js';
import './modals.js';
import './cloud/cloud-pages.js';
import './app.js';
import { firebase, isFirebaseConfigured } from './cloud/firebase.js';

window.Worksemble = window.Worksemble || {};
window.Worksemble.Firebase = { ...firebase, configured: isFirebaseConfigured };

if (isFirebaseConfigured) {
  console.info('[Worksemble] Live mode: Firebase Auth + Firestore connected for project:', firebase.app?.options?.projectId);
} else {
  console.warn('[Worksemble] Firebase env vars are missing (.env.local). Sign-in is unavailable; only the local demo can be opened.');
}
