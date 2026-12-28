/* Worksemble Main Application Controller */
import { hasAnswer, isExercise } from './modules/exercise-logic.ts';
import { emptyStep } from './modules/blocks.ts';
import { readEvent, readLocation } from './modules/event-view.ts';
import { showMaps } from './modules/map.ts';
import { mentioned } from './modules/mentions.ts';
import { newMeetingLink } from './modules/places.ts';
import { provideChoices } from './modules/suggest.ts';
import { ROUTED, afterChoice, arrange, completion, copyModules, dropOption, duplicateStep, endedOption, isInside, moveStep, nextStep, optionDone, removeStep, trainingProblem, walk } from './modules/paths.ts';
import { answerExercise } from './modules/exercises.ts';
import { refreshPaths } from './modules/path-view.ts';
import { cleanLook, score } from './modules/look.ts';
import { confetti, playMotion, withEffects } from './modules/effects.ts';
import { firebase, isFirebaseConfigured } from './cloud/firebase.js';
import {
  onAuthChange,
  signOutAccount,
  sendAccountVerification,
  resendPasswordReset,
  friendlyAuthError
} from './cloud/auth.js';
import { loadWorkspace, refreshWorkspaceState, isRouteAllowed, isOrgAdmin } from './cloud/workspace.js';
import {
  createEmployee,
  saveUserProfile,
  saveGrowth,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  saveTraining,
  publishTraining,
  deleteTraining,
  saveProgressDraft,
  completeTrainingProgress,
  logActivity,
  createNotification,
  markNotificationRead,
  markAllNotificationsRead,
  updateOrganization,
  saveOrgSettings,
  createSpace,
  createSpaceFolder,
  deleteSpaceFolder,
  createDepartment,
  updateDepartment,
  deleteDepartment,
  setDepartmentMembers,
  createGroup,
  updateGroup,
  deleteGroup,
  createProject,
  updateProject,
  deleteProject,
  createAnnouncement,
  createSpaceDoc,
  createSpaceNote,
  createChannel,
  sendMessage,
  deleteMessage,
  pinMessage,
  createEvent,
  updateEvent,
  saveLocations,
  fetchTasks,
  deleteEvent,
  createTask,
  advanceTask
} from './cloud/data.js';
import { AuthUI } from './cloud/auth-ui.js';
import { cancelRequest, linkCode, setLinkCode } from './cloud/joining.ts';
import { joiningAction, joiningForm, openWorkspaces } from './cloud/joining-actions.ts';
import { requestsBanner } from './cloud/joining-view.ts';
import { buildProfilePatch } from './cloud/profile-model.ts';
import { photoToDataUrl } from './cloud/photo.ts';
import { hydrateMedia, refreshUploader, resetMedia, uploadMedia, uploadsRunning } from './cloud/media.ts';
import { tr, locale, setLanguage } from './i18n/i18n.ts';

