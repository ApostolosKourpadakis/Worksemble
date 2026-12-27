/* Worksemble Authentication & Onboarding Screens.
 *
 * Self-contained views rendered into #app while no workspace session is active:
 *   sign in, password reset, 3-step sign-up wizard (Account → Account type → Profile),
 *   a "finish setup" form for Auth accounts whose profile or workspace is missing,
 *   and a setup notice when the Firebase environment variables are missing.
 *
 * Real Firebase Auth + Firestore writes happen here (via ./auth.js and ./workspace.js);
 * app.js owns session loading and switches to the application shell once a workspace exists.
 */
import {
  signInWithEmail,
  createAuthAccount,
  resendPasswordReset,
  sendAccountVerification,
  signOutAccount,
  friendlyAuthError
} from './auth.js';
import {
  createWorkspaceForUser,
  FIELD_OPTIONS,
  TEAM_SIZE_OPTIONS
} from './workspace.js';

import { isUsernameAvailable, usernameTakenError } from './usernames.js';
import {
  ACCOUNT_TYPES,
  USERNAME_HINT,
  isValidEmail,
  validateIdentity,
  validateRegistration,
  validateWorkspaceChoice
} from './profile-model.ts';

function esc(value) {
  return window.Worksemble.UI.esc(value);
}
function icon(name, size = 17) {
  return window.Worksemble.UI.icon(name, size);
}

const DEFAULT_VALUES = {
  firstName: '',
  lastName: '',
  birthDate: '',
  username: '',
  email: '',
  password: '',
  confirm: '',
  organizationName: '',
  field: '',
  teamSize: '',
  roleTitle: ''
};

function fullNameOf(values) {
  return [values.firstName, values.lastName]
    .map(v => String(v || '').trim())
    .filter(Boolean)
    .join(' ');
}

function todayISO() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function freshSignup() {
  return {
    step: 1,
    accountType: '',
    values: { ...DEFAULT_VALUES },
    errors: {},
    error: '',
    createdUser: null,
    busy: false
  };
}

let root = null;
let callbacks = {};
let mounted = false;
let view = 'signin';
let loadingMessage = 'Checking your workspace...';
let notice = '';
let activeUser = null;

let signin = { email: '', password: '', error: '', busy: false };
let resetState = { email: '', error: '', sent: false, busy: false };
let signup = freshSignup();
let onboarding = { values: { ...DEFAULT_VALUES, accountType: '' }, errors: {}, error: '', busy: false, profileOnly: false, lockType: false };
let screen = { title: '', message: '' };

/* ------------------------------------------------------------------ */
/* Small markup helpers                                                */
/* ------------------------------------------------------------------ */

function spinner(size = '') {
  return `<span class="auth-spinner ${size}" aria-hidden="true"></span>`;
}

function alertBox(tone, message) {
  return `
    <div class="auth-alert ${tone}" role="alert">
      ${icon(tone === 'red' ? 'shield' : 'checkCircle', 16)}
      <span>${esc(message)}</span>
    </div>
  `;
}

function fieldError(errors, key) {
  return errors && errors[key]
    ? `<div class="auth-field-error" role="alert">${esc(errors[key])}</div>`
    : '';
}

function textField({ id, name, label, type = 'text', value = '', error = '', autocomplete = '', placeholder = '', hint = '', required = true, extra = '' }) {
  return `
    <div class="auth-field">
      <label class="field-label" for="${id}">${esc(label)}</label>
      <input class="field ${error ? 'invalid' : ''}" id="${id}" name="${name}" type="${type}"
        value="${esc(value)}"
        ${autocomplete ? `autocomplete="${autocomplete}"` : ''}
        ${placeholder ? `placeholder="${esc(placeholder)}"` : ''}
        ${required ? 'required' : ''}
        ${error ? 'aria-invalid="true"' : ''}
        ${extra}>
      ${hint ? `<div class="auth-hint">${esc(hint)}</div>` : ''}
      ${error ? `<div class="auth-field-error" role="alert">${esc(error)}</div>` : ''}
    </div>
  `;
}

function passwordField({ id, name, label, value = '', error = '', autocomplete = 'new-password', hint = '' }) {
  return `
    <div class="auth-field">
      <label class="field-label" for="${id}">${esc(label)}</label>
      <div class="auth-pass">
        <input class="field ${error ? 'invalid' : ''}" id="${id}" name="${name}" type="password"
          value="${esc(value)}" autocomplete="${autocomplete}" required
          ${error ? 'aria-invalid="true"' : ''}>
        <button type="button" class="auth-eye" data-action="auth-toggle-password" data-target="${id}" aria-label="Show password" title="Show or hide password">
          ${icon('eye', 16)}
        </button>
      </div>
      ${hint ? `<div class="auth-hint">${esc(hint)}</div>` : ''}
      ${error ? `<div class="auth-field-error" role="alert">${esc(error)}</div>` : ''}
    </div>
  `;
}

