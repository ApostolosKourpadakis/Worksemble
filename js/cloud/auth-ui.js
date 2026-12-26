/* Worksemble Authentication & Onboarding Screens.
 *
 * Self-contained views rendered into #app while no workspace session is active:
 *   sign in, password reset, 3-step sign-up wizard (Account → Account type → Profile),
 *   and a "finish onboarding" form for Auth accounts that have no tenant membership yet.
 *
 * Real Firebase Auth + Firestore writes happen here (via ./auth.js and ./workspace.js);
 * app.js owns session loading and switches to the application shell once a workspace exists.
 */
import {
  signInWithEmail,
  createAuthAccount,
  resendPasswordReset,
  signOutAccount,
  friendlyAuthError
} from './auth.js';
import {
  createWorkspaceForUser,
  FIELD_OPTIONS,
  TEAM_SIZE_OPTIONS
} from './workspace.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-zA-Z0-9._-]{2,40}$/;
const ACCOUNT_TYPES = ['individual', 'organization'];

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
  fullName: '',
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

function isValidBirthDate(value) {
  const text = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00`);
  if (Number.isNaN(date.getTime())) return false;
  const today = new Date();
  return date <= today && date.getFullYear() >= today.getFullYear() - 120;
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
let onboarding = { values: { ...DEFAULT_VALUES, accountType: '' }, errors: {}, error: '', busy: false };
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

function selectField({ id, name, label, value = '', options, placeholder = '', error = '', hint = '' }) {
  return `
    <div class="auth-field">
      <label class="field-label" for="${id}">${esc(label)}</label>
      <select class="field ${error ? 'invalid' : ''}" id="${id}" name="${name}" required ${error ? 'aria-invalid="true"' : ''}>
        ${placeholder ? `<option value="" disabled ${value ? '' : 'selected'}>${esc(placeholder)}</option>` : ''}
        ${options.map(opt => `<option value="${esc(opt)}" ${value === opt ? 'selected' : ''}>${esc(opt)}</option>`).join('')}
      </select>
      ${hint ? `<div class="auth-hint">${esc(hint)}</div>` : ''}
      ${fieldError({ [name]: error }, name)}
    </div>
  `;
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

function validateAccount(values) {
  const errors = {};
  const firstName = String(values.firstName || '').trim();
  const lastName = String(values.lastName || '').trim();
  const username = String(values.username || '').trim();
  const email = String(values.email || '').trim();
  const password = String(values.password || '');
  const confirm = String(values.confirm || '');

  if (firstName.length < 1) errors.firstName = 'Enter your first name.';
  else if (firstName.length > 60) errors.firstName = 'First name must be 60 characters or fewer.';

  if (lastName.length < 1) errors.lastName = 'Enter your last name.';
  else if (lastName.length > 60) errors.lastName = 'Last name must be 60 characters or fewer.';

  if (!values.birthDate) errors.birthDate = 'Select your date of birth.';
  else if (!isValidBirthDate(values.birthDate)) errors.birthDate = 'Enter a valid past date of birth.';

  if (!USERNAME_RE.test(username)) errors.username = 'Username must be 2–40 characters using letters, numbers, dots, dashes or underscores.';

  if (!EMAIL_RE.test(email)) errors.email = 'Enter a valid email address.';

  if (password.length < 8) errors.password = 'Use at least 8 characters for your password.';
  else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) errors.password = 'Include at least one letter and one number.';

  if (confirm !== password) errors.confirm = 'Passwords do not match.';

  return errors;
}

function validateProfile(values) {
  const errors = {};
  const isOrg = values.accountType === 'organization';
  const fullName = String(values.fullName || '').trim();
  const orgName = String(values.organizationName || '').trim();
  const roleTitle = String(values.roleTitle || '').trim();

  if (!ACCOUNT_TYPES.includes(values.accountType)) errors.accountType = 'Choose Individual or Organization to continue.';

  if (fullName.length < 2) errors.fullName = 'Enter your name (at least 2 characters).';
  else if (fullName.length > 120) errors.fullName = 'Name must be 120 characters or fewer.';

  if (isOrg) {
    if (orgName.length < 2) errors.organizationName = 'Enter your organization name (at least 2 characters).';
    else if (orgName.length > 100) errors.organizationName = 'Organization name must be 100 characters or fewer.';
  }

  if (roleTitle.length > 100) errors.roleTitle = 'Role or title must be 100 characters or fewer.';

  return errors;
}

function validateOnboarding(values) {
  const errors = validateProfile(values);
  if (!USERNAME_RE.test(String(values.username || '').trim())) {
    errors.username = 'Username must be 2–40 characters using letters, numbers, dots, dashes or underscores.';
  }
  return errors;
}

function readForm(form) {
  const out = {};
  const fd = new FormData(form);
  for (const [key, value] of fd.entries()) {
    if (typeof value === 'string') out[key] = value;
  }
  return out;
}

function fieldSelector() {
  // First visibly invalid input or select in DOM order.
  return '.field.invalid';
}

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
      <div class="auth-grid-2">
        ${textField({ id: 'signup-first-name', name: 'firstName', label: 'First name', value: v.firstName, error: e.firstName, autocomplete: 'given-name', placeholder: 'e.g. Alex' })}
        ${textField({ id: 'signup-last-name', name: 'lastName', label: 'Last name', value: v.lastName, error: e.lastName, autocomplete: 'family-name', placeholder: 'e.g. Morgan' })}
      </div>
      ${textField({ id: 'signup-birthdate', name: 'birthDate', label: 'Date of birth', type: 'date', value: v.birthDate, error: e.birthDate, autocomplete: 'bday', extra: `max="${new Date().toISOString().slice(0, 10)}"` })}
      <div class="auth-grid-2">
        ${textField({ id: 'signup-username', name: 'username', label: 'Username', value: v.username, error: e.username, autocomplete: 'username', placeholder: 'e.g. alex.morgan', hint: 'Letters, numbers, dots, dashes or underscores.' })}
        ${textField({ id: 'signup-email', name: 'email', label: 'Work email', type: 'email', value: v.email, error: e.email, autocomplete: 'email', placeholder: 'you@company.com' })}
      </div>
      <div class="auth-grid-2">
        ${passwordField({ id: 'signup-password', name: 'password', label: 'Password', value: v.password, error: e.password, autocomplete: 'new-password', hint: 'At least 8 characters with a letter and a number.' })}
        ${passwordField({ id: 'signup-confirm', name: 'confirm', label: 'Confirm password', value: v.confirm, error: e.confirm, autocomplete: 'new-password' })}
      </div>
      <button type="submit" class="btn full auth-submit">Continue ${icon('arrowRight', 15)}</button>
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
    : (v.fullName.trim() || 'Personal workspace');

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
  const isOrg = v.accountType === 'organization';
  return `
    <div class="auth-head compact">
      <span class="auth-eyebrow">One last step</span>
      <h2>Finish setting up your workspace</h2>
      <p>Signed in as <strong>${esc(activeUser && activeUser.email ? activeUser.email : v.email)}</strong>. Your account doesn't have a workspace yet — complete your profile to create one.</p>
    </div>
    ${onboarding.error ? alertBox('red', onboarding.error) : ''}
    <form id="auth-onboarding-form" class="auth-form" novalidate>
      <div class="auth-field">
        <span class="field-label required">Account type</span>
        ${typeCards(v.accountType, e)}
      </div>
      <div class="auth-grid-2">
        ${textField({ id: 'onboard-name', name: 'fullName', label: 'Full name', value: v.fullName, error: e.fullName, autocomplete: 'name', placeholder: 'e.g. Alex Morgan' })}
        ${textField({ id: 'onboard-username', name: 'username', label: 'Username', value: v.username, error: e.username, autocomplete: 'username', placeholder: 'e.g. alex.morgan' })}
      </div>
      ${isOrg ? textField({ id: 'onboard-org', name: 'organizationName', label: 'Organization name', value: v.organizationName, error: e.organizationName, autocomplete: 'organization', placeholder: 'e.g. Northline Group' }) : ''}
      <div class="auth-grid-2">
        ${selectField({ id: 'onboard-field', name: 'field', label: 'Field / Industry', value: v.field, options: FIELD_OPTIONS, placeholder: 'Select your field...', error: e.field })}
        ${selectField({ id: 'onboard-teamsize', name: 'teamSize', label: 'Team size', value: v.teamSize, options: TEAM_SIZE_OPTIONS, placeholder: 'Select team size...', error: e.teamSize })}
      </div>
      ${textField({ id: 'onboard-role', name: 'roleTitle', label: 'Your role / title', value: v.roleTitle, error: e.roleTitle, autocomplete: 'organization-title', placeholder: 'e.g. Founder, Operations Manager', required: false, hint: 'Optional.' })}
      <button type="submit" class="btn full auth-submit" ${onboarding.busy ? 'disabled' : ''}>
        ${onboarding.busy ? `${spinner()} Creating your workspace...` : `Create workspace ${icon('check', 15)}`}
      </button>
      <button type="button" class="btn ghost full" data-action="auth-signout">Use a different account</button>
    </form>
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
  if (!EMAIL_RE.test(signin.email)) {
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
  if (!EMAIL_RE.test(resetState.email)) {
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

function submitSignup(form) {
  if (signup.busy) return;
  const data = readForm(form);

  if (signup.step === 1) {
    signup.values = { ...signup.values, ...data };
    signup.values.fullName = fullNameOf(signup.values);
    const errors = validateAccount(signup.values);
    signup.errors = errors;
    signup.error = '';
    if (Object.keys(errors).length) {
      render({ focusSelector: fieldSelector(errors, ['fullName', 'username', 'email', 'password', 'confirm']) });
      return;
    }
    signup.step = 2;
    render();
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
    if (signup.accountType === 'individual' && !signup.values.teamSize) {
      signup.values.teamSize = TEAM_SIZE_OPTIONS[0];
    }
    signup.step = 3;
    render();
    return;
  }

  // Step 3 — profile details
  signup.values = { ...signup.values, ...data };
  const errors = validateProfile({ ...signup.values, accountType: signup.accountType });
  signup.errors = errors;
  signup.error = '';
  if (Object.keys(errors).length) {
    render({ focusSelector: fieldSelector(errors, ['organizationName', 'fullName', 'field', 'teamSize', 'roleTitle']) });
    return;
  }
  runSignup();
}

async function runSignup() {
  if (signup.busy) return;
  const v = signup.values;
  const isOrg = signup.accountType === 'organization';
  const fullName = fullNameOf(v);
  const payload = {
    email: String(v.email || '').trim().toLowerCase(),
    username: String(v.username || '').trim(),
    fullName,
    firstName: String(v.firstName || '').trim(),
    lastName: String(v.lastName || '').trim(),
    birthDate: String(v.birthDate || '').trim(),
    accountType: signup.accountType,
    field: v.field,
    teamSize: v.teamSize || (signup.accountType === 'individual' ? TEAM_SIZE_OPTIONS[0] : ''),
    organizationName: isOrg ? String(v.organizationName || '').trim() : fullName,
    roleTitle: String(v.roleTitle || '').trim()
  };

  signup.busy = true;
  signup.error = '';
  render();
  if (callbacks.setAuthBusy) callbacks.setAuthBusy(true);

  try {
    let user = signup.createdUser;
    if (!user) {
      user = await createAuthAccount(payload.email, v.password, payload.fullName);
      signup.createdUser = user;
    }
    await createWorkspaceForUser(user, payload);
    if (callbacks.setAuthBusy) callbacks.setAuthBusy(false);
    signup.busy = false;
    mounted = false;
    if (callbacks.onAuthenticated) callbacks.onAuthenticated(user, { source: 'signup' });
  } catch (err) {
    if (callbacks.setAuthBusy) callbacks.setAuthBusy(false);
    signup.busy = false;
    console.error('[Worksemble] Sign-up failed:', err);
    if (!signup.createdUser) {
      signup.error = friendlyAuthError(err);
    } else {
      signup.error = `Your sign-in was created, but saving your workspace failed: ${friendlyAuthError(err)} Use "Retry saving workspace" to finish without creating a new account.`;
    }
    render();
  }
}

async function submitOnboarding(form) {
  if (onboarding.busy || !activeUser) return;
  const data = readForm(form);
  const values = { ...onboarding.values, ...data };
  const errors = validateOnboarding(values);
  onboarding.values = values;
  onboarding.errors = errors;
  onboarding.error = '';
  if (Object.keys(errors).length) {
    render({ focusSelector: fieldSelector(errors, ['organizationName', 'fullName', 'username', 'field', 'teamSize', 'roleTitle']) });
    return;
  }

  onboarding.busy = true;
  render();
  if (callbacks.setAuthBusy) callbacks.setAuthBusy(true);
  try {
    const isOrg = values.accountType === 'organization';
    const payload = {
      email: String(values.email || activeUser.email || '').toLowerCase(),
      username: String(values.username || '').trim(),
      fullName: String(values.fullName || '').trim(),
      accountType: values.accountType,
      field: values.field,
      teamSize: values.teamSize,
      organizationName: isOrg ? String(values.organizationName || '').trim() : String(values.fullName || '').trim(),
      roleTitle: String(values.roleTitle || '').trim()
    };
    await createWorkspaceForUser(activeUser, payload);
    if (callbacks.setAuthBusy) callbacks.setAuthBusy(false);
    onboarding.busy = false;
    mounted = false;
    if (callbacks.onAuthenticated) callbacks.onAuthenticated(activeUser, { source: 'onboarding' });
  } catch (err) {
    if (callbacks.setAuthBusy) callbacks.setAuthBusy(false);
    onboarding.busy = false;
    console.error('[Worksemble] Onboarding failed:', err);
    onboarding.error = friendlyAuthError(err);
    render();
  }
}

/* ------------------------------------------------------------------ */
/* Event handling                                                      */
/* ------------------------------------------------------------------ */

function pickType(type) {
  if (!ACCOUNT_TYPES.includes(type)) return;
  if (view === 'signup') {
    const prev = signup.accountType;
    signup.accountType = type;
    delete signup.errors.accountType;
    if (type === 'individual' && !signup.values.teamSize) signup.values.teamSize = TEAM_SIZE_OPTIONS[0];
    if (type === 'organization' && prev !== 'organization' && signup.values.teamSize === TEAM_SIZE_OPTIONS[0]) signup.values.teamSize = '';
    signup.error = '';
    render();
  } else if (view === 'onboarding') {
    const prev = onboarding.values.accountType;
    onboarding.values.accountType = type;
    delete onboarding.errors.accountType;
    if (type === 'individual' && !onboarding.values.teamSize) onboarding.values.teamSize = TEAM_SIZE_OPTIONS[0];
    if (type === 'organization' && prev !== 'organization' && onboarding.values.teamSize === TEAM_SIZE_OPTIONS[0]) onboarding.values.teamSize = '';
    // Carry the signer's name into the organization name field as a helpful default.
    if (type === 'organization' && !onboarding.values.organizationName) onboarding.values.organizationName = '';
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
    showSignin({ notice: '' });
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

  showOnboarding(user, prefill = null) {
    activeUser = user;
    mounted = true;
    view = 'onboarding';
    const base = prefill || {};
    const email = user && user.email ? user.email : (base.email || '');
    const fallbackName = base.fullName || (user && user.displayName) || '';
    const local = String(email).split('@')[0].replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 40);
    const accountType = ACCOUNT_TYPES.includes(base.accountType) ? base.accountType : '';
    onboarding = {
      values: {
        fullName: fallbackName,
        username: base.username || (local.length >= 2 ? local : ''),
        email,
        accountType,
        organizationName: base.organizationName || '',
        field: base.field || '',
        teamSize: base.teamSize || (accountType === 'individual' ? TEAM_SIZE_OPTIONS[0] : ''),
        roleTitle: base.roleTitle || ''
      },
      errors: {},
      error: '',
      busy: false
    };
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