(() => {
  'use strict';

  const { Store, UI, Development, Team, Schedule, Monitor, Account, Employee, Modals, CloudPages } = window.Worksemble;
  const appEl = document.getElementById('app');
  let toastTimer = null;

  // Boot / session state. Without Firebase env vars, boot() shows a setup notice that can open the demo.
  const cloudEnabled = isFirebaseConfigured;
  let appMode = 'booting'; // 'app' | 'auth' | 'resolving' | 'onboarding' | 'disabled' | 'error'
  let authFlowBusy = false;   // true while the sign-up wizard is creating Auth + Firestore docs
  let resolvingUid = null;
  let sessionSeq = 0;         // invalidates a workspace load that finishes after sign-out or an account switch
  let hadCloudSession = false;
  let refreshing = false;

  // Browser history routing (#/<route>?params) — pushes entries for route and
  // main sub-view changes; popstate/hashchange restore them (no new entry).
  let historyWriteMode = 'push'; // 'push' | 'replace' | 'none'
  let lastHistoryHash = '';
  const HISTORY_SESSION_KEY = 'worksemble-history-session';
  let historySession = '';

  function newHistorySessionId() {
    return `hs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }

  function ensureHistorySession() {
    if (historySession) return historySession;
    let stored = '';
    try { stored = sessionStorage.getItem(HISTORY_SESSION_KEY) || ''; } catch (e) { /* ignore */ }
    historySession = stored || newHistorySessionId();
    try { sessionStorage.setItem(HISTORY_SESSION_KEY, historySession); } catch (e) { /* ignore */ }
    return historySession;
  }

  // A fresh session id invalidates history entries pushed by a previous signed-in
  // workspace so Back/Forward cannot re-enter another account's screens.
  function rotateHistorySession() {
    historySession = newHistorySessionId();
    try { sessionStorage.setItem(HISTORY_SESSION_KEY, historySession); } catch (e) { /* ignore */ }
  }

  function historyState() {
    return { worksemble: true, s: ensureHistorySession() };
  }

  function describeCloudError(err) {
    const code = String(err && err.code ? err.code : '');
    if (code === 'permission-denied' || code === 'firestore/permission-denied') {
      return tr('Firestore denied access to this workspace. If you just created an account, make sure the latest security rules are deployed, then try again.');
    }
    if (code === 'unavailable' || code === 'firestore/unavailable') {
      return tr('Cannot reach Firestore right now. Check your internet connection and try again.');
    }
    if (code.startsWith('auth/')) return friendlyAuthError(err);
    return (err && err.message) ? String(err.message) : tr('Unexpected error while loading your workspace.');
  }

  function showToast(message) {
    if (appMode !== 'app') return;
    const state = Store.getState();
    state.toast = message;
    render();
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      // Remove only the toast node — a full re-render here would wipe open forms.
      state.toast = null;
      const el = document.querySelector('.toast');
      if (el) el.remove();
    }, 3400);
  }

  function clearUrlHash() {
    lastHistoryHash = '';
    rotateHistorySession();
    try { history.replaceState(historyState(), '', window.location.pathname + window.location.search); } catch (e) { /* ignore */ }
  }

  function parseHash(hash) {
    let raw = String(hash || '');
    if (raw.startsWith('#')) raw = raw.slice(1);
    if (raw.startsWith('/')) raw = raw.slice(1);
    if (!raw) return null;
    const qIndex = raw.indexOf('?');
    const routePart = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
    const queryPart = qIndex >= 0 ? raw.slice(qIndex + 1) : '';
    let route = routePart;
    try { route = decodeURIComponent(routePart); } catch (e) { /* keep raw */ }
    const params = {};
    try {
      new URLSearchParams(queryPart).forEach((value, key) => { params[key] = value; });
    } catch (e) { /* ignore malformed query */ }
    return { route, params };
  }

  function defaultRouteFor(state) {
    if (state.cloudMode) {
      const role = (state.cloud && state.cloud.membership && state.cloud.membership.role) || 'employee';
      return role === 'employee' ? 'employee_hub' : 'admin_home';
    }
    return state.role === 'employee' ? 'employee_hub' : 'admin_home';
  }

  function resolveAllowedRoute(state, route) {
    const known = !!(route && Object.prototype.hasOwnProperty.call(UI.ROUTE_TITLES, route));
    if (known) {
      if (state.cloudMode) {
        const role = (state.cloud && state.cloud.membership && state.cloud.membership.role) || 'employee';
        if (isRouteAllowed(role, route)) return route;
      } else {
        const employerOnly = ['admin_home', 'templates', 'metrics', 'reporting'];
        if (!(state.role === 'employee' && employerOnly.includes(route))) return route;
      }
    }
    return defaultRouteFor(state);
  }

  // Mirrors Store's seed UI defaults: a preferred seed id when present in the
  // workspace, otherwise the first item of the list.
  function defaultUiSelection(list, preferred) {
    const items = Array.isArray(list) ? list : [];
    const hit = preferred && items.find(x => x && x.id === preferred);
    return hit ? hit.id : ((items[0] && items[0].id) || null);
  }

  function computeHash(state) {
    const ui = state.ui || {};
    const route = state.route || defaultRouteFor(state);
    const params = new URLSearchParams();

    if (route === 'training') {
      if (ui.trainingMode === 'player' && ui.playingTrainingId) {
        params.set('view', 'player');
        params.set('id', ui.playingTrainingId);
        if (ui.playerPreview) params.set('preview', '1');
        if (ui.playerOrigin && ui.playerOrigin !== 'training') params.set('origin', ui.playerOrigin);
      } else if (ui.trainingMode === 'builder' && ui.builderDraft) {
        const draft = ui.builderDraft;
        const key = draft._templateId ? `tpl:${draft._templateId}` : String(draft.id || '');
        if (key) {
          params.set('view', 'builder');
          params.set('id', key);
          if (draft._templateId) params.set('template', '1');
        }
      }
    } else if (route === 'personnel') {
      if (ui.membersTab && ui.membersTab !== 'members') params.set('tab', ui.membersTab);
    } else if (route === 'chatroom') {
      if (ui.selectedChannelId && ui.selectedChannelId !== defaultUiSelection(state.channels, 'ch_1')) params.set('channel', ui.selectedChannelId);
    } else if (route === 'space') {
      if (ui.selectedSpaceId && ui.selectedSpaceId !== defaultUiSelection(state.spaces, 'spc_all')) params.set('space', ui.selectedSpaceId);
      if (ui.spaceFolderId) params.set('folder', ui.spaceFolderId);
    } else if (route === 'growth') {
      if (state.role !== 'employee' && ui.selectedGrowthEmpId && ui.selectedGrowthEmpId !== defaultUiSelection(state.employees, 'emp_1')) params.set('emp', ui.selectedGrowthEmpId);
    } else if (route === 'calendar') {
      if (['week', 'day'].includes(ui.calendarView)) params.set('view', ui.calendarView);
    } else if (route === 'settings') {
      if (ui.settingsTab && ui.settingsTab !== 'account') params.set('tab', ui.settingsTab);
    }
    const qs = params.toString();
    const base = `#/${encodeURIComponent(route)}`;
    return qs ? `${base}?${qs}` : base;
  }

  function applyHashToState(state, parsed) {
    const ui = state.ui || (state.ui = {});
    const params = parsed && parsed.params ? parsed.params : {};
    const route = resolveAllowedRoute(state, parsed ? parsed.route : '');
    state.route = route;
    state.sidebarOpen = false;
    state.mobileMoreOpen = false;
    state.modal = null;

    if (route === 'training') {
      if (params.view === 'player' && params.id) {
        const trn = (state.trainings || []).find(t => t.id === params.id);
        if (trn) {
          ui.trainingMode = 'player';
          ui.playingTrainingId = trn.id;
          ui.playerPreview = params.preview === '1';
          ui.playerOrigin = params.origin || 'training';
          ui.playerIndex = 0;
          ui.playerHistory = [];
          ui.playerHub = null;
          ui.playerExplored = {};
          ui.playerZoom = 1;
          ui.builderPreview = false;
        } else {
          ui.trainingMode = 'library';
          ui.playingTrainingId = null;
          ui.playerPreview = false;
          ui.playerOrigin = null;
        }
      } else if (params.view === 'builder' && params.id) {
        const rawId = String(params.id);
        const wantTemplate = params.template === '1' || rawId.startsWith('tpl:');
        const draft = ui.builderDraft;
        const draftKey = draft ? (draft._templateId ? `tpl:${draft._templateId}` : String(draft.id || '')) : '';
        let restored = false;
        if (draft && draftKey === rawId) {
          restored = true;
        } else if (wantTemplate) {
          const tpl = (state.templates || []).find(t => t.id === rawId.replace(/^tpl:/, ''));
          if (tpl) { ui.builderDraft = makeTemplateDraft(tpl); restored = true; }
        } else {
          const trn = (state.trainings || []).find(t => t.id === rawId);
          if (trn) { ui.builderDraft = makeTrainingDraft(trn); restored = true; }
        }
        if (restored) {
          ui.trainingMode = 'builder';
          ui.builderModuleId = (ui.builderDraft.modules && ui.builderDraft.modules[0] && ui.builderDraft.modules[0].id) || null;
          ui.builderPreview = false;
          ui.previewProgress = emptyPreviewProgress();
        } else {
          ui.trainingMode = 'library';
          ui.playingTrainingId = null;
          ui.builderPreview = false;
          ui.builderDraft = null;
        }
      } else {
        ui.trainingMode = 'library';
        ui.playingTrainingId = null;
        ui.playerPreview = false;
        ui.playerOrigin = null;
        ui.builderPreview = false;
      }
    } else if (route === 'personnel') {
      ui.membersTab = ['members', 'departments', 'groups', 'projects'].includes(params.tab) ? params.tab : 'members';
    } else if (route === 'chatroom') {
      const channels = state.channels || [];
      const exists = params.channel && channels.some(c => c.id === params.channel);
      ui.selectedChannelId = exists ? params.channel : defaultUiSelection(channels, 'ch_1');
      ui.chatReplyTo = null;
      ui.chatSearch = '';
    } else if (route === 'space') {
      const spaces = state.spaces || [];
      const sp = params.space && spaces.some(s => s.id === params.space) ? params.space : defaultUiSelection(spaces, 'spc_all');
      ui.selectedSpaceId = sp;
      const folderOk = params.folder && (state.spaceFolders || []).some(f => f.id === params.folder && (!f.spaceId || f.spaceId === sp));
      ui.spaceFolderId = folderOk ? params.folder : null;
    } else if (route === 'growth') {
      const emps = state.employees || [];
      ui.selectedGrowthEmpId = params.emp && emps.some(e => e.id === params.emp) ? params.emp : defaultUiSelection(emps, 'emp_1');
    } else if (route === 'calendar') {
      ui.calendarView = ['month', 'week', 'day'].includes(params.view) ? params.view : 'month';
    } else if (route === 'settings') {
      ui.settingsTab = ['account', 'workspace', 'teams', 'permissions', 'preferences'].includes(params.tab) ? params.tab : 'account';
    }
  }

  // Reconciles the address bar with the rendered state. Normal renders push a new
  // history entry only when the route/sub-view actually changed; canonicalization
  // or popstate renders replace/no-op instead.
  function syncHistoryFromState(state) {
    const current = window.location.hash || '';
    if (historyWriteMode === 'none') {
      historyWriteMode = 'push';
      lastHistoryHash = current;
      return;
    }
    const mode = historyWriteMode;
    historyWriteMode = 'push';
    const desired = computeHash(state);
    const url = window.location.pathname + window.location.search + desired;
    if (desired === current) {
      // Stamp our session state onto entries adopted from the address bar / boot.
      if (mode === 'replace') {
        try { history.replaceState(historyState(), '', url); } catch (e) { /* ignore */ }
      }
      lastHistoryHash = desired;
      return;
    }
    const replace = mode === 'replace' || !lastHistoryHash;
    try {
      if (replace) history.replaceState(historyState(), '', url);
      else history.pushState(historyState(), '', url);
    } catch (e) { /* history unavailable */ }
    lastHistoryHash = desired;
  }

  function applyInitialHash(state) {
    ensureHistorySession();
    const parsed = parseHash(window.location.hash);
    if (parsed) applyHashToState(state, parsed);
    lastHistoryHash = window.location.hash || '';
    historyWriteMode = 'replace';
  }

  function handleHistoryNavigation(e) {
    if (appMode !== 'app') return;
    const sessionId = ensureHistorySession();
    // Entries left over from a previous workspace session are never restored.
    // (A null state means a manual hash edit / fresh fragment navigation — adopted below.)
    if (e && e.type === 'popstate' && e.state) {
      const st = e.state;
      if (st.worksemble !== true || st.s !== sessionId) {
        const hash = lastHistoryHash || computeHash(Store.getState());
        try { history.replaceState(historyState(), '', window.location.pathname + window.location.search + hash); } catch (err) { /* ignore */ }
        return;
      }
    }
    const current = window.location.hash || '';
    if (current === lastHistoryHash) return;
    if (cloudEnabled && takeInviteLink()) {
      openWorkspaces(Store.getState(), render);
      return;
    }
    const trustedEntry = e && e.type === 'popstate' && e.state && e.state.worksemble === true && e.state.s === sessionId;
    const state = Store.getState();
    if (state.ui && state.route === 'training' && state.ui.trainingMode === 'player') {
      flushDraftSave(state);
    }
    applyHashToState(state, parseHash(current) || { route: '', params: {} });
    if (!state.cloudMode) Store.save();
    historyWriteMode = (trustedEntry && computeHash(state) === current) ? 'none' : 'replace';
    render();
    window.scrollTo({ top: 0 });
  }

  window.addEventListener('popstate', handleHistoryNavigation);
  window.addEventListener('hashchange', handleHistoryNavigation);

  function handleSignedOut() {
    const wasActive = hadCloudSession;
    resetMedia();
    sessionSeq += 1;
    hadCloudSession = false;
    resolvingUid = null;
    appMode = 'auth';
    if (wasActive) clearUrlHash();
    AuthUI.showSignin({ notice: wasActive ? tr('You have been signed out.') : '' });
  }

  async function handleAuthenticated(user, opts = {}) {
    if (!user) return;
    if (!opts.force && resolvingUid === user.uid) return;
    resolvingUid = user.uid;
    const seq = ++sessionSeq;
    resetMedia();
    hadCloudSession = true;
    appMode = 'resolving';
    AuthUI.showLoading(tr('Loading your workspace...'));
    try {
      const result = await loadWorkspace(user);
      if (seq !== sessionSeq) return;
      const previousTheme = Store.getState().theme || 'light';
      if (result.status === 'workspace') {
        result.appState.theme = previousTheme;
        Store.replaceState(result.appState);
        resolvingUid = null;
        appMode = 'app';
        applyInitialHash(Store.getState());
        AuthUI.clear();
        if (linkCode()) openWorkspaces(Store.getState(), render);
        else render();
        return;
      }
      resolvingUid = null;
      clearUrlHash();
      if (result.status === 'onboarding') {
        appMode = 'onboarding';
        AuthUI.showOnboarding(user, result.userProfile, { profileOnly: Boolean(result.profileOnly) });
        return;
      }
      if (result.status === 'waiting') {
        appMode = 'onboarding';
        AuthUI.showWaiting(user, result.pending);
        return;
      }
      if (result.status === 'disabled') {
        appMode = 'disabled';
        AuthUI.showDisabled(user);
        return;
      }
      appMode = 'error';
      AuthUI.showError(tr('We couldn\'t open your workspace'), tr('Your account is signed in, but no workspace could be resolved.'));
    } catch (err) {
      if (seq !== sessionSeq) return;
      console.error('[Worksemble] Workspace load failed:', err);
      resolvingUid = null;
      hadCloudSession = true;
      appMode = 'error';
      AuthUI.showError(tr('We couldn\'t load your workspace'), describeCloudError(err));
    }
  }

  async function handleRefreshWorkspace() {
    if (refreshing || appMode !== 'app') return;
    const user = firebase.auth && firebase.auth.currentUser;
    if (!user) return;
    refreshing = true;
    try {
      const result = await refreshWorkspaceState(user, Store.getState());
      if (result.status === 'workspace') {
        Store.replaceState(result.appState);
        appMode = 'app';
        historyWriteMode = 'replace';
        render();
        showToast(tr('Workspace data refreshed from Firebase.'));
      } else if (result.status === 'waiting') {
        clearUrlHash();
        appMode = 'onboarding';
        AuthUI.showWaiting(user, result.pending);
      } else if (result.status === 'onboarding') {
        clearUrlHash();
        appMode = 'onboarding';
        AuthUI.showOnboarding(user, result.userProfile, { profileOnly: Boolean(result.profileOnly) });
      } else if (result.status === 'disabled') {
        clearUrlHash();
        appMode = 'disabled';
        AuthUI.showDisabled(user);
      }
    } catch (err) {
      console.error('[Worksemble] Refresh failed:', err);
      showToast(tr('Could not refresh workspace: {0}', describeCloudError(err)));
    } finally {
      refreshing = false;
    }
  }

  async function handleResendVerification() {
    const user = firebase.auth && firebase.auth.currentUser;
    if (!user) return;
    try {
      await sendAccountVerification(user);
      showToast(tr('Verification email sent. Check your inbox (and spam folder).'));
    } catch (err) {
      const code = String(err && err.code ? err.code : '');
      if (code === 'auth/too-many-requests') showToast(tr('Please wait a moment before requesting another email.'));
      else showToast(friendlyAuthError(err));
    }
  }

  async function handleSendPasswordReset() {
    const state = Store.getState();
    const email = (state.cloud && state.cloud.profile && state.cloud.profile.email)
      || (firebase.auth && firebase.auth.currentUser && firebase.auth.currentUser.email)
      || '';
    if (!email) return;
    try {
      await resendPasswordReset(email);
      showToast(tr('Password reset email sent to {0}.', email));
    } catch (err) {
      showToast(friendlyAuthError(err));
    }
  }

  /* ------------------------------------------------------------------ */
  /* Cloud-mode plumbing                                                */
  /* ------------------------------------------------------------------ */

  // Runs an async Firestore task, reports failures with a readable message and
  // re-renders with the success toast. Local demo paths are left untouched.
  async function runCloudAction(task, fallbackMessage) {
    try {
      const message = await task();
      if (typeof message === 'string' && message) showToast(message);
      else if (fallbackMessage) showToast(fallbackMessage);
    } catch (err) {
      console.error('[Worksemble] Cloud action failed:', err);
      showToast(describeCloudError(err));
    }
  }

  function myEmployeeId() {
    const state = Store.getState();
    return (state.cloud && state.cloud.membership && state.cloud.membership.employeeId) || null;
  }

  // Activity entries are best-effort: a failed log never blocks the main write.
  function safeLog(state, entry) {
    return logActivity(state, entry).catch(err => console.warn('[Worksemble] Activity log skipped:', err));
  }

  function safeNotify(state, payload) {
    return createNotification(state, payload)
      .then(created => {
        if (created) state.notifications = [created, ...(state.notifications || [])];
        return created;
      })
      .catch(err => {
        console.warn('[Worksemble] Notification skipped:', err);
        return null;
      });
  }

  /**
   * Tells people that someone mentioned them. `before` is the earlier version of the text, so that nobody is told twice;
   * `canSee` leaves out people who cannot open what they are mentioned in.
   */
  async function notifyMentions(state, text, { detail, route, targetId, before = '', canSee = () => true }) {
    const told = new Set(mentioned(before, state.employees).map(person => person.id));
    const me = state.cloudMode ? myEmployeeId() : state.role === 'employee' ? state.activeEmployeeId : null;
    const sender = state.role === 'employee' ? Store.getActiveEmployee() : state.adminProfile;
    const people = mentioned(text, state.employees)
      .filter(person => person.id !== me && person.status !== 'Inactive' && !told.has(person.id) && canSee(person)).slice(0, 20);
    await Promise.all(people.map(async person => {
      const notice = {
        category: 'Mention', title: `Mention: ${(sender && sender.name) || 'Someone'} mentioned ${person.name}`, detail: String(detail || '').slice(0, 300),
        route, targetId, audience: 'employee', recipientEmployeeId: person.id
      };
      if (!state.cloudMode) Store.addNotification(notice);
      // An employee must not see the notice that was made for a colleague.
      else if (state.role === 'employee') await createNotification(state, notice).catch(err => console.warn('[Worksemble] Mention skipped:', err));
      else await safeNotify(state, notice);
    }));
  }
  const inSpace = space => person => !space || !space.accessKey || space.accessKey === 'all'
    || (space.accessKey === 'department' && person.department === space.accessValue)
    || (space.accessKey === 'team' && person.team === space.accessValue);
  const inEvent = (state, ev) => person => window.Worksemble.Schedule.eventIncludesEmployee(state, ev, person.id);

  function chatMentions(state, channelId, text) {
    const channel = state.channels.find(other => other.id === channelId);
    const inChannel = person => !!channel && (channel.isOrgWide || (channel.memberEmployeeIds || channel.members || []).some(id => id === person.id || id === 'all'));
    return notifyMentions(state, text, { detail: text, route: 'chatroom', targetId: channelId, canSee: inChannel });
  }

  /** Shows what is wrong inside the window, because drawing it again would empty the form. */
  function formError(form, message) {
    const line = form.querySelector('[data-form-error]');
    line.textContent = message;
    line.hidden = !message;
    if (message) line.scrollIntoView({ block: 'nearest' });
  }

  /** Saves a form that must survive an error. `task` returns the message for people. */
  async function submitKept(form, task) {
    if (form.dataset.busy) return;
    form.dataset.busy = '1';
    const button = form.querySelector('button[type=submit]');
    button.disabled = true;
    formError(form, '');
    try {
      const message = await task();
      Store.getState().modal = null;
      Store.save();
      showToast(message);
    } catch (err) {
      console.warn('[Worksemble] Not saved:', err);
      formError(form, describeCloudError(err));
    } finally {
      delete form.dataset.busy;
      button.disabled = false;
    }
  }

  async function storeLocations(state, list) {
    state.organization.locations = state.cloudMode ? await saveLocations(state, list) : list;
  }

  function submitEvent(state, form) {
    return submitKept(form, async () => {
      const { input, keep } = readEvent(state, form);
      const old = state.events.find(ev => ev.id === form.dataset.id);
      if (keep) {
        input.place.id = Store.uid('loc');
        await storeLocations(state, [...(state.organization.locations || []), input.place]);
      }
      let ev;
      if (state.cloudMode) ev = old ? await updateEvent(state, old.id, input) : await createEvent(state, input);
      else ev = { ...input, id: old ? old.id : Store.uid('evt') };
      state.events = old ? state.events.map(other => (other.id === old.id ? ev : other)) : [...state.events, ev];
      const notice = {
        category: 'Schedule',
        title: old ? `Event changed: ${ev.title}` : `New Event: ${ev.title}`,
        detail: `${Store.formatShortDate(ev.date, 'en-US')} at ${ev.start} (${ev.location || (ev.link ? 'Online' : 'No location')}).`,
        route: 'calendar', targetId: ev.id, audience: 'all'
      };
      if (state.cloudMode) await safeNotify(state, notice);
      else Store.addNotification(notice);
      await notifyMentions(state, ev.description, { before: old && old.description, detail: ev.title, route: 'calendar', targetId: ev.id, canSee: inEvent(state, ev) });
      return old ? tr('Event changed. Participants were notified.') : tr('Event added to Calendar & participants notified!');
    });
  }

  function submitLocation(state, form) {
    return submitKept(form, async () => {
      const place = { ...readLocation(form), id: form.dataset.id || Store.uid('loc') };
      const saved = state.organization.locations || [];
      await storeLocations(state, form.dataset.id ? saved.map(other => (other.id === place.id ? place : other)) : [...saved, place]);
      return tr('Location saved.');
    });
  }

  /** Repeats what updateDepartment saved, in the data on screen. */
  function renameDepartment(state, oldName, dept) {
    const swap = list => (list || []).map(name => (name === oldName ? dept.name : name));
    const names = state.organization.departments || [];
    state.organization.departments = swap(names.includes(oldName) ? names : [...names, oldName]);
    state.departments = [...(state.departments || []).filter(d => d.name !== oldName), dept];
    [state.adminProfile, ...state.employees, ...state.trainings].forEach(item => { if (item && item.department === oldName) item.department = dept.name; });
    [...state.events, ...state.announcements].forEach(item => { if (item.audienceDepartmentIds) item.audienceDepartmentIds = swap(item.audienceDepartmentIds); });
    state.spaces.forEach(space => {
      if (space.accessValue !== oldName || (space.accessKey && space.accessKey !== 'department')) return;
      space.accessValue = dept.name;
      if (space.access === oldName) space.access = dept.name;
    });
  }

  /** Someone else may have assigned or finished tasks since the page was opened. */
  async function refreshTasks(state) {
    const tasks = await fetchTasks(state).catch(() => null);
    const current = Store.getState();
    if (!tasks || current !== state) return;
    const known = list => JSON.stringify(list.map(({ createdAtDate: _created, ...task }) => task).sort((a, b) => a.id.localeCompare(b.id)));
    if (known(tasks) === known(state.tasks)) return;
    state.tasks = tasks;
    // Never while someone is filling in a form.
    if (['profile', 'workload'].includes(state.route) && !state.modal && !document.activeElement?.closest('form')) render();
  }

  // Completing a goal grants the skills it was set to acquire (baseline 60%).
  function grantGoalSkills(record, goal) {
    if (!record || !goal) return;
    record.skills = Array.isArray(record.skills) ? record.skills : [];
    (goal.skills || []).forEach(name => {
      const clean = String(name || '').trim();
      if (!clean) return;
      const existing = record.skills.find(s => String(s.name || '').toLowerCase() === clean.toLowerCase());
      if (existing) {
        if (Number(existing.level) < 60) existing.level = 60;
      } else {
        record.skills.push({ name: clean, level: 60 });
      }
    });
  }

  // Debounced draft persistence while an employee plays a training module.
  let draftSaveTimer = null;

  function scheduleDraftSave(state, trnId) {
    if (!state.cloudMode) return;
    const empId = myEmployeeId();
    if (!empId || !trnId) return;
    const rec = Store.getProgressRecord(empId, trnId);
    if (rec.completed) return;
    clearTimeout(draftSaveTimer);
    draftSaveTimer = setTimeout(() => {
      draftSaveTimer = null;
      saveProgressDraft(Store.getState(), trnId, empId, Store.getProgressRecord(empId, trnId))
        .catch(err => console.warn('[Worksemble] Draft save failed:', err));
    }, 350);
  }

  function flushDraftSave(state) {
    if (!state.cloudMode || !draftSaveTimer) return;
    clearTimeout(draftSaveTimer);
    draftSaveTimer = null;
    const trnId = state.ui.playingTrainingId;
    const empId = myEmployeeId();
    if (!trnId || !empId) return;
    const rec = Store.getProgressRecord(empId, trnId);
    if (rec.completed) return;
    saveProgressDraft(state, trnId, empId, rec).catch(() => {});
  }

  let pathNamesTimer;

  /** An invitation link (#/join?code=…) is remembered until it is used, also while signing up. */
  function takeInviteLink() {
    const parsed = parseHash(window.location.hash);
    if (!parsed || parsed.route !== 'join' || !parsed.params.code) return false;
    setLinkCode(parsed.params.code);
    clearUrlHash();
    return true;
  }

  const joiningTools = state => ({
    state,
    user: firebase.auth.currentUser,
    render,
    toast: showToast,
    run: task => runCloudAction(task),
    reload() {
      flushDraftSave(state);
      clearUrlHash();
      handleAuthenticated(firebase.auth.currentUser, { force: true });
    }
  });

  const previewing = state => state.ui.playerPreview === true || state.ui.trainingMode === 'builder';

  /** Forgets which answers were checked, for a fresh start. */
  function resetPlayer(state) {
    state.ui.playerIndex = 0;
    state.ui.playerHistory = [];
    state.ui.playerAttempts = {};
    state.ui.playerHub = null;
    state.ui.playerExplored = {};
    state.ui.playerStreak = 0;
    state.ui.playerRight = {};
  }

  /** Changes one answer in the training on screen and saves it, unless this is a preview. */
  function setAnswer(state, trn, blockId, answer) {
    const rec = previewing(state) ? playerRec(state, trn) : Store.ensureProgress(state.activeEmployeeId, trn.id);
    if (answer === undefined) delete rec.quizDraft[blockId];
    else rec.quizDraft[blockId] = answer;
    if (previewing(state)) return;
    Store.save();
    scheduleDraftSave(state, trn.id);
  }

  function playerRec(state, trn) {
    if (previewing(state)) {
      if (!state.ui.previewProgress) state.ui.previewProgress = { checkedBlocks: {}, quizDraft: {} };
      return state.ui.previewProgress;
    }
    return Store.getProgressRecord(state.activeEmployeeId, trn.id);
  }

  /** Goes to the next step, which can depend on the answer. */
  const playerNext = state => inPlayer(state, () => goNext(state));
  const playerPrev = state => inPlayer(state, () => goPrevious(state));

  /** Runs an action of the player with its movement, points and celebrations. */
  function inPlayer(state, action) {
    withEffects(appEl, state.ui, () => {
      const trn = Development.playingTraining(state);
      return trn ? { trn, record: playerRec(state, trn), preview: previewing(state) } : null;
    }, action);
  }

  /** What the screen after a completed training shows, and which training could come next. */
  function finishedTraining(state, trn, rec) {
    const mine = state.trainingProgress[state.activeEmployeeId] || {};
    const next = state.trainings.find(t => t.id !== trn.id && t.status === 'published' && t.assignedTo.includes(state.activeEmployeeId) && !mine[t.id]?.completed);
    return { type: 'finished', title: trn.title, look: trn.look, nextId: next?.id, nextTitle: next?.title, ...score(trn.blocks, rec) };
  }
  const celebrate = trn => { if (cleanLook(trn.look).celebrate) confetti(); };

  function goNext(state) {
    const trn = Development.playingTraining(state);
    if (!trn) return;
    const blocks = trn.blocks || [];
    const index = Math.min(Math.max(0, Number(state.ui.playerIndex) || 0), blocks.length);
    if (index >= blocks.length) return;
    const rec = playerRec(state, trn);
    const blk = blocks[index];
    const editable = !(state.cloudMode && rec.completed && !previewing(state));
    if (editable && isExercise(blk) && !state.ui.playerAttempts?.[blk.id]?.checked && hasAnswer(blk, rec.quizDraft?.[blk.id])) {
      runExercise(state, { block: blk.id, does: 'check', key: `${blk.id}-check` });
      return;
    }
    const hub = state.ui.playerHub;
    if (hub) {
      // On past the If. When it was the last step of another option, that one ends too.
      const choice = blocks.findIndex(b => b.id === hub.choice);
      state.ui.playerHub = null;
      if (editable && choice >= 0) keepDoneOption(state, trn, choice);
      travel(state, trn, Math.max(0, choice), hub.target);
      return;
    }
    if (blk.type === 'choice' && state.ui.playerExplored?.[blk.id]?.length) {
      if (editable) keepDoneOption(state, trn, index);
      travel(state, trn, index, afterChoice(blocks, index));
      return;
    }
    let target = nextStep(blocks, index, rec);
    if (target === null) {
      if (trn.routed !== false) {
        showToast(blk.type === 'choice' ? tr('Press one of the options to continue.') : tr('Answer this step first. Your answer decides what comes next.'));
        return;
      }
      target = index + 1;
    }
    travel(state, trn, index, target);
  }

  /** Moves from step `from` to `target`. Where an option of an If ends, people first choose: go back or continue. */
  function travel(state, trn, from, target) {
    const { blocks } = trn;
    const ended = endedOption(blocks, from, target);
    if (ended) {
      const { id } = blocks[ended.choice];
      const explored = state.ui.playerExplored || (state.ui.playerExplored = {});
      explored[id] = [...new Set([...(explored[id] || []), ended.option])];
      state.ui.playerHub = { choice: id, option: ended.option, target };
      render();
      appEl.querySelector('.crossroads h3')?.focus({ preventScroll: true });
      return;
    }
    const index = Number(state.ui.playerIndex) || 0;
    const visited = [...(state.ui.playerHistory || []), index];
    const again = visited.indexOf(target);
    const rec = playerRec(state, trn);
    if (again >= 0 && !(state.cloudMode && rec.completed && !previewing(state))) {
      // Back to an earlier step: the question that led here can be answered again.
      const retry = walk(blocks, rec).missing.find(step => step.reason === 'again');
      if (retry) {
        setAnswer(state, trn, blocks[retry.index].id, undefined);
        delete (state.ui.playerAttempts || {})[blocks[retry.index].id];
      }
    }
    state.ui.playerHistory = again >= 0 ? visited.slice(0, again) : visited;
    state.ui.playerIndex = target;
    render();
  }

  /** Someone who finished one option and only looked into another keeps the finished one. */
  function keepDoneOption(state, trn, choice) {
    const rec = playerRec(state, trn);
    const { id } = trn.blocks[choice];
    if (optionDone(trn.blocks, choice, rec)) return;
    const done = (state.ui.playerExplored?.[id] || []).find(option => optionDone(trn.blocks, choice, { ...rec, quizDraft: { ...rec.quizDraft, [id]: option } }));
    if (done !== undefined) setAnswer(state, trn, id, done);
  }

  /** An option of an If was pressed: straight to its first step. A completed training can be looked through without changing it. */
  function chooseOption(state, blockId, option) {
    const trn = Development.playingTraining(state);
    const index = trn ? trn.blocks.findIndex(b => b.id === blockId) : -1;
    if (index < 0) return;
    const rec = playerRec(state, trn);
    if (!(state.cloudMode && rec.completed && !previewing(state))) setAnswer(state, trn, blockId, option);
    const target = nextStep(trn.blocks, index, { ...rec, quizDraft: { ...rec.quizDraft, [blockId]: option } });
    travel(state, trn, index, target ?? index + 1);
  }

  function backToChoice(state) {
    const trn = Development.playingTraining(state);
    const index = trn ? trn.blocks.findIndex(b => b.id === state.ui.playerHub?.choice) : -1;
    state.ui.playerHub = null;
    if (index >= 0) {
      const history = state.ui.playerHistory || [];
      state.ui.playerHistory = history.includes(index) ? history.slice(0, history.indexOf(index)) : history;
      state.ui.playerIndex = index;
    }
    render();
  }

  /** One tap in an exercise, or Enter in a typed answer. */
  function runExercise(state, { block, does, index, key }) {
    const trn = Development.playingTraining(state);
    const blk = trn && trn.blocks.find(b => b.id === block);
    if (!blk) return;
    const attempts = state.ui.playerAttempts || (state.ui.playerAttempts = {});
    const attempt = attempts[block] || (attempts[block] = {});
    const before = playerRec(state, trn).quizDraft?.[block];
    const after = answerExercise(blk, before, attempt, does, Number(index));
    if (after !== before) setAnswer(state, trn, block, after);
    render();
    // The screen was redrawn: put the keyboard back where it was.
    (appEl.querySelector(`[data-key="${key}"]`) || appEl.querySelector(`.player-slide:not([inert]) .exercise [data-key]`))?.focus({ preventScroll: true });
  }

  // Goes back through the actually visited slides (branch jumps included).
  function goPrevious(state) {
    const history = state.ui.playerHistory || [];
    if (state.ui.playerHub) state.ui.playerHub = null; // back to the option's last step
    else if (history.length) {
      state.ui.playerIndex = history[history.length - 1];
      state.ui.playerHistory = history.slice(0, -1);
    } else {
      state.ui.playerIndex = Math.max(0, (Number(state.ui.playerIndex) || 0) - 1);
    }
    render();
  }

  async function handleSignOut() {
    try {
      appMode = 'resolving';
      AuthUI.showLoading(tr('Signing out...'));
      await signOutAccount();
      // onAuthChange(null) switches to the sign-in screen.
    } catch (err) {
      console.error('[Worksemble] Sign-out failed:', err);
      if (Store.getState().cloudMode) {
        appMode = 'app';
        render();
        showToast(tr('Could not sign out. Please try again.'));
      } else {
        handleSignedOut();
      }
    }
  }

  function navigate(route) {
    const state = Store.getState();
    route = resolveAllowedRoute(state, route);
    if (route === 'training' && state.ui.trainingMode === 'player') {
      flushDraftSave(state);
      state.ui.trainingMode = 'library';
      state.ui.playingTrainingId = null;
      state.ui.playerPreview = false;
      state.ui.playerOrigin = null;
    }
    // Choosing Training explicitly always lands on the library (not a stale builder).
    if (route === 'training' && state.ui.trainingMode === 'builder') {
      state.ui.trainingMode = 'library';
      state.ui.builderDraft = null;
      state.ui.builderPreview = false;
    }
    state.route = route;
    state.sidebarOpen = false;
    state.mobileMoreOpen = false;
    state.modal = null;
    historyWriteMode = 'push';
    Store.save();
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (state.cloudMode && ['profile', 'workload'].includes(route)) refreshTasks(state);
  }

  function renderMainContent(state) {
    if (state.cloudMode) {
      const role = (state.cloud && state.cloud.membership && state.cloud.membership.role) || 'employee';
      if (!isRouteAllowed(role, state.route)) {
        return CloudPages.renderUnavailable(state, state.route);
      }
      try {
        switch (state.route) {
          case 'admin_home': return CloudPages.renderAdminHome(state);
          case 'employee_hub': return CloudPages.renderEmployeeHome(state);
          case 'growth': return Development.renderGrowth(state);
          case 'templates': return Development.renderTemplates(state);
          case 'training': return Development.renderTraining(state);
          case 'personnel': return Team.renderPersonnel(state);
          case 'chatroom': return Team.renderChatroom(state);
          case 'space': return Team.renderSpace(state);
          case 'calendar': return Schedule.renderCalendar(state);
          case 'events': return Schedule.renderEvents(state);
          case 'workload': return Schedule.renderWorkload(state);
          case 'metrics': return Monitor.renderMetrics(state);
          case 'reporting': return Monitor.renderReporting(state);
          case 'notifications': return Monitor.renderNotifications(state);
          case 'profile': return CloudPages.renderProfile(state);
          case 'settings': return CloudPages.renderSettings(state);
          default: return CloudPages.renderUnavailable(state, state.route);
        }
      } catch (err) {
        console.error('[Worksemble] Module render failed:', state.route, err);
        return CloudPages.renderUnavailable(state, state.route);
      }
    }
    switch (state.route) {
      case 'admin_home': return CloudPages.renderAdminHome(state);
      case 'employee_hub': return Employee.renderEmployeeHub(state);
      case 'growth': return Development.renderGrowth(state);
      case 'templates': return Development.renderTemplates(state);
      case 'training': return Development.renderTraining(state);
      case 'personnel': return Team.renderPersonnel(state);
      case 'chatroom': return Team.renderChatroom(state);
      case 'space': return Team.renderSpace(state);
      case 'calendar': return Schedule.renderCalendar(state);
      case 'events': return Schedule.renderEvents(state);
      case 'workload': return Schedule.renderWorkload(state);
      case 'metrics': return Monitor.renderMetrics(state);
      case 'reporting': return Monitor.renderReporting(state);
      case 'notifications': return Monitor.renderNotifications(state);
      case 'profile': return Account.renderProfile(state);
      case 'settings': return Account.renderSettings(state);
      default: return Development.renderTraining(state);
    }
  }

  function render() {
    if (appMode !== 'app') return;
    const state = Store.getState();
    syncHistoryFromState(state);
    document.body.classList.toggle('dark', state.theme === 'dark');
    const showVerifyBanner = state.cloudMode
      && state.cloud.profile
      && !state.cloud.profile.emailVerified
      && !state.ui.verificationBannerDismissed;

    const profileBanner = CloudPages.profileCompletionBanner(state);
    // One suggestion at a time: installing is offered once the profile reminder is out of the way.
    const showInstallBanner = !profileBanner && ['admin_home', 'employee_hub'].includes(state.route);

    const sidebarPrefs = UI.sidebarPrefsState();
    // Lists with their own scrolling stay where they were.
    const scrolled = [...appEl.querySelectorAll('[data-keep-scroll]')].map(el => [el.dataset.keepScroll, el.scrollTop]);
    appEl.innerHTML = `
      <div class="app-shell ${sidebarPrefs.collapsed ? 'sidebar-is-collapsed' : ''}" style="--sidebar-width:${sidebarPrefs.width}px">
        ${UI.renderSidebar(state)}
        <div class="main-area">
          ${UI.renderTopbar(state)}
          <main class="content-wrap">
            ${showVerifyBanner ? CloudPages.verificationBanner(state) : ''}
            ${['admin_home', 'personnel'].includes(state.route) ? requestsBanner(state) : ''}
            ${profileBanner}
            ${showInstallBanner ? window.Worksemble.PWA.slot('banner') : ''}
            ${renderMainContent(state)}
          </main>
        </div>
      </div>
      ${UI.renderMobileBottomNav(state)}
      ${Modals.render(state)}
      ${state.toast ? `
        <div class="toast" role="status" aria-live="polite">
          ${UI.icon('checkCircle', 18)}
          <span>${UI.esc(state.toast)}</span>
        </div>
      ` : ''}
    `;
    scrolled.forEach(([name, top]) => {
      const el = appEl.querySelector(`[data-keep-scroll="${name}"]`);
      if (el) el.scrollTop = top;
    });
    if (UI.markRequired) UI.markRequired(appEl);
    if (window.Worksemble.Widgets) window.Worksemble.Widgets.enhance(appEl);
    if (state.cloudMode) hydrateMedia(appEl, state.cloud.orgId);
    showMaps(appEl);
  }

  function emptyPreviewProgress() {
    return { checkedBlocks: {}, quizDraft: {} };
  }

  function startNewTrainingDraft(template = null) {
    const state = Store.getState();
    const clonedModules = template ? Development.cloneTemplateModules(template) : null;
    const clonedBlocks = clonedModules
      ? clonedModules.flatMap(m => m.blocks.map(blk => ({ ...blk, moduleId: m.id })))
      : [
          Development.createDefaultBlock('text'),
          Development.createDefaultBlock('checklist'),
          Development.createDefaultBlock('quiz')
        ];

    const draft = Development.normalizeDraft({
      id: Store.uid('trn'),
      title: template ? tr('{0} (Custom)', template.title) : '',
      description: template ? template.summary : '',
      category: template ? Development.normalizeCategory(template.type) : 'Onboarding',
      department: 'All Departments',
      skillName: '',
      look: cleanLook(template?.look),
      durationMin: template && template.durationMin ? template.durationMin : Math.max(5, clonedBlocks.length * 3),
      dueDate: '',
      status: 'draft',
      assignedTo: state.employees.map(e => e.id),
      updatedAt: Store.shiftDate(0),
      modules: clonedModules || undefined,
      blocks: clonedBlocks
    });
    state.ui.builderDraft = draft;
    state.ui.builderModuleId = draft.modules[0] ? draft.modules[0].id : null;
    state.ui.trainingMode = 'builder';
    state.ui.builderPreview = false;
    state.ui.previewProgress = emptyPreviewProgress();
    state.route = 'training';
    state.modal = null;
    Store.save();
    render();
  }

  // Draft builders shared by the click handlers and browser-history restoration.
  function makeTrainingDraft(trn) {
    return Development.normalizeDraft(JSON.parse(JSON.stringify(trn)));
  }

  function makeTemplateDraft(tpl) {
    return Development.normalizeDraft({
      _templateId: tpl.id,
      title: tpl.title,
      description: tpl.summary || '',
      category: Development.normalizeCategory(tpl.type),
      industry: Development.normalizeIndustry(tpl.industry),
      durationMin: tpl.durationMin || 5,
      look: cleanLook(tpl.look),
      modules: Development.cloneTemplateModules(tpl),
      blocks: []
    });
  }

  // Opens an existing training module in the builder.
  function openTrainingInBuilder(trn) {
    const state = Store.getState();
    state.ui.builderDraft = makeTrainingDraft(trn);
    state.ui.builderModuleId = state.ui.builderDraft.modules[0] ? state.ui.builderDraft.modules[0].id : null;
    state.ui.trainingMode = 'builder';
    state.ui.builderPreview = false;
    state.ui.previewProgress = emptyPreviewProgress();
    state.route = 'training';
    state.modal = null;
    Store.save();
    render();
  }

  function startEditTemplate(tpl) {
    const state = Store.getState();
    state.ui.builderDraft = makeTemplateDraft(tpl);
    state.ui.builderModuleId = state.ui.builderDraft.modules[0] ? state.ui.builderDraft.modules[0].id : null;
    state.ui.trainingMode = 'builder';
    state.ui.builderPreview = false;
    state.ui.previewProgress = emptyPreviewProgress();
    state.route = 'training';
    state.modal = null;
    Store.save();
    render();
  }

  function mediaStillUploading() {
    if (!uploadsRunning()) return false;
    showToast(tr('A file is still uploading. Save again when it has finished.'));
    return true;
  }

  async function addBlockMedia(fileInput) {
    const state = Store.getState();
    const file = fileInput.files && fileInput.files[0];
    const draft = state.ui.builderDraft;
    const findBlock = () => draft && draft.blocks.find(b => b.id === fileInput.dataset.mediaUpload);
    if (!file || !findBlock()) return;
    const media = await uploadMedia(findBlock(), file, state.cloud.orgId);
    const blk = findBlock(); // the block may have been deleted during the upload
    if (!media || !blk) return;
    blk.media = media;
    Store.save();
    refreshUploader(blk, state.cloud.orgId);
  }

  function saveBuilderTemplate() {
    const state = Store.getState();
    const draft = state.ui.builderDraft;
    if (!draft || !draft._templateId || mediaStillUploading()) return;
    if (!draft.title.trim()) {
      showToast(tr('Please enter a template title before saving.'));
      return;
    }
    const idx = state.templates.findIndex(t => t.id === draft._templateId);
    if (idx < 0) {
      showToast(tr('That template no longer exists.'));
      return;
    }
    const groupedModules = Development.draftModulesWithBlocks(draft);
    const patch = {
      title: draft.title.trim(),
      summary: draft.description || '',
      type: Development.normalizeCategory(draft.category),
      industry: Development.normalizeIndustry(draft.industry),
      durationMin: Math.max(1, Number(draft.durationMin) || 5),
      look: cleanLook(draft.look),
      modules: JSON.parse(JSON.stringify(groupedModules)),
      blocks: JSON.parse(JSON.stringify(groupedModules.flatMap(m => m.blocks)))
    };
    const applyLocal = () => {
      state.templates[idx] = { ...state.templates[idx], ...patch };
      state.ui.trainingMode = 'library';
      state.ui.builderDraft = null;
      state.ui.builderPreview = false;
      state.route = 'templates';
      state.modal = null;
    };
    if (state.cloudMode) {
      runCloudAction(async () => {
        await updateTemplate(state, draft._templateId, patch);
        applyLocal();
        return tr('Template updated. Future assignments will use the new version.');
      });
      return;
    }
    applyLocal();
    Store.save();
    showToast(tr('Template updated. Future assignments will use the new version.'));
  }

  function saveBuilderTraining(publish) {
    const state = Store.getState();
    const draft = state.ui.builderDraft;
    if (!draft || mediaStillUploading()) return;
    if (!draft.title.trim()) {
      showToast(tr('Please enter a module title before saving.'));
      return;
    }
    const steps = Development.orderedBlocks(draft);
    const problem = publish && (emptyStep(steps, Development.typeName) || trainingProblem(steps));
    if (problem) {
      showToast(problem);
      return;
    }

    const category = Development.normalizeCategory(draft.category);
    const finalModule = {
      ...JSON.parse(JSON.stringify(draft)),
      routed: ROUTED,
      title: draft.title.trim(),
      category,
      skillName: (draft.skillName || '').trim() || category,
      durationMin: Math.max(1, Number(draft.durationMin) || Math.max(4, draft.blocks.length * 3)),
      dueDate: draft.dueDate || null,
      status: publish ? 'published' : 'draft',
      updatedAt: Store.shiftDate(0)
    };
    delete finalModule._templateId;
    let groupedModules = Development.draftModulesWithBlocks(draft);
    if (publish) groupedModules = groupedModules.map(m => ({ ...m, blocks: m.blocks.map(Development.titled) }));
    finalModule.modules = groupedModules;
    finalModule.blocks = groupedModules.flatMap(m => m.blocks);

    const existingIdx = state.trainings.findIndex(t => t.id === finalModule.id);
    const isNew = existingIdx < 0;
    const applyLocal = () => {
      if (existingIdx >= 0) state.trainings[existingIdx] = finalModule;
      else state.trainings.unshift(finalModule);
      state.ui.trainingMode = 'library';
      state.ui.builderDraft = null;
      state.ui.builderPreview = false;
    };

    if (state.cloudMode) {
      runCloudAction(async () => {
        await saveTraining(state, finalModule, { isNew });
        if (publish) {
          await safeNotify(state, {
            category: 'Training',
            title: `New training published: ${finalModule.title}`,
            detail: `Assigned to ${finalModule.assignedTo.length} employee(s)${finalModule.dueDate ? ` · due ${Store.formatShortDate(finalModule.dueDate, 'en-US')}` : ''}.`,
            route: 'training',
            targetId: finalModule.id,
            audience: 'all'
          });
          const words = blocks => (blocks || []).map(blk => [blk.title, blk.body, blk.question, blk.explanation, ...(blk.items || []), ...(blk.options || [])].join('\n')).join('\n');
          const earlier = state.trainings[existingIdx];
          await notifyMentions(state, words(finalModule.blocks), {
            before: earlier && earlier.status === 'published' ? words(earlier.blocks) : '', detail: finalModule.title, route: 'training', targetId: finalModule.id,
            canSee: person => finalModule.assignedTo.includes(person.id) || finalModule.assignedTo.includes('all')
          });
        }
        applyLocal();
        return publish ? tr('Training module published and assigned to selected employees!') : tr('Training module saved as draft.');
      });
      return;
    }

    applyLocal();
    if (publish) {
      Store.addNotification({
        category: 'Training',
        title: `New training published: ${finalModule.title}`,
        detail: `Assigned to ${finalModule.assignedTo.length} employee(s)${finalModule.dueDate ? ` · due ${Store.formatShortDate(finalModule.dueDate, 'en-US')}` : ''}.`,
        route: 'training',
        targetId: finalModule.id,
        audience: 'all'
      });
    }
    Store.save();
    showToast(publish ? tr('Training module published and assigned to selected employees!') : tr('Training module saved as draft.'));
  }

  function exportReportCsv(state) {
    const data = Monitor.getReportRows(state);
    const csvEscape = val => `"${String(val).replace(/"/g, '""')}"`;
    const lines = [
      data.headers.map(csvEscape).join(','),
      ...data.rows.map(r => r.map(csvEscape).join(','))
    ];
    const blob = new Blob(['\uFEFF', lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `worksemble-${state.ui.reportType || 'report'}-${Store.shiftDate(0)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(tr('CSV report exported.'));
  }

  /* ------------------------------------------------------------------ */
  /* Profile editor                                                      */
  /* ------------------------------------------------------------------ */

  function setProfilePhoto(photoURL) {
    const input = document.getElementById('prof-photo');
    const preview = document.getElementById('prof-photo-preview');
    if (!input || !preview) return;
    input.value = photoURL;
    preview.innerHTML = UI.avatar({ ...Store.getState().adminProfile, photoURL }, 72);
    document.querySelector('[data-action="profile-photo-remove"]').hidden = !photoURL;
  }

  async function chooseProfilePhoto(fileInput) {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    const form = fileInput.closest('form');
    try {
      const photoURL = await photoToDataUrl(file);
      showProfileErrors(form, {});
      setProfilePhoto(photoURL);
    } catch (err) {
      showProfileErrors(form, { photoURL: err.message });
    }
  }

  // Errors are drawn in place: a full re-render would discard everything typed so far.
  function showProfileErrors(form, errors, message = '') {
    form.querySelectorAll('.form-error').forEach(el => el.remove());
    form.querySelectorAll('[aria-invalid]').forEach(el => el.removeAttribute('aria-invalid'));
    const add = (parent, text) => {
      const el = document.createElement('div');
      el.className = 'form-error';
      el.setAttribute('role', 'alert');
      el.textContent = text;
      parent.append(el);
    };
    let first = null;
    Object.entries(errors).forEach(([name, text]) => {
      const control = form.elements.namedItem(name);
      if (!control || !control.closest) return;
      control.setAttribute('aria-invalid', 'true');
      add(control.closest('.field-block') || form, text);
      first = first || control.closest('.field-block');
    });
    const summary = message || (first ? tr('Check the highlighted fields. Nothing has been saved yet.') : '');
    if (summary) add(form.querySelector('.profile-save-bar'), summary);
    if (first) first.scrollIntoView({ block: 'center' });
  }

  async function submitProfile(state, form, fd) {
    if (form.dataset.busy) return;
    const profile = state.cloud.profile;
    const empId = state.cloud.membership && state.cloud.membership.employeeId;
    const value = name => String(fd.get(name) || '').trim();

    const knownSkills = [...(empId ? Store.getMemberSkills(empId) : []), ...(profile.skills || [])];
    const levelOf = name => {
      const hit = knownSkills.find(s => s && s.name && s.name.toLowerCase() === name.toLowerCase());
      return (hit && Number(hit.level)) || 50;
    };
    const customNationality = value('nationality') === '__other__';
    const { patch, errors } = buildProfilePatch({
      ...Object.fromEntries([
        'firstName', 'lastName', 'username', 'birthDate', 'photoURL', 'gender', 'city', 'professionalTitle',
        'professionalField', 'field', 'educationLevel', 'school', 'degree', 'fieldOfStudy', 'specialization', 'studyStart', 'studyEnd'
      ].map(name => [name, value(name)])),
      nationality: customNationality ? value('nationalityOther') : value('nationality'),
      skills: fd.getAll('skills').map(name => ({ name: String(name), level: levelOf(String(name)) })),
      certifications: value('certifications').split('\n'),
      interests: value('interests').split(',')
    });
    if (customNationality && !patch.nationality) errors.nationalityOther = tr('Enter your nationality or choose one from the list.');
    showProfileErrors(form, errors);
    if (Object.keys(errors).length) return;

    const button = form.querySelector('.profile-save-bar button[type="submit"]');
    form.dataset.busy = '1';
    button.disabled = true;
    try {
      const department = value('department');
      const { directorySynced } = await saveUserProfile(state, patch, { department });
      Object.assign(profile, patch);
      const ownEmp = (state.employees || []).find(e => e.id === empId);
      if (ownEmp) Object.assign(ownEmp, { skills: patch.skills, certifications: patch.certifications, photoURL: patch.photoURL });
      state.adminProfile.photoURL = patch.photoURL;
      if (state.cloud.membership.role !== 'employee' && directorySynced) {
        const name = patch.displayName;
        const initials = name.split(/\s+/).slice(0, 2).map(part => part[0].toUpperCase()).join('');
        [ownEmp, state.adminProfile].filter(Boolean).forEach(person => {
          Object.assign(person, { name, initials }, department ? { department } : {});
        });
      }
      showToast(directorySynced ? tr('Profile saved.') : tr('Profile saved, but your team directory entry could not be updated.'));
      if (Store.getState().route !== 'profile') return;
      document.getElementById('profile-details-form')?.scrollIntoView({ block: 'start' });
    } catch (err) {
      console.error('[Worksemble] Profile save failed:', err);
      if (err.code === 'username-taken') showProfileErrors(form, { username: err.message });
      else showProfileErrors(form, {}, tr('Your changes were not saved. {0}', describeCloudError(err)));
    } finally {
      delete form.dataset.busy;
      button.disabled = false;
    }
  }

  function openSkillEditor(picker) {
    if (!picker) return;
    const add = picker.querySelector('[data-action="skill-add-open"]');
    const editor = picker.querySelector('.skill-pill-editor');
    const input = picker.querySelector('[data-skill-input]');
    if (add) add.hidden = true;
    if (editor) editor.hidden = false;
    if (input) input.focus();
  }

  function closeSkillEditor(picker) {
    if (!picker) return;
    const add = picker.querySelector('[data-action="skill-add-open"]');
    const editor = picker.querySelector('.skill-pill-editor');
    const input = picker.querySelector('[data-skill-input]');
    if (editor) editor.hidden = true;
    if (input) input.value = '';
    if (add) add.hidden = false;
  }

  function commitSkillEditor(picker) {
    if (!picker) return;
    const input = picker.querySelector('[data-skill-input]');
    if (!input) return;
    const raw = String(input.value || '').trim().slice(0, 60);
    if (!raw) { input.focus(); return; }
    const pills = Array.from(picker.querySelectorAll('label.skill-pill'));
    const existing = pills.find(l => {
      const span = l.querySelector('span');
      return span && span.textContent.trim().toLowerCase() === raw.toLowerCase();
    });
    if (existing) {
      const box = existing.querySelector('input[type="checkbox"]');
      if (box) box.checked = true;
    } else {
      const label = document.createElement('label');
      label.className = 'skill-pill';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.name = 'skills';
      box.value = raw;
      box.checked = true;
      const span = document.createElement('span');
      span.textContent = raw;
      label.append(box, span);
      const add = picker.querySelector('[data-action="skill-add-open"]');
      picker.insertBefore(label, add || null);
    }
    closeSkillEditor(picker);
  }

  /* ------------------------------------------------------------------ */
  /* Resizable sidebar (drag handle, keyboard, double-click reset)       */
  /* ------------------------------------------------------------------ */

  function applySidebarWidth(width) {
    const clamped = Math.min(420, Math.max(190, Math.round(Number(width) || 264)));
    const shell = appEl.querySelector('.app-shell');
    if (shell) shell.style.setProperty('--sidebar-width', `${clamped}px`);
    const handle = appEl.querySelector('.sidebar-resize-handle');
    if (handle) handle.setAttribute('aria-valuenow', String(clamped));
    return clamped;
  }

  appEl.addEventListener('pointerdown', e => {
    if (appMode !== 'app') return;
    const handle = e.target.closest && e.target.closest('.sidebar-resize-handle');
    if (!handle || window.innerWidth <= 1080) return;
    const prefs = UI.sidebarPrefsState();
    if (prefs.collapsed) return;
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = prefs.width;
    let latest = startWidth;
    document.body.classList.add('sidebar-resizing');
    try { if (handle.setPointerCapture) handle.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events */ }

    const onMove = ev => {
      if (ev.pointerId !== undefined && e.pointerId !== undefined && ev.pointerId !== e.pointerId) return;
      latest = applySidebarWidth(startWidth + (ev.clientX - startX));
    };
    const finish = ev => {
      if (ev && ev.pointerId !== undefined && e.pointerId !== undefined && ev.pointerId !== e.pointerId) return;
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', finish);
      document.removeEventListener('pointercancel', finish);
      document.body.classList.remove('sidebar-resizing');
      const saved = UI.setSidebarWidth(latest);
      applySidebarWidth(saved);
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', finish);
    document.addEventListener('pointercancel', finish);
  });

  appEl.addEventListener('dblclick', e => {
    if (appMode !== 'app') return;
    const handle = e.target.closest && e.target.closest('.sidebar-resize-handle');
    if (!handle) return;
    applySidebarWidth(UI.resetSidebarWidth());
  });

  appEl.addEventListener('keydown', e => {
    if (appMode !== 'app') return;
    const handle = e.target.closest && e.target.closest('.sidebar-resize-handle');
    if (!handle || window.innerWidth <= 1080) return;
    const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    const prefs = UI.sidebarPrefsState();
    const step = e.shiftKey ? 32 : 16;
    let next = prefs.width;
    if (e.key === 'ArrowLeft') next -= step;
    else if (e.key === 'ArrowRight') next += step;
    else if (e.key === 'Home') next = 190;
    else if (e.key === 'End') next = 420;
    applySidebarWidth(UI.setSidebarWidth(next));
  });

  // Global Click Delegation
  appEl.addEventListener('click', e => {
    if (appMode !== 'app') return;
    const state = Store.getState();

    if (e.target.id === 'modal-backdrop') {
      state.modal = null;
      state.mobileMoreOpen = false;
      render();
      return;
    }

    const routeBtn = e.target.closest('[data-route]');
    if (routeBtn) {
      navigate(routeBtn.dataset.route);
      return;
    }

    const actEl = e.target.closest('[data-action]');
    if (!actEl) return;
    const action = actEl.dataset.action;

    switch (action) {
      case 'open-sidebar':
        state.sidebarOpen = true;
        render();
        break;
      case 'close-sidebar':
        state.sidebarOpen = false;
        render();
        break;
      case 'toggle-sidebar-collapse':
        UI.toggleSidebarCollapsed();
        state.sidebarOpen = false;
        render();
        break;
      case 'open-mobile-more':
        state.mobileMoreOpen = true;
        render();
        break;
      case 'close-modal':
        state.modal = null;
        state.mobileMoreOpen = false;
        render();
        break;
      case 'skill-add-open': {
        openSkillEditor(actEl.closest('[data-skill-picker]'));
        break;
      }
      case 'skill-add-confirm': {
        commitSkillEditor(actEl.closest('[data-skill-picker]'));
        break;
      }
      case 'skill-add-cancel': {
        closeSkillEditor(actEl.closest('[data-skill-picker]'));
        break;
      }
      case 'toggle-group': {
        const gid = actEl.dataset.group;
        state.collapsedGroups[gid] = !state.collapsedGroups[gid];
        Store.save();
        render();
        break;
      }
      case 'switch-role': {
        if (state.cloudMode) {
          showToast(tr('Role switching is disabled in live mode.'));
          break;
        }
        const nextRole = actEl.dataset.role;
        state.role = nextRole;
        state.sidebarOpen = false;
        state.mobileMoreOpen = false;
        state.modal = null;
        if (nextRole === 'employee') {
          state.route = 'employee_hub';
          state.ui.trainingMode = 'library';
        } else if (['employee_hub', 'admin_home'].includes(state.route)) {
          state.route = 'admin_home';
        }
        Store.save();
        showToast(nextRole === 'employee' ? tr('Switched to Employee Experience.') : tr('Switched to Admin Experience.'));
        break;
      }
      case 'toggle-theme':
        state.theme = state.theme === 'dark' ? 'light' : 'dark';
        Store.save();
        render();
        break;
      case 'open-search':
        if (state.cloudMode) break; // Global search reads demo data only.
        state.globalSearch = '';
        state.modal = { type: 'search' };
        render();
        setTimeout(() => document.getElementById('global-search-input')?.focus(), 20);
        break;
      case 'sign-out':
        handleSignOut();
        break;
      case 'refresh-workspace':
        handleRefreshWorkspace();
        break;
      case 'resend-verification':
        handleResendVerification();
        break;
      case 'send-password-reset':
        handleSendPasswordReset();
        break;
      case 'dismiss-verification':
        state.ui.verificationBannerDismissed = true;
        render();
        break;
      case 'complete-profile':
        navigate('profile');
        requestAnimationFrame(() => document.getElementById('profile-details-form')?.scrollIntoView({ block: 'start' }));
        break;
      case 'dismiss-profile-banner':
        CloudPages.dismissProfileBanner(state);
        render();
        break;
      case 'profile-photo-remove':
        setProfilePhoto('');
        break;

      // Development: Training Builder & Player
      case 'filter-trainings':
        state.ui.trainingFilter = actEl.dataset.filter;
        render();
        break;
      case 'new-training-blank':
        startNewTrainingDraft(null);
        break;
      case 'edit-training': {
        const trn = state.trainings.find(t => t.id === actEl.dataset.id);
        if (trn) openTrainingInBuilder(trn);
        break;
      }
      case 'edit-template': {
        const tpl = state.templates.find(t => t.id === actEl.dataset.id);
        if (tpl) startEditTemplate(tpl);
        break;
      }
      case 'delete-template': {
        const tpl = state.templates.find(t => t.id === actEl.dataset.id);
        if (!tpl) break;
        if (!confirm(tr('Delete template "{0}"? Trainings already created from it are not affected.', tpl.title))) break;
        if (state.cloudMode) {
          runCloudAction(async () => {
            await deleteTemplate(state, tpl.id);
            state.templates = state.templates.filter(t => t.id !== tpl.id);
            if (state.ui.previewTemplateId === tpl.id) state.ui.previewTemplateId = null;
            return tr('Template deleted.');
          });
          break;
        }
        state.templates = state.templates.filter(t => t.id !== tpl.id);
        if (state.ui.previewTemplateId === tpl.id) state.ui.previewTemplateId = null;
        Store.save();
        showToast(tr('Template deleted.'));
        break;
      }
      case 'delete-training': {
        const trn = state.trainings.find(t => t.id === actEl.dataset.id);
        if (!trn) break;
        if (state.cloudMode && !isOrgAdmin(state)) {
          showToast(tr('Only workspace owners and admins can delete training modules.'));
          break;
        }
        if (!confirm(tr('Delete training module "{0}"? Completion records for this module will no longer be shown.', trn.title))) break;
        if (state.cloudMode) {
          runCloudAction(async () => {
            await deleteTraining(state, trn.id);
            state.trainings = state.trainings.filter(t => t.id !== trn.id);
            Object.values(state.trainingProgress).forEach(byTrn => { delete byTrn[trn.id]; });
            return tr('Training module deleted.');
          });
          break;
        }
        state.trainings = state.trainings.filter(t => t.id !== trn.id);
        Object.values(state.trainingProgress).forEach(byTrn => { delete byTrn[trn.id]; });
        Store.save();
        showToast(tr('Training module deleted.'));
        break;
      }
      case 'save-builder-template':
        saveBuilderTemplate();
        break;
      case 'exit-builder':
        state.ui.trainingMode = 'library';
        state.ui.builderDraft = null;
        state.ui.builderPreview = false;
        state.route = 'training';
        render();
        break;
      case 'toggle-builder-preview':
        state.ui.builderPreview = !state.ui.builderPreview;
        resetPlayer(state);
        state.ui.previewProgress = emptyPreviewProgress();
        render();
        break;
      case 'builder-look': {
        const draft = state.ui.builderDraft;
        if (!draft) break;
        const { look: key, value } = actEl.dataset;
        draft.look = { ...cleanLook(draft.look), [key]: value };
        Store.save();
        render();
        if (key === 'motion') playMotion(appEl.querySelector('[data-look-sample]'), value);
        appEl.querySelector(`[data-look="${key}"][data-value="${value}"]`)?.focus({ preventScroll: true });
        break;
      }
      case 'builder-add-block':
        if (state.ui.builderDraft) {
          const draft = state.ui.builderDraft;
          const moduleId = state.ui.builderModuleId || (draft.modules[0] && draft.modules[0].id);
          const blk = Development.createDefaultBlock(actEl.dataset.type);
          if (moduleId) blk.moduleId = moduleId;
          draft.blocks.push(blk);
          Store.save();
          render();
          document.getElementById(`block-${blk.id}`)?.scrollIntoView({ block: 'center' });
        }
        break;
      case 'builder-move-block': {
        const draft = state.ui.builderDraft;
        const idx = Number(actEl.dataset.idx);
        if (draft?.blocks[idx]) {
          draft.blocks = moveStep(draft.blocks, idx, Number(actEl.dataset.dir));
          Store.save();
          render();
        }
        break;
      }
      case 'builder-select-module':
        state.ui.builderModuleId = actEl.dataset.id;
        render();
        break;
      case 'builder-add-module': {
        const draft = state.ui.builderDraft;
        if (!draft) break;
        draft.modules = Array.isArray(draft.modules) ? draft.modules : [];
        const mod = {
          id: Store.uid('mod'),
          title: tr('Module {0}', draft.modules.length + 1),
          description: '',
          category: draft.category || 'Onboarding',
          order: draft.modules.length
        };
        draft.modules.push(mod);
        state.ui.builderModuleId = mod.id;
        Store.save();
        render();
        break;
      }
      case 'builder-move-module': {
        const draft = state.ui.builderDraft;
        if (!draft) break;
        const idx = draft.modules.findIndex(m => m.id === actEl.dataset.id);
        const target = idx + Number(actEl.dataset.dir);
        if (idx >= 0 && target >= 0 && target < draft.modules.length) {
          const [mod] = draft.modules.splice(idx, 1);
          draft.modules.splice(target, 0, mod);
          draft.modules.forEach((m, i) => { m.order = i; });
          Store.save();
          render();
        }
        break;
      }
      case 'builder-delete-module': {
        const draft = state.ui.builderDraft;
        if (!draft) break;
        const id = actEl.dataset.id;
        if (draft.modules.length <= 1) {
          showToast(tr('A training needs at least one module.'));
          break;
        }
        if (draft.blocks.some(blk => blk.moduleId === id)) {
          showToast(tr('Move or delete this module’s blocks first.'));
          break;
        }
        const mod = draft.modules.find(m => m.id === id) || {};
        if (!confirm(tr('Delete module "{0}"?', mod.title || tr('this module')))) break;
        draft.modules = draft.modules.filter(m => m.id !== id);
        draft.modules.forEach((m, i) => { m.order = i; });
        state.ui.builderModuleId = draft.modules[0].id;
        Store.save();
        render();
        break;
      }
      case 'builder-remove-media': {
        const blk = state.ui.builderDraft?.blocks.find(b => b.id === actEl.dataset.id);
        if (blk) {
          delete blk.media;
          Store.save();
          refreshUploader(blk, state.cloud.orgId);
        }
        break;
      }
      case 'builder-dup-block': {
        const draft = state.ui.builderDraft;
        const idx = Number(actEl.dataset.idx);
        if (draft?.blocks[idx]) {
          draft.blocks = duplicateStep(draft.blocks, idx, () => Store.uid('blk'));
          Store.save();
          render();
        }
        break;
      }
      case 'builder-del-block': {
        const draft = state.ui.builderDraft;
        const idx = Number(actEl.dataset.idx);
        if (draft?.blocks[idx]) {
          const count = draft.blocks.filter((_, i) => isInside(draft.blocks, i, idx)).length;
          if (count && !confirm(tr('Delete “{0}” together with the steps in its options ({1})?', draft.blocks[idx].title || '', count))) break;
          draft.blocks = removeStep(draft.blocks, idx);
          Store.save();
          render();
        }
        break;
      }
      case 'builder-if-back': {
        const blk = state.ui.builderDraft?.blocks[Number(actEl.dataset.idx)];
        if (!blk) break;
        if (blk.once) delete blk.once;
        else blk.once = true;
        Store.save();
        break;
      }
      case 'builder-show-block': {
        const blk = state.ui.builderDraft?.blocks.find(b => b.id === actEl.dataset.id);
        if (!blk) break;
        if (blk.moduleId) state.ui.builderModuleId = blk.moduleId;
        render();
        document.getElementById(`block-${blk.id}`)?.scrollIntoView({ block: 'center' });
        break;
      }
      case 'builder-multi-correct': {
        const blk = state.ui.builderDraft?.blocks[Number(actEl.dataset.idx)];
        if (blk) {
          const opt = Number(actEl.dataset.opt);
          blk.correct = (blk.correct || []).filter(i => i !== opt).concat(actEl.checked ? opt : []).sort((a, b) => a - b);
          Store.save();
        }
        break;
      }
      case 'builder-add-row':
      case 'builder-remove-row': {
        const blk = state.ui.builderDraft?.blocks[Number(actEl.dataset.idx)];
        if (!blk) break;
        const row = Number(actEl.dataset.row);
        if (action === 'builder-remove-row') {
          if (blk.type === 'match') blk.pairs.splice(row, 1);
          else {
            const draft = state.ui.builderDraft;
            const idx = Number(actEl.dataset.idx);
            const count = draft.blocks.filter((_, i) => isInside(draft.blocks, i, idx, row)).length;
            if (count && !confirm(tr('Remove the option “{0}” together with its steps ({1})?', blk.options[row] || '', count))) break;
            draft.blocks = dropOption(draft.blocks, idx, row);
          }
        } else if (blk.type === 'match') blk.pairs.push({ left: '', right: '' });
        else blk.options.push('');
        Store.save();
        render();
        break;
      }
      case 'builder-quiz-correct': {
        const idx = Number(actEl.dataset.idx);
        const opt = Number(actEl.dataset.opt);
        if (state.ui.builderDraft?.blocks[idx]) {
          state.ui.builderDraft.blocks[idx].correctIndex = opt;
          Store.save();
        }
        break;
      }
      case 'builder-toggle-assignee': {
        const eid = actEl.dataset.id;
        const list = state.ui.builderDraft?.assignedTo;
        if (list) {
          const pos = list.indexOf(eid);
          if (pos >= 0) list.splice(pos, 1);
          else list.push(eid);
          Store.save();
          render();
        }
        break;
      }
      case 'save-builder-draft':
        saveBuilderTraining(false);
        break;
      case 'publish-builder-training':
        saveBuilderTraining(true);
        break;
      case 'save-builder-as-template': {
        const d = state.ui.builderDraft;
        if (!d) break;
        const modules = copyModules(Development.draftModulesWithBlocks(d), () => Store.uid('blk'));
        const tplPayload = {
          title: d.title || tr('Custom Template'),
          industry: 'Cross-Industry',
          type: Development.normalizeCategory(d.category),
          durationMin: Math.max(1, Number(d.durationMin) || 5),
          look: cleanLook(d.look),
          summary: d.description || tr('Saved from Training Modular Builder.'),
          modules,
          blocks: modules.flatMap(m => m.blocks)
        };
        if (state.cloudMode) {
          runCloudAction(async () => {
            const saved = await createTemplate(state, tplPayload);
            state.templates.unshift(saved);
            return tr('Saved as a reusable template in Development → Templates!');
          });
          break;
        }
        state.templates.unshift({ id: Store.uid('tpl'), ...tplPayload });
        Store.save();
        showToast(tr('Saved as a reusable template in Development → Templates!'));
        break;
      }
      case 'quick-publish-training': {
        const trn = state.trainings.find(t => t.id === actEl.dataset.id);
        if (!trn) break;
        const problem = emptyStep(trn.blocks, Development.typeName) || trainingProblem(trn.blocks);
        if (problem) {
          showToast(problem);
          break;
        }
        if (state.cloudMode) {
          runCloudAction(async () => {
            await publishTraining(state, trn);
            trn.status = 'published';
            trn.routed = ROUTED;
            trn.updatedAt = Store.shiftDate(0);
            await safeNotify(state, {
              category: 'Training',
              title: `Published: ${trn.title}`,
              detail: `Available to ${trn.assignedTo.length} assigned team members.`,
              route: 'training',
              targetId: trn.id,
              audience: 'all'
            });
            return tr('Training module published!');
          });
          break;
        }
        trn.status = 'published';
        Store.addNotification({
          category: 'Training',
          title: `Published: ${trn.title}`,
          detail: `Available to ${trn.assignedTo.length} assigned team members.`,
          route: 'training',
          targetId: trn.id,
          audience: 'all'
        });
        Store.save();
        showToast(tr('Training module published!'));
        break;
      }
      case 'start-training': {
        const trn = state.trainings.find(t => t.id === actEl.dataset.id);
        if (!trn) break;
        const isPreview = actEl.dataset.preview === '1' || state.role !== 'employee';
        if (!isPreview && trn.status !== 'published') {
          showToast(tr('This module is still a draft and is not yet open to employees.'));
          break;
        }
        if (!isPreview && !trn.assignedTo.includes(state.activeEmployeeId)) {
          showToast(tr('This module is not assigned to the active employee. Use Preview Player to review it.'));
          break;
        }
        state.ui.playerOrigin = state.route;
        state.ui.playerPreview = isPreview;
        resetPlayer(state);
        state.ui.playerZoom = 1;
        state.route = 'training';
        state.ui.trainingMode = 'player';
        state.ui.playingTrainingId = trn.id;
        state.modal = null;
        if (isPreview) {
          state.ui.previewProgress = emptyPreviewProgress();
        } else {
          const rec = Store.ensureProgress(state.activeEmployeeId, trn.id);
          const firstStart = !rec.startedAt;
          if (firstStart) rec.startedAt = Store.shiftDate(0);
          if (state.cloudMode) {
            if (!rec.completed) {
              saveProgressDraft(state, trn.id, state.activeEmployeeId, rec)
                .catch(err => console.warn('[Worksemble] Could not save training draft:', err));
              if (firstStart) {
                safeLog(state, { empId: state.activeEmployeeId, type: 'training', text: `Started training “${trn.title}”` });
              }
            }
          } else {
            if (firstStart) {
              Store.addActivity({ empId: state.activeEmployeeId, type: 'training', text: `Started training “${trn.title}”` });
            }
            Store.save();
          }
        }
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        break;
      }
      case 'exit-player': {
        flushDraftSave(state);
        const origin = state.ui.playerOrigin || 'training';
        state.ui.trainingMode = 'library';
        state.ui.playingTrainingId = null;
        state.ui.playerPreview = false;
        state.ui.playerOrigin = null;
        resetPlayer(state);
        state.route = ['growth', 'employee_hub', 'training'].includes(origin) ? origin : 'training';
        render();
        break;
      }
      case 'player-pick-quiz': {
        const trn = Development.playingTraining(state);
        if (!trn) break;
        const blockId = actEl.dataset.block;
        const opt = Number(actEl.dataset.opt);
        inPlayer(state, () => {
          setAnswer(state, trn, blockId, playerRec(state, trn).quizDraft?.[blockId] === opt ? undefined : opt);
          render();
        });
        break;
      }
      case 'player-choose':
        inPlayer(state, () => chooseOption(state, actEl.dataset.block, Number(actEl.dataset.opt)));
        break;
      case 'player-back-to-choice':
        inPlayer(state, () => backToChoice(state));
        break;
      case 'player-exercise':
        inPlayer(state, () => runExercise(state, { ...actEl.dataset }));
        break;
      case 'player-goto':
        inPlayer(state, () => {
          state.ui.playerHub = null;
          state.ui.playerHistory = (actEl.dataset.before || '').split(',').filter(Boolean).map(Number);
          state.ui.playerIndex = Number(actEl.dataset.index) || 0;
          render();
        });
        break;
      case 'player-next':
        playerNext(state);
        break;
      case 'player-prev':
        playerPrev(state);
        break;
      case 'player-restart':
        resetPlayer(state);
        state.ui.previewProgress = emptyPreviewProgress();
        render();
        break;
      case 'player-zoom': {
        const dir = Number(actEl.dataset.dir) || 0;
        const current = Number(state.ui.playerZoom) || 1;
        state.ui.playerZoom = Math.round(Math.min(1.35, Math.max(0.85, current + dir * 0.1)) * 100) / 100;
        render();
        break;
      }
      case 'complete-training': {
        const trn = state.trainings.find(t => t.id === actEl.dataset.id);
        if (!trn) break;
        if (state.ui.playerPreview) {
          showToast(tr('Preview Mode does not record completion. Open the module from My Training as an employee to complete it for real.'));
          break;
        }
        if (state.cloudMode) {
          const empId = myEmployeeId();
          if (!empId) {
            showToast(tr('Your account is not linked to an employee record yet.'));
            break;
          }
          if (trn.status !== 'published') {
            showToast(tr('This module is still a draft and cannot be completed.'));
            break;
          }
          const rec = Store.getProgressRecord(empId, trn.id);
          if (rec.completed) {
            showToast(tr('This module is already completed.'));
            break;
          }
          const missing = Development.getMissingRequirements(trn, rec);
          if (missing.length) {
            showToast(tr('Still needed: {0}{1}.', missing[0], missing.length > 1 ? ` ${tr('(+{0} more)', missing.length - 1)}` : ''));
            break;
          }
          clearTimeout(draftSaveTimer);
          draftSaveTimer = null;
          runCloudAction(async () => {
            // Everything was answered correctly, so this is what the security rules expect. It leaves out answers
            // to steps that were removed later, and different spellings of a typed answer.
            await completeTrainingProgress(state, trn.id, empId, {
              ...completion(Development.rulesBlocks(state, trn), rec, trn.routed !== false),
              startedAt: rec.startedAt || Store.shiftDate(0)
            });
            const local = Store.ensureProgress(empId, trn.id);
            const done = finishedTraining(state, trn, rec);
            local.completed = true;
            local.score = 100;
            local.completedAt = Store.shiftDate(0);
            const skillName = String(trn.skillName || trn.category || '').trim();
            if (skillName && state.cloud && state.cloud.profile) {
              const current = Array.isArray(state.cloud.profile.skills) ? state.cloud.profile.skills : [];
              const nextSkills = current.map(s => ({ ...s }));
              const hit = nextSkills.find(s => String(s.name || '').toLowerCase() === skillName.toLowerCase());
              if (hit) {
                if (Number(hit.level) < 80) hit.level = 80;
              } else {
                nextSkills.push({ name: skillName, level: 80 });
              }
              await saveUserProfile(state, { skills: nextSkills });
              state.cloud.profile.skills = nextSkills;
              const ownEmp = (state.employees || []).find(e => e.id === empId);
              if (ownEmp) ownEmp.skills = nextSkills;
            }
            safeLog(state, { empId, type: 'training', text: `Completed training “${trn.title}”` });
            state.ui.trainingMode = 'library';
            state.ui.playingTrainingId = null;
            state.ui.playerOrigin = null;
            state.modal = done;
            celebrate(trn);
            return tr('Training completed and saved to your record.');
          });
          break;
        }
        const res = Development.completeTraining(state, trn);
        if (!res.ok) {
          showToast(res.message);
          break;
        }
        state.modal = finishedTraining(state, trn, playerRec(state, trn));
        celebrate(trn);
        state.ui.trainingMode = 'library';
        state.ui.playingTrainingId = null;
        state.ui.playerOrigin = null;
        Store.save();
        render();
        showToast(res.message);
        break;
      }

      // Templates
      case 'filter-templates':
        state.ui.templateFilter = actEl.dataset.industry;
        render();
        break;
      case 'preview-template':
        state.modal = { type: 'preview_template', id: actEl.dataset.id };
        render();
        break;
      case 'duplicate-template': {
        const tpl = state.templates.find(t => t.id === actEl.dataset.id);
        if (tpl) startNewTrainingDraft(tpl);
        break;
      }
      case 'open-assign-template':
        state.modal = { type: 'assign_template', id: actEl.dataset.id };
        render();
        break;

      // Growth
      case 'select-growth-emp':
        state.ui.selectedGrowthEmpId = actEl.dataset.id;
        render();
        break;
      case 'open-growth-for-emp':
        state.ui.selectedGrowthEmpId = actEl.dataset.id;
        state.modal = null;
        navigate('growth');
        break;
      case 'open-add-goal':
        state.modal = { type: 'add_goal', empId: actEl.dataset.emp };
        render();
        break;
      case 'open-add-feedback':
        state.modal = { type: 'add_feedback', empId: actEl.dataset.emp };
        render();
        break;
      case 'toggle-goal-status': {
        const empId = actEl.dataset.emp;
        const rec = state.growthRecords[empId];
        const g = rec?.goals.find(x => x.id === actEl.dataset.goal);
        if (!g) break;
        const completing = g.status !== 'Completed';
        if (state.cloudMode) {
          runCloudAction(async () => {
            if (completing) {
              g.status = 'Completed';
              g.completedAt = Store.shiftDate(0);
              grantGoalSkills(rec, g);
            } else {
              g.status = 'In Progress';
              delete g.completedAt;
            }
            await saveGrowth(state, empId, rec);
            if (completing) {
              await safeLog(state, { empId, type: 'goal', text: `Development goal marked complete: “${g.title}”` });
            }
            return tr('Goal status updated.');
          });
          break;
        }
        if (g.status === 'Completed') {
          g.status = 'In Progress';
          delete g.completedAt;
        } else {
          g.status = 'Completed';
          g.completedAt = Store.shiftDate(0);
          grantGoalSkills(rec, g);
          Store.addActivity({ empId: actEl.dataset.emp, type: 'goal', text: `Development goal marked complete: “${g.title}”` });
        }
        Store.save();
        render();
        break;
      }

      // Team Organizer
      case 'filter-personnel-dept':
        state.ui.personnelDept = actEl.dataset.dept;
        render();
        break;
      case 'select-members-tab':
        state.ui.membersTab = actEl.dataset.tab;
        render();
        break;
      case 'open-create-department':
        state.modal = { type: 'create_department' };
        render();
        break;
      case 'manage-department':
        state.modal = { type: 'manage_department', name: actEl.dataset.name };
        render();
        break;
      case 'delete-department': {
        const name = actEl.dataset.name;
        const id = actEl.dataset.id;
        if (!confirm(tr('Delete department "{0}"?', name))) break;
        if (state.cloudMode) {
          runCloudAction(async () => {
            const remaining = await deleteDepartment(state, { id, name });
            state.departments = (state.departments || []).filter(d => d.name !== name);
            state.organization.departments = remaining;
            return tr('Department deleted.');
          });
          break;
        }
        state.organization.departments = state.organization.departments.filter(d => d !== name);
        Store.save();
        showToast(tr('Department deleted.'));
        break;
      }
      case 'open-create-group':
        state.modal = { type: 'create_group' };
        render();
        break;
      case 'manage-group':
        state.modal = { type: 'create_group', id: actEl.dataset.id };
        render();
        break;
      case 'delete-group': {
        const id = actEl.dataset.id;
        const name = actEl.dataset.name;
        if (!confirm(tr('Delete group "{0}"?', name))) break;
        if (state.cloudMode) {
          runCloudAction(async () => {
            await deleteGroup(state, id);
            state.groups = (state.groups || []).filter(g => g.id !== id);
            return tr('Group deleted.');
          });
          break;
        }
        state.groups = (state.groups || []).filter(g => g.id !== id);
        Store.save();
        showToast(tr('Group deleted.'));
        break;
      }
      case 'open-create-project':
        state.modal = { type: 'project' };
        render();
        break;
      case 'manage-project':
        state.modal = { type: 'project', id: actEl.dataset.id };
        render();
        break;
      case 'delete-project': {
        const id = actEl.dataset.id;
        const name = actEl.dataset.name;
        if (!confirm(tr('Delete project "{0}"?', name))) break;
        if (state.cloudMode) {
          runCloudAction(async () => {
            await deleteProject(state, id);
            state.projects = (state.projects || []).filter(p => p.id !== id);
            return tr('Project deleted.');
          });
          break;
        }
        state.projects = (state.projects || []).filter(p => p.id !== id);
        Store.save();
        showToast(tr('Project deleted.'));
        break;
      }
      case 'open-workspaces':
      case 'switch-workspace':
      case 'open-access':
      case 'open-join-request':
      case 'copy-invite':
      case 'create-invite':
      case 'cancel-invite':
      case 'remove-access':
      case 'decline-request':
      case 'cancel-join-request':
        if (state.cloudMode) joiningAction(action, actEl, joiningTools(state));
        break;
      case 'open-add-person':
        state.modal = { type: 'add_person' };
        render();
        break;
      case 'open-person-profile':
        state.modal = { type: 'person_profile', id: actEl.dataset.id };
        render();
        break;
      case 'preview-as-employee':
        if (state.cloudMode) {
          showToast(tr('Previewing as an employee is only available in the demo workspace.'));
          break;
        }
        state.activeEmployeeId = actEl.dataset.id;
        state.role = 'employee';
        state.route = 'employee_hub';
        state.modal = null;
        Store.save();
        showToast(tr('Now viewing as {0}.', Store.getActiveEmployee().name));
        break;
      case 'select-channel':
        state.ui.selectedChannelId = actEl.dataset.id;
        state.ui.chatReplyTo = null;
        state.ui.chatSearch = '';
        render();
        break;
      case 'chat-reply':
        state.ui.chatReplyTo = actEl.dataset.id;
        render();
        break;
      case 'chat-cancel-reply':
        state.ui.chatReplyTo = null;
        render();
        break;
      case 'pin-message': {
        const channelId = state.ui.selectedChannelId || (state.channels[0] && state.channels[0].id);
        const messageId = actEl.dataset.id;
        const pinned = actEl.dataset.pinned !== '1';
        if (!channelId) break;
        if (state.cloudMode) {
          runCloudAction(async () => {
            const next = await pinMessage(state, channelId, messageId, pinned);
            const ch = state.channels.find(c => c.id === channelId);
            if (ch) ch.pinnedMessageIds = next;
            return pinned ? tr('Message pinned.') : tr('Message unpinned.');
          });
          break;
        }
        const ch = state.channels.find(c => c.id === channelId);
        if (ch) {
          const current = ch.pinnedMessageIds || [];
          ch.pinnedMessageIds = pinned ? [...new Set([...current, messageId])] : current.filter(id => id !== messageId);
        }
        Store.save();
        render();
        break;
      }
      case 'delete-message': {
        const channelId = actEl.dataset.channel;
        const messageId = actEl.dataset.id;
        if (!confirm(tr('Delete this message?'))) break;
        if (state.cloudMode) {
          runCloudAction(async () => {
            await deleteMessage(state, channelId, messageId);
            state.messages = state.messages.filter(m => m.id !== messageId);
            return tr('Message deleted.');
          });
          break;
        }
        state.messages = state.messages.filter(m => m.id !== messageId);
        Store.save();
        showToast(tr('Message deleted.'));
        break;
      }
      case 'open-new-channel':
        state.modal = { type: 'new_channel' };
        render();
        break;
      case 'toggle-chat-attachment':
        state.ui.chatDraftAttachment = 'Shift_Reference_Sheet.pdf';
        render();
        break;
      case 'clear-chat-attachment':
        state.ui.chatDraftAttachment = null;
        render();
        break;
      case 'select-space':
        state.ui.selectedSpaceId = actEl.dataset.id;
        state.ui.spaceFolderId = null;
        render();
        break;
      case 'open-folder':
        state.ui.spaceFolderId = actEl.dataset.id || null;
        render();
        break;
      case 'open-create-folder':
        state.modal = { type: 'create_folder', spaceId: actEl.dataset.space, parentId: actEl.dataset.parent || '' };
        render();
        break;
      case 'delete-folder': {
        const id = actEl.dataset.id;
        const spaceId = actEl.dataset.space;
        const name = actEl.dataset.name;
        const hasChildren = (state.spaceFolders || []).some(f => f.parentId === id)
          || (state.spaceDocs || []).some(d => d.folderId === id);
        if (hasChildren) {
          showToast(tr('Move this folder’s contents first.'));
          break;
        }
        if (!confirm(tr('Delete folder "{0}"?', name))) break;
        if (state.cloudMode) {
          runCloudAction(async () => {
            await deleteSpaceFolder(state, spaceId, id);
            state.spaceFolders = (state.spaceFolders || []).filter(f => f.id !== id);
            if (state.ui.spaceFolderId === id) state.ui.spaceFolderId = null;
            return tr('Folder deleted.');
          });
          break;
        }
        state.spaceFolders = (state.spaceFolders || []).filter(f => f.id !== id);
        if (state.ui.spaceFolderId === id) state.ui.spaceFolderId = null;
        Store.save();
        showToast(tr('Folder deleted.'));
        break;
      }
      case 'open-add-announcement':
        state.modal = { type: 'add_announcement', spaceId: actEl.dataset.space };
        render();
        break;
      case 'open-add-space-doc':
        state.modal = { type: 'add_space_doc', spaceId: actEl.dataset.space, folderId: actEl.dataset.folder || '' };
        render();
        break;
      case 'open-create-space':
        state.modal = { type: 'create_space' };
        render();
        break;
      case 'open-add-space-note':
        state.modal = { type: 'add_space_note', spaceId: actEl.dataset.space };
        render();
        break;
      case 'preview-space-doc':
        state.modal = { type: 'preview_space_doc', id: actEl.dataset.id };
        render();
        break;

      // Schedule
      case 'cal-view':
        state.ui.calendarView = actEl.dataset.view;
        render();
        break;
      case 'cal-today':
        state.ui.calendarCursor = Store.shiftDate(0);
        render();
        break;
      case 'cal-nav': {
        const dir = Number(actEl.dataset.dir);
        const v = state.ui.calendarView || 'month';
        const cur = state.ui.calendarCursor || Store.shiftDate(0);
        state.ui.calendarCursor = v === 'month'
          ? Schedule.shiftMonth(cur, dir)
          : Schedule.shiftCursor(cur, dir * (v === 'week' ? 7 : 1));
        render();
        break;
      }
      case 'cal-filter':
        state.ui.calendarFilter = actEl.dataset.type;
        render();
        break;
      case 'cal-toggle-mine':
        state.ui.calendarOnlyMine = state.ui.calendarOnlyMine === false ? true : false;
        render();
        break;
      case 'edit-event':
        state.modal = { type: 'create_event', id: actEl.dataset.id };
        render();
        break;
      case 'create-meeting-link': {
        const field = document.getElementById('event-link');
        if (field.value.trim() && !confirm(tr('Replace the link that is there now?'))) break;
        field.value = newMeetingLink();
        field.select();
        break;
      }
      case 'copy-text':
        navigator.clipboard.writeText(actEl.dataset.text || '').then(
          () => showToast(tr('Copied.')),
          () => showToast(tr('Copying is blocked by the browser. Select the link and copy it yourself.')));
        break;
      case 'open-location':
        state.modal = { type: 'location', id: actEl.dataset.id || '' };
        render();
        break;
      case 'delete-location': {
        const saved = state.organization.locations || [];
        const place = saved.find(other => other.id === actEl.dataset.id);
        if (!place || !confirm(tr('Delete the location “{0}”? Events that use it keep it.', place.name))) break;
        runCloudAction(async () => {
          await storeLocations(state, saved.filter(other => other !== place));
          return tr('Location deleted.');
        });
        break;
      }
      case 'edit-department':
        state.modal = { type: 'create_department', name: actEl.dataset.name };
        render();
        break;
      case 'open-create-event':
        state.modal = { type: 'create_event' };
        render();
        break;
      case 'open-event-detail':
        state.modal = { type: 'event_detail', id: actEl.dataset.id };
        render();
        break;
      case 'delete-event': {
        const ev = state.events.find(x => x.id === actEl.dataset.id);
        if (!ev) break;
        if (state.cloudMode) {
          if (!isOrgAdmin(state)) {
            showToast(tr('Only workspace owners and admins can delete events.'));
            break;
          }
          runCloudAction(async () => {
            await deleteEvent(state, ev.id);
            state.events = state.events.filter(x => x.id !== ev.id);
            state.modal = null;
            return tr('Event removed from calendar.');
          });
          break;
        }
        state.events = state.events.filter(ev => ev.id !== actEl.dataset.id);
        state.modal = null;
        Store.save();
        showToast(tr('Event removed from calendar.'));
        break;
      }
      case 'open-create-task':
        state.modal = { type: 'create_task' };
        render();
        break;
      case 'advance-task': {
        const t = state.tasks.find(x => x.id === actEl.dataset.id);
        if (!t) break;
        const nextStatus = actEl.dataset.next;
        if (state.cloudMode) {
          runCloudAction(async () => {
            const prev = t.status;
            const res = await advanceTask(state, t.id, nextStatus);
            t.status = res.status;
            t.completedAt = res.completedAt;
            if (res.status === 'done' && prev !== 'done') {
              safeLog(state, { empId: t.assigneeId, type: 'task', text: `Completed task “${t.title}”` });
            }
            return tr('Task moved to {0}.', res.status === 'done' ? tr('Completed') : res.status === 'in_progress' ? tr('In Progress') : tr('To Do'));
          });
          break;
        }
        const prev = t.status;
        t.status = nextStatus;
        if (t.status === 'done' && prev !== 'done') {
          t.completedAt = Store.shiftDate(0);
          Store.addActivity({ empId: t.assigneeId, type: 'task', text: `Completed task “${t.title}”` });
        } else if (prev === 'done' && t.status !== 'done') {
          t.completedAt = null;
        }
        Store.save();
        render();
        showToast(tr('Task moved to {0}.', t.status === 'done' ? tr('Completed') : t.status === 'in_progress' ? tr('In Progress') : tr('To Do')));
        break;
      }

      // Monitor & Account
      case 'toggle-kpi': {
        const key = actEl.dataset.key;
        if (state.cloudMode && !isOrgAdmin(state)) {
          showToast(tr('Only workspace owners and admins can change KPI widgets.'));
          break;
        }
        const prevValue = !!state.kpiConfig[key];
        state.kpiConfig[key] = !prevValue;
        Store.save();
        render();
        if (state.cloudMode) {
          saveOrgSettings(state, { kpiConfig: state.kpiConfig, notifPrefs: state.notifPrefs }).catch(err => {
            state.kpiConfig[key] = prevValue;
            render();
            showToast(describeCloudError(err));
          });
        }
        break;
      }
      case 'export-report-csv':
        exportReportCsv(state);
        break;
      case 'print-report':
        window.print();
        break;
      case 'filter-notifs':
        state.ui.notifFilter = actEl.dataset.filter;
        render();
        break;
      case 'mark-notif-read': {
        const n = state.notifications.find(x => x.id === actEl.dataset.id);
        if (!n) break;
        n.read = true;
        Store.save();
        render();
        if (state.cloudMode) {
          markNotificationRead(state, n.id).catch(err => console.warn('[Worksemble] Could not mark notification read:', err));
        }
        break;
      }
      case 'mark-all-read': {
        const unreadIds = state.notifications.filter(n => !n.read).map(n => n.id);
        state.notifications.forEach(n => { n.read = true; });
        Store.save();
        if (state.cloudMode) {
          markAllNotificationsRead(state, unreadIds)
            .then(() => showToast(tr('All notifications marked as read.')))
            .catch(err => showToast(describeCloudError(err)));
        } else {
          showToast(tr('All notifications marked as read.'));
        }
        break;
      }
      case 'open-notif-target': {
        const n = state.notifications.find(x => x.id === actEl.dataset.id);
        if (n) n.read = true;
        Store.save();
        if (state.cloudMode && n) {
          markNotificationRead(state, n.id).catch(err => console.warn('[Worksemble] Could not mark notification read:', err));
        }
        navigate(actEl.dataset.route || 'notifications');
        break;
      }
      case 'select-settings-tab':
        state.ui.settingsTab = actEl.dataset.tab;
        render();
        break;
      case 'reset-demo-data':
        if (state.cloudMode) break;
        if (confirm(tr('Reset all Worksemble demo data back to initial defaults?'))) {
          Store.reset();
          showToast(tr('Demo workspace restored to initial defaults.'));
        }
        break;
    }
  });

  // Live Input Delegation (preserves focus!)
  appEl.addEventListener('input', e => {
    if (appMode !== 'app') return;
    const state = Store.getState();
    const el = e.target;

    if (el.id === 'personnel-search') {
      state.ui.personnelQuery = el.value;
      const pos = el.selectionStart;
      render();
      const ref = document.getElementById('personnel-search');
      if (ref) { ref.focus(); ref.setSelectionRange(pos, pos); }
      return;
    }

    if (el.dataset.chatSearch !== undefined) {
      state.ui.chatSearch = el.value;
      const pos = el.selectionStart;
      render();
      const ref = document.querySelector('[data-chat-search]');
      if (ref) { ref.focus(); ref.setSelectionRange(pos, pos); }
      return;
    }

    if (el.id === 'global-search-input') {
      state.globalSearch = el.value;
      const pos = el.selectionStart;
      render();
      const ref = document.getElementById('global-search-input');
      if (ref) { ref.focus(); ref.setSelectionRange(pos, pos); }
      return;
    }

    if (el.dataset.moduleId && el.dataset.moduleMeta && state.ui.builderDraft) {
      const mod = (state.ui.builderDraft.modules || []).find(m => m.id === el.dataset.moduleId);
      if (mod) mod[el.dataset.moduleMeta] = el.value;
      Store.save();
      return;
    }

    // Builder inline edits (no re-render needed to preserve typing focus!)
    if (el.dataset.builderMeta && state.ui.builderDraft) {
      state.ui.builderDraft[el.dataset.builderMeta] = el.value;
      Store.save();
      return;
    }

    if (el.dataset.exerciseText) {
      const trn = Development.playingTraining(state);
      if (!trn) return;
      const attempt = (state.ui.playerAttempts || {})[el.dataset.exerciseText];
      const wasChecked = attempt && (attempt.checked || attempt.hint);
      if (attempt) Object.assign(attempt, { checked: false, hint: false });
      setAnswer(state, trn, el.dataset.exerciseText, el.value || undefined);
      if (wasChecked) {
        const caret = el.selectionStart;
        render();
        const input = appEl.querySelector(`[data-exercise-text="${el.dataset.exerciseText}"]`);
        input?.focus({ preventScroll: true });
        input?.setSelectionRange(caret, caret);
      }
      return;
    }

    if (el.dataset.blockIdx !== undefined && state.ui.builderDraft) {
      const blk = state.ui.builderDraft.blocks[Number(el.dataset.blockIdx)];
      if (!blk) return;
      if (el.dataset.blockField === 'itemsText') {
        blk.items = el.value.split('\n').map(s => s.trim()).filter(Boolean);
      } else if (el.dataset.blockField === 'answersText') {
        blk.answers = el.value.split('\n').map(s => s.trim()).filter(Boolean);
      } else if (el.dataset.pair !== undefined) {
        blk.pairs[Number(el.dataset.pair)][el.dataset.side] = el.value;
      } else if (el.dataset.blockOpt !== undefined) {
        blk.options = blk.options || ['', '', ''];
        blk.options[Number(el.dataset.blockOpt)] = el.value;
      } else if (el.dataset.blockField) {
        blk[el.dataset.blockField] = el.value;
      }
      Store.save();
      if (el.dataset.blockField === 'title' || el.dataset.blockOpt !== undefined) {
        clearTimeout(pathNamesTimer);
        pathNamesTimer = setTimeout(() => {
          const draft = Store.getState().ui.builderDraft;
          if (!draft) return;
          refreshPaths(appEl, Development.orderedBlocks(draft));
          if (window.Worksemble.Widgets) window.Worksemble.Widgets.enhance(appEl);
        }, 300);
      }
    }
  });

  // Change Delegation
  appEl.addEventListener('change', e => {
    if (appMode !== 'app') return;
    const state = Store.getState();
    const el = e.target;

    if (el.id === 'employee-demo-picker') {
      state.activeEmployeeId = el.value;
      Store.save();
      render();
      return;
    }

    if (el.id === 'prof-photo-file') {
      chooseProfilePhoto(el);
      return;
    }
    if (el.dataset.mediaUpload) {
      addBlockMedia(el);
      return;
    }
    if (el.id === 'prof-nationality') {
      const wrap = document.getElementById('prof-nationality-other-wrap');
      if (wrap) wrap.style.display = el.value === '__other__' ? '' : 'none';
      if (el.value === '__other__') {
        const other = document.getElementById('prof-nationality-other');
        if (other && !other.value) other.focus();
      }
      return;
    }

    if (el.dataset.reportFilter) {
      state.ui[el.dataset.reportFilter] = el.value;
      render();
      return;
    }

    if (el.dataset.lookSwitch && state.ui.builderDraft) {
      state.ui.builderDraft.look = { ...cleanLook(state.ui.builderDraft.look), [el.dataset.lookSwitch]: el.checked };
      Store.save();
      return;
    }

    if (el.dataset.action === 'player-toggle-check') {
      const trn = Development.playingTraining(state);
      if (!trn) return;
      inPlayer(state, () => {
        const rec = previewing(state) ? playerRec(state, trn) : Store.ensureProgress(state.activeEmployeeId, trn.id);
        if (el.checked) rec.checkedBlocks[el.dataset.key] = true;
        else delete rec.checkedBlocks[el.dataset.key];
        if (!previewing(state)) {
          Store.save();
          scheduleDraftSave(state, trn.id);
        }
        render();
      });
      return;
    }

    if (el.dataset.pathBlock && state.ui.builderDraft) {
      const blk = state.ui.builderDraft.blocks.find(b => b.id === el.dataset.pathBlock);
      if (!blk) return;
      const key = el.dataset.pathKey;
      const place = key === 'next' ? blk : (blk.branches = blk.branches || {});
      if (el.value) place[key] = el.value;
      else delete place[key];
      Store.save();
      render();
      appEl.querySelector(`[data-path-block="${blk.id}"][data-path-key="${key}"]`)?.closest('.path-row').querySelector('button')?.focus({ preventScroll: true });
      return;
    }

    if ((el.dataset.placeBlock || el.dataset.action === 'builder-add-inside') && state.ui.builderDraft) {
      const draft = state.ui.builderDraft;
      let blk = draft.blocks.find(b => b.id === el.dataset.placeBlock);
      if (!blk) {
        if (!el.value) return;
        blk = Development.createDefaultBlock(el.value);
        blk.within = { choice: el.dataset.id, option: Number(el.dataset.option) };
        draft.blocks.push(blk);
      } else if (el.value) {
        const [choice, option] = el.value.split(':');
        blk.within = { choice, option: Number(option) };
      } else delete blk.within;
      draft.blocks = arrange(draft.blocks);
      Store.save();
      render();
      const card = document.getElementById(`block-${blk.id}`);
      card?.scrollIntoView({ block: 'nearest' });
      card?.querySelector('[data-block-field=title]')?.focus({ preventScroll: true });
      return;
    }

    if (el.dataset.action === 'change-access-role') {
      joiningAction('change-access-role', el, joiningTools(state));
      return;
    }

    if (el.dataset.action === 'builder-assign-group') {
      const draft = state.ui.builderDraft;
      const val = el.value;
      if (!draft || !val) return;
      const inGroup = emp => {
        if (val === 'all') return true;
        if (val.startsWith('dept:')) return emp.department === val.slice(5);
        if (val.startsWith('team:')) return emp.team === val.slice(5);
        return false;
      };
      if (val === 'all') {
        draft.assignedTo = state.employees.map(e => e.id);
      } else if (val === 'clear') {
        draft.assignedTo = [];
      } else {
        const ids = state.employees.filter(inGroup).map(e => e.id);
        draft.assignedTo = Array.from(new Set([...draft.assignedTo, ...ids]));
      }
      Store.save();
      render();
      return;
    }

    if (el.dataset.action === 'toggle-notif-pref') {
      if (state.cloudMode && !isOrgAdmin(state)) {
        el.checked = !el.checked;
        showToast(tr('Only workspace owners and admins can change notification preferences.'));
        return;
      }
      state.notifPrefs[el.dataset.key] = el.checked;
      Store.save();
      if (state.cloudMode) {
        saveOrgSettings(state, { kpiConfig: state.kpiConfig, notifPrefs: state.notifPrefs })
          .then(() => showToast(tr('Notification preference updated.')))
          .catch(err => {
            state.notifPrefs[el.dataset.key] = !el.checked;
            el.checked = !el.checked;
            showToast(describeCloudError(err));
          });
      } else {
        showToast(tr('Notification preference updated.'));
      }
      return;
    }

    if (el.dataset.action === 'change-language') {
      const unsaved = state.ui.builderDraft || uploadsRunning();
      if (unsaved && !confirm(tr('Changing the language reloads the page. Unsaved training changes will be lost. Continue?'))) {
        render();
        return;
      }
      setLanguage(el.value);
    }
  });

  // Submit Delegation
  appEl.addEventListener('submit', e => {
    if (appMode !== 'app') return;
    e.preventDefault();
    const state = Store.getState();
    const f = e.target;
    const fd = new FormData(f);
    const val = k => String(fd.get(k) || '').trim();

    if (f.id === 'join-request-form' || f.id === 'join-workspace-form') {
      joiningForm(f, joiningTools(state));
      return;
    }

    if (f.id === 'modal-add-person-form') {
      const name = val('name');
      if (!name) return;
      if (state.cloudMode) {
        if (!isOrgAdmin(state)) {
          showToast(tr('Only workspace owners and admins can add employees.'));
          return;
        }
        const input = {
          name,
          title: val('title'),
          department: val('department'),
          team: val('team'),
          roleLevel: val('roleLevel'),
          email: val('email')
        };
        runCloudAction(async () => {
          const res = await createEmployee(state, input);
          state.employees.push(res.employee);
          state.growthRecords[res.employee.id] = res.growth;
          state.activityLog.unshift({
            id: res.activity.id,
            empId: res.activity.empId,
            type: res.activity.type,
            text: res.activity.text,
            date: res.activity.date
          });
          state.modal = { type: 'access', id: res.employee.id }; // next: invite the real person
          return tr('{0} added to Members & Growth.', name);
        });
        return;
      }
      const parts = name.split(/\s+/);
      const initials = parts.slice(0, 2).map(p => p[0].toUpperCase()).join('');
      const newId = Store.uid('emp');
      state.employees.push({
        id: newId,
        name,
        initials,
        avatarTone: 'blue',
        title: val('title'),
        department: val('department'),
        team: val('team'),
        email: val('email'),
        phone: '+1 (555) 234-8900',
        location: val('team'),
        roleLevel: val('roleLevel'),
        status: 'Onboarding',
        joined: Store.shiftDate(0)
      });
      state.growthRecords[newId] = {
        skills: [{ name: 'Core Onboarding', level: 20 }],
        goals: [{ id: Store.uid('g'), title: tr('Complete Workplace Orientation'), status: 'In Progress', due: Store.shiftDate(7) }],
        milestones: ['Joined Organization'],
        feedback: [],
        adminCompensationNote: 'New hire initial record (Admin-only)'
      };
      state.modal = null;
      Store.save();
      showToast(tr('{0} added to Members & Growth.', name));
      return;
    }

    if (f.id === 'modal-assign-template-form') {
      const tpl = state.templates.find(t => t.id === val('templateId'));
      const assignees = fd.getAll('assignees');
      if (!tpl) return;
      const category = Development.normalizeCategory(tpl.type);
      const modules = Development.cloneTemplateModules(tpl);
      const newTrn = {
        id: Store.uid('trn'),
        title: val('title') || tpl.title,
        description: tpl.summary,
        category,
        skillName: category,
        department: val('department') || 'All Departments',
        durationMin: tpl.durationMin,
        look: cleanLook(tpl.look),
        dueDate: val('dueDate') || null,
        status: 'published',
        assignedTo: assignees.length ? assignees : state.employees.map(e => e.id),
        updatedAt: Store.shiftDate(0),
        modules,
        blocks: modules.flatMap(m => m.blocks)
      };
      if (state.cloudMode) {
        runCloudAction(async () => {
          await saveTraining(state, newTrn, { isNew: true });
          await safeNotify(state, {
            category: 'Training',
            title: `New training assigned: ${newTrn.title}`,
            detail: `Assigned to ${newTrn.assignedTo.length} team member(s) from template.`,
            route: 'training',
            targetId: newTrn.id,
            audience: 'all'
          });
          state.trainings.unshift(newTrn);
          state.modal = null;
          return tr('"{0}" published & assigned!', newTrn.title);
        });
        return;
      }
      state.trainings.unshift(newTrn);
      Store.addNotification({
        category: 'Training',
        title: `New training assigned: ${newTrn.title}`,
        detail: `Assigned to ${newTrn.assignedTo.length} team member(s) from template.`,
        route: 'training',
        targetId: newTrn.id,
        audience: 'all'
      });
      state.modal = null;
      Store.save();
      showToast(tr('"{0}" published & assigned!', newTrn.title));
      return;
    }

    if (f.id === 'modal-add-goal-form') {
      const empId = val('empId');
      const title = val('title');
      if (!title) return;
      const fieldValue = val('field') === 'Custom' ? val('customField') : val('field');
      const goalSkills = fd.getAll('skills').map(String);
      const goal = {
        id: Store.uid('g'),
        title,
        status: 'In Progress',
        due: val('due'),
        createdAt: Store.shiftDate(0),
        projectId: val('projectId') || null,
        field: fieldValue || '',
        skills: goalSkills
      };
      if (state.cloudMode) {
        runCloudAction(async () => {
          const rec = state.growthRecords[empId] || { skills: [], goals: [], milestones: [], feedback: [], adminCompensationNote: '' };
          rec.goals = [...(rec.goals || []), goal];
          state.growthRecords[empId] = rec;
          await saveGrowth(state, empId, rec);
          await safeLog(state, { empId, type: 'goal', text: `Assigned development goal “${title}”` });
          state.modal = null;
          return tr('Development goal added.');
        });
        return;
      }
      state.growthRecords[empId] = state.growthRecords[empId] || { skills: [], goals: [], milestones: [], feedback: [], adminCompensationNote: '' };
      state.growthRecords[empId].goals.push(goal);
      Store.addActivity({ empId, type: 'goal', text: `Assigned development goal “${title}”` });
      state.modal = null;
      Store.save();
      showToast(tr('Development goal added.'));
      return;
    }

    if (f.id === 'modal-add-feedback-form') {
      const empId = val('empId');
      const note = val('note');
      if (!note) return;
      if (state.cloudMode) {
        runCloudAction(async () => {
          const rec = state.growthRecords[empId] || { skills: [], goals: [], milestones: [], feedback: [], adminCompensationNote: '' };
          rec.feedback = [{ date: Store.shiftDate(0), author: state.adminProfile.name, note }, ...(rec.feedback || [])];
          state.growthRecords[empId] = rec;
          await saveGrowth(state, empId, rec);
          await safeLog(state, { empId, type: 'feedback', text: `Received evaluation feedback from ${state.adminProfile.name}` });
          await safeNotify(state, {
            category: 'Development',
            title: 'New evaluation feedback recorded',
            detail: `${state.adminProfile.name} added coaching feedback to your Growth profile.`,
            route: 'growth',
            targetId: empId,
            audience: 'employee',
            recipientEmployeeId: empId
          });
          state.modal = null;
          return tr('Evaluation feedback saved and shared with the employee.');
        });
        return;
      }
      state.growthRecords[empId] = state.growthRecords[empId] || { skills: [], goals: [], milestones: [], feedback: [], adminCompensationNote: '' };
      state.growthRecords[empId].feedback.unshift({
        date: Store.shiftDate(0),
        author: state.adminProfile.name,
        note
      });
      Store.addActivity({ empId, type: 'feedback', text: `Received evaluation feedback from ${state.adminProfile.name}` });
      Store.addNotification({
        category: 'Development',
        title: 'New evaluation feedback recorded',
        detail: `${state.adminProfile.name} added coaching feedback to your Growth profile.`,
        route: 'growth',
        audience: 'employee'
      });
      state.modal = null;
      Store.save();
      showToast(tr('Evaluation feedback saved and shared with the employee.'));
      return;
    }

    if (f.id === 'modal-new-channel-form') {
      const kind = val('kind');
      const memberIds = fd.getAll('memberIds').map(String);
      if (state.cloudMode) {
        const payload = { kind, name: val('name'), topic: val('topic'), memberEmployeeIds: memberIds };
        if (!payload.name) return;
        runCloudAction(async () => {
          const ch = await createChannel(state, payload);
          state.channels.push(ch);
          state.ui.selectedChannelId = ch.id;
          state.modal = null;
          return tr('Conversation created.');
        });
        return;
      }
      const chId = Store.uid('ch');
      state.channels.push({
        id: chId,
        name: kind === 'Team Channel' ? val('name').toLowerCase().replace(/\s+/g, '-') : val('name'),
        kind,
        topic: val('topic') || 'Team conversation',
        memberEmployeeIds: memberIds,
        members: kind === 'Team Channel' ? ['all'] : memberIds,
        isOrgWide: kind === 'Team Channel',
        pinnedMessageIds: []
      });
      state.ui.selectedChannelId = chId;
      state.modal = null;
      Store.save();
      showToast(tr('Conversation created.'));
      return;
    }

    if (f.id === 'chat-send-form') {
      const text = val('text');
      if (!text) return;
      const replyTo = state.ui.chatReplyTo || null;
      if (state.cloudMode) {
        const attachment = state.ui.chatDraftAttachment || null;
        const channelId = val('channelId');
        runCloudAction(async () => {
          const msg = await sendMessage(state, { channelId, text, attachment, replyTo });
          state.messages.push(msg);
          state.ui.chatDraftAttachment = null;
          state.ui.chatReplyTo = null;
          render();
          await chatMentions(state, channelId, text);
        });
        return;
      }
      const isEmp = state.role === 'employee';
      const sender = isEmp ? Store.getActiveEmployee() : state.adminProfile;
      state.messages.push({
        id: Store.uid('msg'),
        channelId: val('channelId'),
        senderName: sender.name,
        senderRole: isEmp ? sender.roleLevel : 'Admin',
        time: new Date().toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hour12: false }),
        text,
        attachment: state.ui.chatDraftAttachment || null,
        replyTo
      });
      state.ui.chatDraftAttachment = null;
      state.ui.chatReplyTo = null;
      chatMentions(state, val('channelId'), text);
      Store.save();
      render();
      return;
    }

    if (f.id === 'modal-add-announcement-form') {
      const payload = {
        spaceId: val('spaceId'),
        title: val('title'),
        body: val('body'),
        pinned: !!fd.get('pinned'),
        attachments: fd.getAll('attachments').map(String),
        audienceGroupIds: fd.getAll('audienceGroupIds').map(String),
        audienceDepartmentIds: fd.getAll('audienceDepartmentIds').map(String)
      };
      if (state.cloudMode) {
        runCloudAction(async () => {
          const ann = await createAnnouncement(state, payload);
          state.announcements.unshift(ann);
          await safeNotify(state, {
            category: 'Team & Space',
            title: `Announcement: ${ann.title}`,
            detail: 'Posted in Shared Space.',
            route: 'space',
            targetId: ann.spaceId,
            audience: 'all'
          });
          await notifyMentions(state, ann.body, { detail: ann.title, route: 'space', targetId: ann.spaceId, canSee: inSpace(state.spaces.find(space => space.id === ann.spaceId)) });
          state.modal = null;
          return tr('Announcement published to Space!');
        });
        return;
      }
      const ann = {
        id: Store.uid('ann'),
        spaceId: payload.spaceId,
        title: payload.title,
        body: payload.body,
        author: state.adminProfile.name,
        date: Store.shiftDate(0),
        pinned: payload.pinned,
        attachments: payload.attachments,
        audienceGroupIds: payload.audienceGroupIds,
        audienceDepartmentIds: payload.audienceDepartmentIds
      };
      state.announcements.unshift(ann);
      Store.addNotification({
        category: 'Team & Space',
        title: `Announcement: ${ann.title}`,
        detail: 'Posted in Shared Space.',
        route: 'space',
        audience: 'all'
      });
      state.modal = null;
      Store.save();
      showToast(tr('Announcement published to Space!'));
      return;
    }

    if (f.id === 'modal-add-space-doc-form') {
      if (state.cloudMode) {
        runCloudAction(async () => {
          const doc = await createSpaceDoc(state, {
            spaceId: val('spaceId'),
            title: val('title'),
            folder: val('folder'),
            format: val('format'),
            folderId: val('folderId') || null
          });
          state.spaceDocs.unshift(doc);
          state.modal = null;
          return tr('Resource added to Space.');
        });
        return;
      }
      state.spaceDocs.unshift({
        id: Store.uid('doc'),
        spaceId: val('spaceId'),
        folderId: val('folderId') || null,
        folder: val('folder'),
        title: val('title'),
        format: val('format'),
        updated: Store.shiftDate(0)
      });
      state.modal = null;
      Store.save();
      showToast(tr('Resource added to Space.'));
      return;
    }

    if (f.id === 'modal-add-space-note-form') {
      const author = state.role === 'employee' ? Store.getActiveEmployee().name : state.adminProfile.name;
      if (state.cloudMode) {
        runCloudAction(async () => {
          const note = await createSpaceNote(state, {
            spaceId: val('spaceId'),
            title: val('title'),
            body: val('body'),
            author
          });
          state.spaceNotes.unshift(note);
          await notifyMentions(state, note.body, { detail: note.title, route: 'space', targetId: note.spaceId, canSee: inSpace(state.spaces.find(space => space.id === note.spaceId)) });
          state.modal = null;
          return tr('Note posted to Space board.');
        });
        return;
      }
      state.spaceNotes.unshift({
        id: Store.uid('note'),
        spaceId: val('spaceId'),
        title: val('title'),
        body: val('body'),
        author,
        date: Store.shiftDate(0)
      });
      state.modal = null;
      Store.save();
      showToast(tr('Note posted to Space board.'));
      return;
    }

    if (f.id === 'modal-create-department-form') {
      const name = val('name');
      const description = val('description');
      if (!name) return;
      const oldName = f.dataset.name;
      if (oldName) {
        runCloudAction(async () => {
          if (name !== oldName && state.organization.departments.some(d => d !== oldName && d.toLowerCase() === name.toLowerCase())) throw new Error(tr('A department with that name already exists.'));
          const dept = state.cloudMode ? await updateDepartment(state, oldName, { name, description }) : { id: Store.uid('dept'), name, description };
          renameDepartment(state, oldName, dept);
          state.modal = null;
          Store.save();
          return tr('Department saved.');
        });
        return;
      }
      if (state.cloudMode) {
        runCloudAction(async () => {
          const dept = await createDepartment(state, { name, description });
          state.departments = [...(state.departments || []), dept];
          state.organization.departments = [...(state.organization.departments || []), dept.name];
          state.modal = null;
          return tr('Department "{0}" created.', dept.name);
        });
        return;
      }
      if (!state.organization.departments.includes(name)) state.organization.departments.push(name);
      state.modal = null;
      Store.save();
      showToast(tr('Department "{0}" created.', name));
      return;
    }

    if (f.id === 'modal-manage-department-form') {
      const departmentName = val('departmentName');
      const memberIds = fd.getAll('memberIds').map(String);
      if (!departmentName) return;
      if (state.cloudMode) {
        runCloudAction(async () => {
          const changes = await setDepartmentMembers(state, departmentName, memberIds);
          changes.forEach(change => {
            const emp = state.employees.find(e => e.id === change.id);
            if (emp) emp.department = change.department;
          });
          state.modal = null;
          return tr('Department members updated.');
        });
        return;
      }
      const fallback = state.organization.departments.find(d => d !== departmentName) || 'Unassigned';
      state.employees.forEach(emp => {
        if (memberIds.includes(emp.id)) emp.department = departmentName;
        else if (emp.department === departmentName) emp.department = fallback;
      });
      state.modal = null;
      Store.save();
      showToast(tr('Department members updated.'));
      return;
    }

    if (f.id === 'modal-create-group-form') {
      const groupId = val('groupId');
      const input = {
        name: val('name'),
        description: val('description'),
        memberEmployeeIds: fd.getAll('memberIds').map(String)
      };
      if (!input.name) return;
      if (state.cloudMode) {
        runCloudAction(async () => {
          if (groupId) {
            const updated = await updateGroup(state, groupId, input);
            const idx = (state.groups || []).findIndex(g => g.id === groupId);
            if (idx >= 0) state.groups[idx] = { ...state.groups[idx], ...updated };
          } else {
            const created = await createGroup(state, input);
            state.groups = [...(state.groups || []), created];
          }
          state.modal = null;
          return groupId ? tr('Group updated.') : tr('Group "{0}" created.', input.name);
        });
        return;
      }
      if (!state.groups) state.groups = [];
      if (groupId) {
        const idx = state.groups.findIndex(g => g.id === groupId);
        if (idx >= 0) state.groups[idx] = { ...state.groups[idx], ...input };
      } else {
        state.groups.push({ id: Store.uid('grp'), ...input });
      }
      state.modal = null;
      Store.save();
      showToast(groupId ? tr('Group updated.') : tr('Group "{0}" created.', input.name));
      return;
    }

    if (f.id === 'modal-project-form') {
      const projectId = val('projectId');
      const memberEmployeeIds = fd.getAll('memberIds').map(String);
      const memberRoles = {};
      memberEmployeeIds.forEach(id => { memberRoles[id] = val(`role_${id}`) || 'Viewer'; });
      const input = {
        name: val('name'),
        description: val('description'),
        status: val('status'),
        memberEmployeeIds,
        memberRoles
      };
      if (!input.name) return;
      if (state.cloudMode) {
        runCloudAction(async () => {
          if (projectId) {
            const updated = await updateProject(state, projectId, input);
            const idx = (state.projects || []).findIndex(p => p.id === projectId);
            if (idx >= 0) state.projects[idx] = { ...state.projects[idx], ...updated };
          } else {
            const created = await createProject(state, input);
            state.projects = [...(state.projects || []), created];
          }
          state.modal = null;
          return projectId ? tr('Project updated.') : tr('Project "{0}" created.', input.name);
        });
        return;
      }
      if (!state.projects) state.projects = [];
      if (projectId) {
        const idx = state.projects.findIndex(p => p.id === projectId);
        if (idx >= 0) state.projects[idx] = { ...state.projects[idx], ...input };
      } else {
        state.projects.push({ id: Store.uid('prj'), ...input });
      }
      state.modal = null;
      Store.save();
      showToast(projectId ? tr('Project updated.') : tr('Project "{0}" created.', input.name));
      return;
    }

    if (f.id === 'modal-create-folder-form') {
      const spaceId = val('spaceId');
      const parentId = val('parentId') || null;
      const name = val('name');
      if (!name) return;
      if (state.cloudMode) {
        runCloudAction(async () => {
          const folder = await createSpaceFolder(state, { spaceId, name, parentId });
          state.spaceFolders = [...(state.spaceFolders || []), folder];
          state.modal = null;
          return tr('Folder "{0}" created.', folder.name);
        });
        return;
      }
      state.spaceFolders = [...(state.spaceFolders || []), { id: Store.uid('fld'), spaceId, name, parentId }];
      state.modal = null;
      Store.save();
      showToast(tr('Folder "{0}" created.', name));
      return;
    }

    if (f.id === 'modal-create-space-form') {
      const payload = {
        name: val('name'),
        description: val('description'),
        access: val('access'),
        accessValue: val('accessValue')
      };
      if (!payload.name) return;
      if (state.cloudMode) {
        runCloudAction(async () => {
          const sp = await createSpace(state, payload);
          state.spaces.push(sp);
          state.ui.selectedSpaceId = sp.id;
          state.modal = null;
          return tr('Space created.');
        });
        return;
      }
      state.spaces.push({
        id: Store.uid('spc'),
        name: payload.name,
        access: payload.access === 'all' ? 'Public Company' : payload.access === 'leads' ? 'Operations & Leads' : payload.accessValue,
        accessKey: payload.access,
        accessValue: payload.accessValue,
        description: payload.description
      });
      state.modal = null;
      Store.save();
      showToast(tr('Space created.'));
      return;
    }

    if (f.id === 'event-form') {
      submitEvent(state, f);
      return;
    }

    if (f.id === 'location-form') {
      submitLocation(state, f);
      return;
    }

    if (f.id === 'modal-create-task-form') {
      const assigneeId = val('assigneeId');
      if (!assigneeId) {
        showToast(tr('Add a member in Members before assigning tasks.'));
        return;
      }
      const emp = Store.getEmployee(assigneeId);
      const payload = {
        title: val('title'),
        description: val('description'),
        assigneeId,
        priority: val('priority'),
        deadline: val('deadline')
      };
      if (!payload.title) return;
      if (state.cloudMode) {
        runCloudAction(async () => {
          const tsk = await createTask(state, payload);
          state.tasks.unshift(tsk);
          await safeLog(state, { empId: assigneeId, type: 'task', text: `Assigned task “${tsk.title}”` });
          await safeNotify(state, {
            category: 'Tasks',
            title: `Task Assigned: ${tsk.title}`,
            detail: `Assigned to ${emp ? emp.name : 'employee'} · Due ${Store.formatShortDate(tsk.deadline, 'en-US')}.`,
            route: 'workload',
            targetId: tsk.id,
            audience: 'employee',
            recipientEmployeeId: assigneeId
          });
          // The assignee has just been told; other employees cannot open this task.
          const leads = new Set(state.members.filter(member => member.role !== 'employee').map(member => member.employeeId));
          await notifyMentions(state, tsk.description, { detail: tsk.title, route: 'workload', targetId: tsk.id, canSee: person => person.id !== assigneeId && leads.has(person.id) });
          state.modal = null;
          return tr('Task assigned to {0}!', emp ? emp.name : tr('employee'));
        });
        return;
      }
      const tsk = {
        id: Store.uid('tsk'),
        title: payload.title,
        description: payload.description,
        assigneeId,
        team: emp ? emp.team : 'Operations',
        priority: payload.priority,
        status: 'todo',
        deadline: payload.deadline,
        createdAt: Store.shiftDate(0),
        completedAt: null
      };
      state.tasks.unshift(tsk);
      Store.addActivity({ empId: assigneeId, type: 'task', text: `Assigned task “${tsk.title}”` });
      Store.addNotification({
        category: 'Tasks',
        title: `Task Assigned: ${tsk.title}`,
        detail: `Assigned to ${emp ? emp.name : 'employee'} · Due ${Store.formatShortDate(tsk.deadline, 'en-US')}.`,
        route: 'workload',
        targetId: tsk.id,
        audience: 'all'
      });
      state.modal = null;
      Store.save();
      showToast(tr('Task assigned to {0}!', emp ? emp.name : tr('employee')));
      return;
    }

    if (f.id === 'profile-details-form') {
      if (state.cloudMode && state.cloud.profile) submitProfile(state, f, fd);
      return;
    }

    if (f.id === 'settings-phase-form') {
      const months = Math.max(1, Math.min(12, Number(val('phaseMonths')) || 3));
      if (state.cloudMode) {
        if (!isOrgAdmin(state)) {
          showToast(tr('Only workspace owners and admins can change phase length.'));
          return;
        }
        runCloudAction(async () => {
          await saveOrgSettings(state, { kpiConfig: state.kpiConfig, notifPrefs: state.notifPrefs, phaseMonths: months });
          state.organization.phaseMonths = months;
          return tr('Phase length updated.');
        });
        return;
      }
      state.organization.phaseMonths = months;
      Store.save();
      showToast(tr('Phase length updated (demo).'));
      return;
    }

    if (f.id === 'settings-org-form') {
      const patch = { name: val('name'), industry: val('industry'), timezone: val('timezone') };
      if (state.cloudMode) {
        runCloudAction(async () => {
          await updateOrganization(state, patch);
          state.organization.name = patch.name;
          state.organization.industry = patch.industry;
          state.organization.timezone = patch.timezone;
          if (state.cloud && state.cloud.profile) state.cloud.profile.organizationName = patch.name;
          return tr('Workspace settings updated.');
        });
        return;
      }
      state.organization.name = patch.name;
      state.organization.industry = patch.industry;
      state.organization.timezone = patch.timezone;
      Store.save();
      showToast(tr('Organization settings updated.'));
      return;
    }

    if (f.id === 'settings-add-dept-form') {
      const d = val('department');
      if (!d) return;
      if (state.organization.departments.includes(d)) {
        showToast(tr('That department already exists.'));
        return;
      }
      if (state.cloudMode) {
        if (!isOrgAdmin(state)) {
          showToast(tr('Only workspace owners and admins can add departments.'));
          return;
        }
        runCloudAction(async () => {
          const next = [...state.organization.departments, d];
          await updateOrganization(state, { departments: next });
          state.organization.departments = next;
          return tr('Department "{0}" added.', d);
        });
        return;
      }
      state.organization.departments.push(d);
      Store.save();
      showToast(tr('Department "{0}" added.', d));
      return;
    }

    if (f.id === 'settings-add-team-form') {
      const t = val('team');
      if (!t) return;
      if (state.organization.teams.includes(t)) {
        showToast(tr('That team already exists.'));
        return;
      }
      if (state.cloudMode) {
        if (!isOrgAdmin(state)) {
          showToast(tr('Only workspace owners and admins can add teams.'));
          return;
        }
        runCloudAction(async () => {
          const next = [...state.organization.teams, t];
          await updateOrganization(state, { teams: next });
          state.organization.teams = next;
          return tr('Team "{0}" added.', t);
        });
        return;
      }
      state.organization.teams.push(t);
      Store.save();
      showToast(tr('Team "{0}" added.', t));
    }
  });

  window.addEventListener('pagehide', () => flushDraftSave(Store.getState()));
  window.addEventListener('beforeunload', () => flushDraftSave(Store.getState()));

  document.addEventListener('keydown', e => {
    if (appMode !== 'app') return;
    const state = Store.getState();
    const skillInput = e.target && e.target.closest ? e.target.closest('[data-skill-input]') : null;
    if (skillInput) {
      const picker = skillInput.closest('[data-skill-picker]');
      if (e.key === 'Enter') {
        e.preventDefault();
        commitSkillEditor(picker);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        closeSkillEditor(picker);
        return;
      }
    }
    if (e.key === 'Enter' && e.target?.dataset?.exerciseText) {
      e.preventDefault();
      const { exerciseText: block, key } = e.target.dataset;
      inPlayer(state, () => runExercise(state, { block, does: 'check', key }));
      return;
    }
    const typing = e.target?.matches?.('input:not([type=checkbox]), textarea, select');
    const playing = state.ui.trainingMode === 'player' || (state.ui.trainingMode === 'builder' && state.ui.builderPreview);
    if (state.route === 'training' && playing && !typing && !state.modal && !state.mobileMoreOpen) {
      if (e.key === 'ArrowRight') { e.preventDefault(); playerNext(state); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); playerPrev(state); return; }
    }
    if (e.key === 'Escape' && (state.modal || state.sidebarOpen || state.mobileMoreOpen)) {
      state.modal = null;
      state.sidebarOpen = false;
      state.mobileMoreOpen = false;
      render();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (state.cloudMode) return; // Global search reads demo data only.
      state.globalSearch = '';
      state.modal = { type: 'search' };
      render();
      setTimeout(() => document.getElementById('global-search-input')?.focus(), 20);
    }
  });

  /* ------------------------------------------------------------------ */
  /* Boot                                                                */
  /* ------------------------------------------------------------------ */

  const { Catalog } = window.Worksemble;
  provideChoices('skills', () => [...new Set([...Catalog.SKILLS, ...Store.getAllMemberSkills()])]);
  provideChoices('degrees', () => Catalog.DEGREES);
  provideChoices('studies', () => Catalog.FIELDS_OF_STUDY);

  const DEMO_CHOICE_KEY = 'worksemble-demo-chosen';

  function boot() {
    if (!cloudEnabled) {
      // No Firebase env vars: say so instead of silently opening sample data without a login.
      // The local demo workspace stays available as an explicit choice.
      const openDemo = () => {
        try { sessionStorage.setItem(DEMO_CHOICE_KEY, '1'); } catch (e) { /* ignore */ }
        AuthUI.clear();
        appMode = 'app';
        applyInitialHash(Store.getState());
        render();
      };
      let demoChosen = false;
      try { demoChosen = sessionStorage.getItem(DEMO_CHOICE_KEY) === '1'; } catch (e) { /* ignore */ }
      if (demoChosen) {
        openDemo();
        return;
      }
      appMode = 'auth';
      AuthUI.init(appEl, { onOpenDemo: openDemo });
      AuthUI.showUnconfigured();
      return;
    }

    AuthUI.init(appEl, {
      setAuthBusy(busy) {
        authFlowBusy = !!busy;
      },
      onAuthenticated(user) {
        authFlowBusy = false;
        handleAuthenticated(user, { force: true });
      },
      onRetry() {
        const user = firebase.auth && firebase.auth.currentUser;
        if (user) handleAuthenticated(user, { force: true });
        else handleSignedOut();
      },
      onCancelRequest: pending => cancelRequest(firebase.auth.currentUser.uid, pending)
    });
    takeInviteLink();
    // A link opened in this tab while signing in or up.
    window.addEventListener('hashchange', () => {
      if (appMode === 'auth' && takeInviteLink()) handleSignedOut();
    });

    onAuthChange(user => {
      if (authFlowBusy) return; // The sign-up wizard owns the transition and calls onAuthenticated.
      if (!user) {
        handleSignedOut();
        return;
      }
      handleAuthenticated(user);
    });

    // Show a neutral loading screen until Firebase Auth reports the persisted session.
    appMode = 'auth';
    AuthUI.showLoading(tr('Checking your workspace...'));
  }

  boot();
})();