function selectField({ id, name, label, value = '', options, placeholder = '' }) {
  return `
    <div class="auth-field">
      <label class="field-label" for="${id}">${esc(label)}</label>
      <select class="field" id="${id}" name="${name}">
        <option value="">${esc(placeholder)}</option>
        ${options.map(opt => `<option value="${esc(opt)}" ${value === opt ? 'selected' : ''}>${esc(opt)}</option>`).join('')}
      </select>
    </div>
  `;
}

function identityFields(prefix, v, e) {
  return `
    <div class="auth-grid-2">
      ${textField({ id: `${prefix}-first-name`, name: 'firstName', label: 'First name', value: v.firstName, error: e.firstName, autocomplete: 'given-name', placeholder: 'e.g. Alex', extra: 'maxlength="60"' })}
      ${textField({ id: `${prefix}-last-name`, name: 'lastName', label: 'Last name', value: v.lastName, error: e.lastName, autocomplete: 'family-name', placeholder: 'e.g. Morgan', extra: 'maxlength="60"' })}
    </div>
    ${textField({ id: `${prefix}-birthdate`, name: 'birthDate', label: 'Date of birth', type: 'date', value: v.birthDate, error: e.birthDate, autocomplete: 'bday', hint: 'Private. Only you can see it.', extra: `max="${todayISO()}"` })}
  `;
}

function usernameField(prefix, v, e) {
  return textField({ id: `${prefix}-username`, name: 'username', label: 'Username', value: v.username, error: e.username, autocomplete: 'username', placeholder: 'e.g. alex.morgan', hint: USERNAME_HINT, extra: 'maxlength="40" autocapitalize="none" spellcheck="false"' });
}

