/* Installable app: service worker updates and the "Install app" option.
 * The service worker only stores Worksemble's own files (see vite.config.js); workspace data is never cached.
 */
import { registerSW } from 'virtual:pwa-register';
import { tr } from './i18n/i18n.ts';

const DISMISSED_KEY = 'worksemble-install-dismissed';
const UPDATE_CHECK_MS = 60 * 60 * 1000;

let installEvent = null; // Chrome, Edge and Android hand us this when the app can be installed
const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
const isAppleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function isDismissed() {
  try { return localStorage.getItem(DISMISSED_KEY) === '1'; } catch { return false; }
}

/* ------------------------------ install ------------------------------ */

const icon = name => window.Worksemble.UI.icon(name, 18);
const installButton = `<button type="button" class="btn sm" data-pwa="install">${tr('Install app')}</button>`;
const appleSteps = tr('Tap the Share button in Safari, then "Add to Home Screen".');

const SLOTS = {
  banner() {
    if (isInstalled() || isDismissed() || !(installEvent || isAppleMobile)) return '';
    return `
      <section class="verify-banner" aria-label="${tr('Install Worksemble')}">
        <span class="verify-icon">${icon('home')}</span>
        <div class="grow">
          <strong>${tr('Install Worksemble on this device')}</strong>
          <span>${installEvent ? tr('Open it from your home screen or desktop, in its own window.') : appleSteps}</span>
        </div>
        <div class="row wrap">
          ${installEvent ? installButton : ''}
          <button type="button" class="btn sm ghost" data-pwa="dismiss">${tr('Dismiss')}</button>
        </div>
      </section>
    `;
  },
  settings() {
    if (isInstalled()) return `<p class="form-hint">${tr('You are using the installed app.')}</p>`;
    if (installEvent) return installButton;
    return `<p class="form-hint">${isAppleMobile ? appleSteps : tr('Use "Install" in your browser\'s menu or address bar. Chrome and Edge support this; if it is missing, the app may already be installed.')}</p>`;
  }
};

/** Pages place slots; they are refilled when the browser reports a change after rendering. */
function slot(name) {
  return `<div data-pwa-slot="${name}">${SLOTS[name]()}</div>`;
}
function refreshSlots() {
  document.querySelectorAll('[data-pwa-slot]').forEach(el => { el.innerHTML = SLOTS[el.dataset.pwaSlot](); });
}

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installEvent = event;
  refreshSlots();
});
window.addEventListener('appinstalled', () => {
  installEvent = null;
  refreshSlots();
});

/* ------------------------------ updates ------------------------------ */

// Never reload on our own: that would discard a half-finished form.
function showUpdateNotice() {
  if (document.querySelector('.update-notice')) return;
  const notice = document.createElement('div');
  notice.className = 'update-notice';
  notice.setAttribute('role', 'status');
  notice.innerHTML = `
    <span>${tr('A new version of Worksemble is ready. Save your work first.')}</span>
    <button type="button" class="btn sm" data-pwa="update">${tr('Update now')}</button>
    <button type="button" class="btn sm ghost" data-pwa="later">${tr('Later')}</button>
  `;
  document.body.append(notice);
}

const applyUpdate = registerSW({
  onNeedRefresh: showUpdateNotice,
  onRegisteredSW(_url, registration) {
    if (!registration) return;
    const check = () => { if (navigator.onLine) registration.update().catch(() => {}); };
    setInterval(check, UPDATE_CHECK_MS);
  },
  onRegisterError: err => console.warn('[Worksemble] Service worker was not registered:', err)
});

document.addEventListener('click', async event => {
  const action = event.target.closest?.('[data-pwa]')?.dataset.pwa;
  if (action === 'install' && installEvent) {
    const prompt = installEvent;
    installEvent = null; // each prompt can be used once
    await prompt.prompt();
    refreshSlots();
  } else if (action === 'dismiss') {
    try { localStorage.setItem(DISMISSED_KEY, '1'); } catch { /* ignore */ }
    refreshSlots();
  } else if (action === 'update') {
    applyUpdate(true);
  } else if (action === 'later') {
    document.querySelector('.update-notice')?.remove();
  }
});

window.Worksemble = window.Worksemble || {};
window.Worksemble.PWA = { slot };