function typeCards(selected, errors) {
  const card = (type, iconName, tone, title, desc, bullets) => `
    <button type="button" class="auth-type-card ${selected === type ? 'selected' : ''}"
      data-action="auth-pick-type" data-type="${type}" aria-pressed="${selected === type}">
      <span class="auth-type-icon ${tone}">${icon(iconName, 20)}</span>
      <strong>${title}</strong>
      <span class="auth-type-desc">${desc}</span>
      <span class="auth-type-list">${bullets.map(b => `<span>${b}</span>`).join('')}</span>
      <span class="auth-type-check">${selected === type ? icon('checkCircle', 18) : ''}</span>
    </button>
  `;
  return `
    <div class="auth-type-grid" role="group" aria-label="Account type">
      ${card('individual', 'profile', 'blue', 'Individual',
        'For solo professionals, freelancers and independent specialists.',
        ['Personal workspace', 'Profile &amp; field details'])}
      ${card('organization', 'building', 'yellow', 'Organization',
        'For companies and teams that onboard, train and coordinate staff.',
        ['Organization workspace', 'Owner / Admin account'])}
    </div>
    ${fieldError(errors, 'accountType')}
  `;
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

function readForm(form) {
  const out = {};
  const fd = new FormData(form);
  for (const [key, value] of fd.entries()) {
    if (typeof value === 'string') out[key] = value;
  }
  return out;
}

const FIRST_INVALID = '.field.invalid';

/* ------------------------------------------------------------------ */
/* Shared brand panel + shell                                          */
/* ------------------------------------------------------------------ */

function brandPanel() {
  return `
    <aside class="auth-brand" aria-label="About Worksemble">
      <div class="auth-brand-top">
        <div class="brand-logo" aria-hidden="true">
          <div class="brand-triad"><span class="t-blue"></span><span class="t-yellow"></span><span class="t-red"></span></div>
        </div>
        <div class="brand-text">
          <strong>Worksemble</strong>
          <small>Workforce Platform</small>
        </div>
      </div>

      <div class="auth-brand-copy">
        <span class="auth-kicker">One workspace for your team</span>
        <h1>Onboard, train and organize your team in one place.</h1>
        <p>Development, team organization, scheduling and monitoring — connected from day one.</p>
        <ul class="auth-points">
          <li>
            <span class="auth-point-icon">${icon('training', 17)}</span>
            <span><strong>Training that sticks</strong><small>Modular playbooks with checklists, quizzes and sign-offs.</small></span>
          </li>
          <li>
            <span class="auth-point-icon">${icon('personnel', 17)}</span>
            <span><strong>One organized team</strong><small>People, spaces, shifts and workloads in a shared structure.</small></span>
          </li>
          <li>
            <span class="auth-point-icon">${icon('metrics', 17)}</span>
            <span><strong>Clarity for admins</strong><small>Live dashboards for training completion, tasks and schedules.</small></span>
          </li>
        </ul>
      </div>

      <div class="auth-brand-foot">
        ${icon('shield', 15)}
        <span>Secured by Firebase Authentication · Workspace data stored in Cloud Firestore</span>
      </div>
    </aside>
  `;
}

function authShell(content) {
  return `
    <div class="auth-shell">
      ${brandPanel()}
      <main class="auth-main">
        <div class="auth-card">${content}</div>
        <div class="auth-foot">© ${new Date().getFullYear()} Worksemble · <span>Admin &amp; team workspace platform</span></div>
      </main>
    </div>
  `;
}

/* ------------------------------------------------------------------ */
/* Views                                                               */
/* ------------------------------------------------------------------ */

function renderLoading() {
  return `
    <div class="auth-loading">
      ${spinner('lg')}
      <h2>${esc(loadingMessage)}</h2>
      <p>Connecting securely to Firebase...</p>
    </div>
  `;
}

function renderSignin() {
  return `
    <div class="auth-head">
      <span class="auth-eyebrow">Welcome back</span>
      <h2>Sign in to Worksemble</h2>
      <p>Use the email and password for your workspace account.</p>
    </div>
    ${notice ? alertBox('blue', notice) : ''}
    ${signin.error ? alertBox('red', signin.error) : ''}
    <form id="auth-signin-form" class="auth-form" novalidate>
      <div class="auth-field">
        <label class="field-label" for="signin-email">Work email</label>
        <input class="field" id="signin-email" name="email" type="email" autocomplete="email"
          value="${esc(signin.email)}" placeholder="you@company.com" required>
      </div>
      <div class="auth-field">
        <div class="auth-label-row">
          <label class="field-label" for="signin-password">Password</label>
          <button type="button" class="auth-link" data-action="auth-forgot">Forgot password?</button>
        </div>
        <div class="auth-pass">
          <input class="field" id="signin-password" name="password" type="password" autocomplete="current-password"
            value="${esc(signin.password)}" placeholder="Your password" required>
          <button type="button" class="auth-eye" data-action="auth-toggle-password" data-target="signin-password" aria-label="Show password" title="Show or hide password">
            ${icon('eye', 16)}
          </button>
        </div>
      </div>
      <button type="submit" class="btn full auth-submit" ${signin.busy ? 'disabled' : ''}>
        ${signin.busy ? `${spinner()} Signing in...` : `Sign in ${icon('arrowRight', 15)}`}
      </button>
    </form>
    <div class="auth-switch">
      New to Worksemble? <button type="button" class="auth-link strong" data-action="auth-goto-signup">Create an account</button>
    </div>
  `;
}

function renderReset() {
  if (resetState.sent) {
    return `
      <div class="auth-head">
        <span class="auth-eyebrow">Password reset</span>
        <h2>Check your inbox</h2>
        <p>If an account exists for <strong>${esc(resetState.email)}</strong>, a password reset link is on its way.</p>
      </div>
      ${alertBox('blue', 'Follow the link in the email to choose a new password, then come back and sign in.')}
      <button type="button" class="btn full auth-submit" data-action="auth-goto-signin">${icon('chevronLeft', 15)} Back to sign in</button>
    `;
  }
  return `
    <div class="auth-head">
      <span class="auth-eyebrow">Password reset</span>
      <h2>Forgot your password?</h2>
      <p>Enter the email you signed up with and we'll send you a secure reset link.</p>
    </div>
    ${resetState.error ? alertBox('red', resetState.error) : ''}
    <form id="auth-reset-form" class="auth-form" novalidate>
      <div class="auth-field">
        <label class="field-label" for="reset-email">Work email</label>
        <input class="field" id="reset-email" name="email" type="email" autocomplete="email"
          value="${esc(resetState.email)}" placeholder="you@company.com" required>
      </div>
      <button type="submit" class="btn full auth-submit" ${resetState.busy ? 'disabled' : ''}>
        ${resetState.busy ? `${spinner()} Sending link...` : `${icon('send', 15)} Send reset link`}
      </button>
    </form>
    <div class="auth-switch">
      Remembered it? <button type="button" class="auth-link strong" data-action="auth-goto-signin">Back to sign in</button>
    </div>
  `;
}

function renderStepper() {
  const steps = ['Account', 'Account type', 'Profile'];
  return `
    <div class="auth-steps" aria-label="Sign-up progress">
      ${steps.map((label, i) => {
        const n = i + 1;
        const cls = signup.step === n ? 'active' : (signup.step > n ? 'done' : '');
        return `<div class="auth-step ${cls}"><span class="auth-step-num">${signup.step > n ? icon('check', 12) : n}</span><span class="auth-step-label">${label}</span></div>`;
      }).join('<span class="auth-step-line" aria-hidden="true"></span>')}
    </div>
  `;
}

function renderSignupStep1() {
  const v = signup.values;
  const e = signup.errors;
  return `
    <div class="auth-head compact">
      <span class="auth-eyebrow">Step 1 of 3</span>
      <h2>Create your account</h2>
      <p>Start with your sign-in details. Your workspace profile comes next.</p>
    </div>
    ${signup.error ? alertBox('red', signup.error) : ''}
    <form id="auth-signup-form" class="auth-form" novalidate>
      ${identityFields('signup', v, e)}
      <div class="auth-grid-2">
        ${usernameField('signup', v, e)}
        ${textField({ id: 'signup-email', name: 'email', label: 'Work email', type: 'email', value: v.email, error: e.email, autocomplete: 'email', placeholder: 'you@company.com' })}
      </div>
      <div class="auth-grid-2">
        ${passwordField({ id: 'signup-password', name: 'password', label: 'Password', value: v.password, error: e.password, autocomplete: 'new-password', hint: 'At least 8 characters with a letter and a number.' })}
        ${passwordField({ id: 'signup-confirm', name: 'confirm', label: 'Confirm password', value: v.confirm, error: e.confirm, autocomplete: 'new-password' })}
      </div>
      <button type="submit" class="btn full auth-submit" ${signup.busy ? 'disabled' : ''}>
        ${signup.busy ? `${spinner()} Checking username...` : `Continue ${icon('arrowRight', 15)}`}
      </button>
    </form>
    <div class="auth-switch">
      Already have an account? <button type="button" class="auth-link strong" data-action="auth-goto-signin">Sign in</button>
    </div>
  `;
}

function renderSignupStep2() {
  return `
    <div class="auth-head compact">
      <span class="auth-eyebrow">Step 2 of 3</span>
      <h2>How will you use Worksemble?</h2>
      <p>Choose the account type that fits how you work. This shapes your workspace profile.</p>
    </div>
    <form id="auth-signup-form" class="auth-form" novalidate>
      <span class="field-label required">Account type</span>
      ${typeCards(signup.accountType, signup.errors)}
      <div class="auth-actions">
        <button type="button" class="btn secondary" data-action="auth-back">${icon('chevronLeft', 15)} Back</button>
        <button type="submit" class="btn grow auth-submit">Continue ${icon('arrowRight', 15)}</button>
      </div>
    </form>
  `;
}

function renderSignupStep3() {
  const v = signup.values;
  const e = signup.errors;
  const isOrg = signup.accountType === 'organization';
  const workspacePreview = isOrg
    ? (v.organizationName.trim() || 'Your organization')
    : (fullNameOf(v) || 'Personal workspace');

  const profileFields = isOrg
    ? textField({ id: 'signup-org', name: 'organizationName', label: 'Organization name', value: v.organizationName, error: e.organizationName, autocomplete: 'organization', placeholder: 'e.g. Northline Group' })
    : '';

  return `
    <div class="auth-head compact">
      <span class="auth-eyebrow">Step 3 of 3</span>
      <h2>${isOrg ? 'Name your organization' : 'Ready to create your workspace'}</h2>
      <p>${isOrg
        ? 'This creates your organization workspace. Your professional details can be completed from your profile afterwards.'
        : 'This creates your personal workspace. You can add your professional details from your profile afterwards.'}</p>
    </div>
    ${signup.error ? alertBox('red', signup.error) : ''}
    <div class="auth-summary">
      <div>
        <span class="auth-summary-label">Creating</span>
        <strong>${esc(workspacePreview)}</strong>
      </div>
      <span class="badge ${isOrg ? 'blue' : 'yellow'}">${isOrg ? 'Organization' : 'Individual'}</span>
    </div>
    <form id="auth-signup-form" class="auth-form" novalidate>
      ${profileFields}
      <div class="auth-actions">
        <button type="button" class="btn secondary" data-action="auth-back" ${signup.busy || signup.createdUser ? 'disabled' : ''}>${icon('chevronLeft', 15)} Back</button>
        <button type="submit" class="btn grow auth-submit" ${signup.busy ? 'disabled' : ''}>
          ${signup.busy
            ? `${spinner()} Creating your workspace...`
            : signup.createdUser
              ? `Retry saving workspace ${icon('rotate', 15)}`
              : `Create workspace ${icon('check', 15)}`}
        </button>
      </div>
      <div class="auth-fineprint">Your account, profile and workspace are saved to Firebase. You can sign in immediately after creation.</div>
    </form>
  `;
}

function renderSignup() {
  return `
    ${renderStepper()}
    ${signup.step === 1 ? renderSignupStep1() : ''}
    ${signup.step === 2 ? renderSignupStep2() : ''}
    ${signup.step === 3 ? renderSignupStep3() : ''}
  `;
}

function renderOnboarding() {
  const v = onboarding.values;
  const e = onboarding.errors;
  const { profileOnly, lockType } = onboarding;
  const isOrg = v.accountType === 'organization';
  const email = activeUser && activeUser.email ? activeUser.email : v.email;
  const action = profileOnly ? 'Save profile' : 'Create workspace';
  return `
    <div class="auth-head compact">
      <span class="auth-eyebrow">One last step</span>
      <h2>${profileOnly ? 'Finish your profile' : 'Finish setting up your account'}</h2>
      <p>Signed in as <strong>${esc(email)}</strong>. ${profileOnly
        ? 'Your workspace is ready, but your profile is missing. Add the details below to continue.'
        : "Your account doesn't have a workspace yet. Add the details below to create one."}</p>
    </div>
    ${onboarding.error ? alertBox('red', onboarding.error) : ''}
    <form id="auth-onboarding-form" class="auth-form" novalidate>
      ${lockType ? '' : `
        <div class="auth-field">
          <span class="field-label required">Account type</span>
          ${typeCards(v.accountType, e)}
        </div>
      `}
      ${identityFields('onboard', v, e)}
      ${usernameField('onboard', v, e)}
      ${isOrg && !profileOnly ? `
        ${textField({ id: 'onboard-org', name: 'organizationName', label: 'Organization name', value: v.organizationName, error: e.organizationName, autocomplete: 'organization', placeholder: 'e.g. Northline Group' })}
        <div class="auth-grid-2">
          ${selectField({ id: 'onboard-field', name: 'field', label: 'Industry (optional)', value: v.field, options: FIELD_OPTIONS, placeholder: 'Select an industry' })}
          ${selectField({ id: 'onboard-teamsize', name: 'teamSize', label: 'Team size (optional)', value: v.teamSize, options: TEAM_SIZE_OPTIONS, placeholder: 'Select a team size' })}
        </div>
      ` : ''}
      <button type="submit" class="btn full auth-submit" ${onboarding.busy ? 'disabled' : ''}>
        ${onboarding.busy ? `${spinner()} Saving...` : `${action} ${icon('check', 15)}`}
      </button>
      <button type="button" class="btn ghost full" data-action="auth-signout">Use a different account</button>
    </form>
  `;
}

function renderUnconfigured() {
  return `
    <div class="auth-state">
      <span class="auth-state-icon yellow">${icon('settings', 26)}</span>
      <div class="auth-head compact">
        <span class="auth-eyebrow">Setup needed</span>
        <h2>Firebase is not connected</h2>
        <p>Sign-up and sign-in are unavailable because this copy of Worksemble has no Firebase settings.</p>
      </div>
      <div class="auth-state-note">
        Copy <code>.env.example</code> to <code>.env.local</code> in the folder you start the app from, fill in the
        <code>VITE_FIREBASE_*</code> values, then restart the dev server. Git never copies <code>.env.local</code>, so every new clone needs its own.
      </div>
      <div class="auth-actions">
        <button type="button" class="btn secondary grow" data-action="auth-open-demo">Explore the demo with sample data</button>
      </div>
    </div>
  `;
}

function renderDisabled() {
  return `
    <div class="auth-state">
      <span class="auth-state-icon red">${icon('lock', 26)}</span>
      <div class="auth-head compact">
        <span class="auth-eyebrow">Access paused</span>
        <h2>No active workspace access</h2>
        <p>You're signed in as <strong>${esc(activeUser && activeUser.email ? activeUser.email : 'your account')}</strong>, but this account doesn't have an active workspace membership.</p>
      </div>
      <div class="auth-state-note">
        If you believe this is a mistake, ask your workspace Owner or Admin to reactivate your membership, or sign in with another account.
      </div>
      <div class="auth-actions">
        <button type="button" class="btn secondary" data-action="auth-retry-session">${icon('rotate', 15)} Retry</button>
        <button type="button" class="btn grow" data-action="auth-signout">${icon('logout', 15)} Sign out</button>
      </div>
    </div>
  `;
}

function renderError() {
  return `
    <div class="auth-state">
      <span class="auth-state-icon yellow">${icon('shield', 26)}</span>
      <div class="auth-head compact">
        <span class="auth-eyebrow">Something went wrong</span>
        <h2>${esc(screen.title)}</h2>
        <p>${esc(screen.message)}</p>
      </div>
      <div class="auth-actions">
        <button type="button" class="btn secondary" data-action="auth-signout">${icon('logout', 15)} Sign out</button>
        <button type="button" class="btn grow" data-action="auth-retry-session">${icon('rotate', 15)} Try again</button>
      </div>
    </div>
  `;
}

function renderView() {
  switch (view) {
    case 'loading': return renderLoading();
    case 'reset': return renderReset();
    case 'signup': return renderSignup();
    case 'onboarding': return renderOnboarding();
    case 'disabled': return renderDisabled();
    case 'error': return renderError();
    case 'unconfigured': return renderUnconfigured();
    case 'signin':
    default: return renderSignin();
  }
}

function render(opts = {}) {
  if (!root) return;
  if (view !== 'loading') document.body.classList.remove('dark');
  root.innerHTML = authShell(renderView());
  if (window.Worksemble.UI && window.Worksemble.UI.markRequired) window.Worksemble.UI.markRequired(root);
  if (window.Worksemble.Widgets && window.Worksemble.Widgets.enhance) window.Worksemble.Widgets.enhance(root);
  if (opts.scroll !== false) {
    try { window.scrollTo(0, 0); } catch (e) { /* ignore */ }
  }
  if (opts.focusSelector) {
    const el = root.querySelector(opts.focusSelector);
    if (el && typeof el.focus === 'function') el.focus();
  }
}

/* ------------------------------------------------------------------ */
/* Form submissions                                                    */
/* ------------------------------------------------------------------ */

async function submitSignin(form) {
  if (signin.busy) return;
  const data = readForm(form);
  signin.email = String(data.email || '').trim();
  signin.password = String(data.password || '');
  signin.error = '';
  notice = '';
  if (!isValidEmail(signin.email)) {
    signin.error = 'Enter a valid email address.';
    render({ focusSelector: '#signin-email' });
    return;
  }
  if (!signin.password) {
    signin.error = 'Enter your password.';
    render({ focusSelector: '#signin-password' });
    return;
  }
  signin.busy = true;
  render();
  try {
    await signInWithEmail(signin.email, signin.password);
    signin.password = '';
    // app.js onAuthChange listener loads the workspace and switches the screen.
  } catch (err) {
    signin.busy = false;
    signin.password = '';
    signin.error = friendlyAuthError(err);
    render({ focusSelector: '#signin-password' });
  }
}

async function submitReset(form) {
  if (resetState.busy) return;
  const data = readForm(form);
  resetState.email = String(data.email || '').trim();
  resetState.error = '';
  if (!isValidEmail(resetState.email)) {
    resetState.error = 'Enter a valid email address.';
    render({ focusSelector: '#reset-email' });
    return;
  }
  resetState.busy = true;
  render();
  try {
    await resendPasswordReset(resetState.email);
    resetState.busy = false;
    resetState.sent = true;
    render();
  } catch (err) {
    const code = String(err && err.code ? err.code : '');
    resetState.busy = false;
    if (code === 'auth/user-not-found') {
      // Do not reveal whether an email is registered.
      resetState.sent = true;
      render();
      return;
    }
    resetState.error = friendlyAuthError(err);
    render();
  }
}

async function submitSignup(form) {
  if (signup.busy) return;
  const data = readForm(form);

  if (signup.step === 1) {
    signup.values = { ...signup.values, ...data };
    signup.errors = validateRegistration(signup.values);
    signup.error = '';
    if (Object.keys(signup.errors).length) {
      render({ focusSelector: FIRST_INVALID });
      return;
    }
    // Check the username before Firebase Auth creates anything. The rules still have the final say.
    const attempt = signup;
    attempt.busy = true;
    render();
    try {
      if (await isUsernameAvailable(attempt.values.username)) attempt.step = 2;
      else attempt.errors.username = usernameTakenError().message;
    } catch (err) {
      console.error('[Worksemble] Username check failed:', err);
      attempt.error = `We couldn't check that username. ${friendlyAuthError(err)}`;
    }
    attempt.busy = false;
    if (view === 'signup' && signup === attempt) render({ focusSelector: attempt.errors.username ? FIRST_INVALID : '' });
    return;
  }

  if (signup.step === 2) {
    const errors = {};
    if (!ACCOUNT_TYPES.includes(signup.accountType)) {
      errors.accountType = 'Choose Individual or Organization to continue.';
    }
    signup.errors = errors;
    signup.error = '';
    if (Object.keys(errors).length) {
      render();
      return;
    }
    signup.step = 3;
    render();
    return;
  }

  // Step 3: confirm (and name the organization)
  signup.values = { ...signup.values, ...data };
  signup.errors = validateWorkspaceChoice({ accountType: signup.accountType, organizationName: signup.values.organizationName });
  signup.error = '';
  if (Object.keys(signup.errors).length) {
    render({ focusSelector: FIRST_INVALID });
    return;
  }
  runSignup();
}

async function runSignup() {
  if (signup.busy) return;
  const { password, confirm: _confirm, ...details } = signup.values;
  const payload = {
    ...details,
    email: String(details.email || '').trim().toLowerCase(),
    accountType: signup.accountType
  };

  signup.busy = true;
  signup.error = '';
  render();
  if (callbacks.setAuthBusy) callbacks.setAuthBusy(true);

  try {
    let user = signup.createdUser;
    if (!user) {
      user = await createAuthAccount(payload.email, password, fullNameOf(payload));
      signup.createdUser = user;
    }
    await createWorkspaceForUser(user, payload);
    // Best effort: the banner in the app offers to resend it.
    sendAccountVerification(user).catch(err => console.warn('[Worksemble] Verification email was not sent:', err));
    if (callbacks.setAuthBusy) callbacks.setAuthBusy(false);
    signup = freshSignup(); // do not keep the password in memory
    mounted = false;
    if (callbacks.onAuthenticated) callbacks.onAuthenticated(user, { source: 'signup' });
  } catch (err) {
    if (callbacks.setAuthBusy) callbacks.setAuthBusy(false);
    signup.busy = false;
    console.error('[Worksemble] Sign-up failed:', err);
    const user = signup.createdUser;
    if (user && err.code === 'username-taken') {
      // Someone claimed the name in the last few seconds: let the person pick another one.
      signup = freshSignup();
      AuthUI.showOnboarding(user, payload, { errors: { username: err.message } });
      return;
    }
    signup.error = user
      ? `Your sign-in was created, but saving your profile failed: ${friendlyAuthError(err)} Use "Retry saving workspace" to finish without creating a new account.`
      : friendlyAuthError(err);
    render();
  }
}

async function submitOnboarding(form) {
  if (onboarding.busy || !activeUser) return;
  const data = readForm(form);
  const values = { ...onboarding.values, ...data };
  onboarding.values = values;
  onboarding.errors = {
    ...validateIdentity(values),
    ...(onboarding.profileOnly ? {} : validateWorkspaceChoice(values))
  };
  onboarding.error = '';
  if (Object.keys(onboarding.errors).length) {
    render({ focusSelector: FIRST_INVALID });
    return;
  }

  onboarding.busy = true;
  render();
  if (callbacks.setAuthBusy) callbacks.setAuthBusy(true);
  try {
    await createWorkspaceForUser(activeUser, values);
    if (!activeUser.emailVerified) sendAccountVerification(activeUser).catch(() => {});
    if (callbacks.setAuthBusy) callbacks.setAuthBusy(false);
    onboarding.busy = false;
    mounted = false;
    if (callbacks.onAuthenticated) callbacks.onAuthenticated(activeUser, { source: 'onboarding' });
  } catch (err) {
    if (callbacks.setAuthBusy) callbacks.setAuthBusy(false);
    onboarding.busy = false;
    console.error('[Worksemble] Onboarding failed:', err);
    if (err.code === 'username-taken') onboarding.errors = { username: err.message };
    else onboarding.error = friendlyAuthError(err);
    render({ focusSelector: onboarding.errors.username ? FIRST_INVALID : '' });
  }
}

/* ------------------------------------------------------------------ */
/* Event handling                                                      */
/* ------------------------------------------------------------------ */

function pickType(type) {
  if (!ACCOUNT_TYPES.includes(type)) return;
  if (view === 'signup') {
    signup.accountType = type;
    delete signup.errors.accountType;
    signup.error = '';
    render();
  } else if (view === 'onboarding') {
    onboarding.values.accountType = type;
    delete onboarding.errors.accountType;
    onboarding.error = '';
    render();
  }
}

function signupBack() {
  if (signup.busy || signup.createdUser) return;
  if (signup.step > 1) {
    signup.step -= 1;
    signup.errors = {};
    signup.error = '';
    render();
  }
}

async function authSignOut() {
  mounted = true;
  view = 'loading';
  loadingMessage = 'Signing out...';
  render();
  try {
    await signOutAccount();
    // app.js onAuthChange(null) shows the sign-in screen.
  } catch (err) {
    console.error('[Worksemble] Sign-out failed:', err);
    AuthUI.showError('We couldn\'t sign you out', friendlyAuthError(err));
  }
}

function onClick(e) {
  if (!mounted) return;
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  if (!action || !action.startsWith('auth-')) return;
  e.preventDefault();
  switch (action) {
    case 'auth-goto-signup':
      signup = freshSignup();
      signin.error = '';
      notice = '';
      view = 'signup';
      mounted = true;
      render();
      break;
    case 'auth-goto-signin':
      signin.busy = false;
      signin.error = '';
      signin.password = '';
      resetState = { email: '', error: '', sent: false, busy: false };
      signup = freshSignup();
      notice = '';
      view = 'signin';
      mounted = true;
      render();
      break;
    case 'auth-forgot':
      resetState = { email: signin.email || '', error: '', sent: false, busy: false };
      view = 'reset';
      mounted = true;
      render({ focusSelector: '#reset-email' });
      break;
    case 'auth-toggle-password': {
      const input = root.querySelector(`#${el.dataset.target}`);
      if (input) {
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        el.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      }
      break;
    }
    case 'auth-pick-type':
      pickType(el.dataset.type);
      break;
    case 'auth-back':
      signupBack();
      break;
    case 'auth-signout':
      authSignOut();
      break;
    case 'auth-open-demo':
      if (callbacks.onOpenDemo) callbacks.onOpenDemo();
      break;
    case 'auth-retry-session':
      if (callbacks.onRetry) callbacks.onRetry();
      break;
    default:
      break;
  }
}

function onInput(e) {
  if (!mounted) return;
  const el = e.target;
  if (!el || !el.name) return;
  const key = el.name;
  if (view === 'signup') {
    signup.values[key] = el.value;
    delete signup.errors[key];
    signup.error = '';
  } else if (view === 'onboarding') {
    onboarding.values[key] = el.value;
    delete onboarding.errors[key];
    onboarding.error = '';
  } else if (view === 'signin') {
    signin[key] = el.value;
    signin.error = '';
  } else if (view === 'reset') {
    resetState.email = el.value;
    resetState.error = '';
  }
  // Clear the visible error without re-rendering so focus and cursor position stay intact.
  if (el.classList.contains('invalid')) el.classList.remove('invalid');
  const box = el.closest('.auth-field');
  const err = box ? box.querySelector('.auth-field-error') : null;
  if (err) err.remove();
}

function onSubmit(e) {
  if (!mounted) return;
  const form = e.target;
  const id = form && form.id;
  if (!id || !id.startsWith('auth-')) return;
  e.preventDefault();
  switch (id) {
    case 'auth-signin-form': submitSignin(form); break;
    case 'auth-reset-form': submitReset(form); break;
    case 'auth-signup-form': submitSignup(form); break;
    case 'auth-onboarding-form': submitOnboarding(form); break;
    default: break;
  }
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

export const AuthUI = {
  init(element, handlers = {}) {
    root = element;
    callbacks = handlers || {};
    if (!root || root.dataset.authUiBound === '1') return;
    root.dataset.authUiBound = '1';
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
    root.addEventListener('change', onInput);
    root.addEventListener('submit', onSubmit);
  },

  clear() {
    mounted = false;
  },

  showLoading(message = 'Checking your workspace...') {
    mounted = true;
    view = 'loading';
    loadingMessage = message;
    render();
  },

  showSignin(options = {}) {
    mounted = true;
    view = 'signin';
    notice = options.notice || '';
    signin = { email: options.email || signin.email || '', password: '', error: '', busy: false };
    resetState = { email: '', error: '', sent: false, busy: false };
    render();
  },

  showSignup() {
    mounted = true;
    view = 'signup';
    notice = '';
    signup = freshSignup();
    render();
  },

  /** profileOnly: the workspace exists and only the profile is missing. */
  showOnboarding(user, prefill = null, { profileOnly = false, errors = {} } = {}) {
    activeUser = user;
    mounted = true;
    view = 'onboarding';
    const base = prefill || {};
    const email = (user && user.email) || base.email || '';
    const [authFirst = '', ...authRest] = String((user && user.displayName) || '').trim().split(/\s+/);
    onboarding = {
      values: {
        ...DEFAULT_VALUES,
        firstName: base.firstName || authFirst,
        lastName: base.lastName || authRest.join(' '),
        birthDate: base.birthDate || '',
        username: base.username || '',
        email,
        accountType: ACCOUNT_TYPES.includes(base.accountType) ? base.accountType : '',
        organizationName: base.organizationName || '',
        field: base.field || '',
        teamSize: base.teamSize || '',
        roleTitle: base.roleTitle || ''
      },
      errors,
      error: '',
      busy: false,
      profileOnly,
      // A saved account type is permanent; membership alone never implies it.
      lockType: Boolean(base.createdAt && base.accountType)
    };
    render();
  },

  showUnconfigured() {
    mounted = true;
    view = 'unconfigured';
    render();
  },

  showDisabled(user) {
    activeUser = user;
    mounted = true;
    view = 'disabled';
    render();
  },

  showError(title, message) {
    mounted = true;
    view = 'error';
    screen = { title: title || 'We hit a snag', message: message || 'Please try again.' };
    render();
  }
};
