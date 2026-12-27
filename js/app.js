/* Worksemble Main Application Controller */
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
  deleteEvent,
  createTask,
  advanceTask
} from './cloud/data.js';
import { AuthUI } from './cloud/auth-ui.js';
import { buildProfilePatch } from './cloud/profile-model.ts';
import { photoToDataUrl } from './cloud/photo.ts';
import { hydrateMedia, refreshUploader, resetMedia, uploadMedia, uploadsRunning } from './cloud/media.ts';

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
      return 'Firestore denied access to this workspace. If you just created an account, make sure the latest security rules are deployed, then try again.';
    }
    if (code === 'unavailable' || code === 'firestore/unavailable') {
      return 'Cannot reach Firestore right now. Check your internet connection and try again.';
    }
    if (code.startsWith('auth/')) return friendlyAuthError(err);
    return (err && err.message) ? String(err.message) : 'Unexpected error while loading your workspace.';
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
    AuthUI.showSignin({ notice: wasActive ? 'You have been signed out.' : '' });
  }

  async function handleAuthenticated(user, opts = {}) {
    if (!user) return;
    if (!opts.force && resolvingUid === user.uid) return;
    resolvingUid = user.uid;
    const seq = ++sessionSeq;
    resetMedia();
    hadCloudSession = true;
    appMode = 'resolving';
    AuthUI.showLoading('Loading your workspace...');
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
        render();
        return;
      }
      resolvingUid = null;
      clearUrlHash();
      if (result.status === 'onboarding') {
        appMode = 'onboarding';
        AuthUI.showOnboarding(user, result.userProfile, { profileOnly: Boolean(result.profileOnly) });
        return;
      }
      if (result.status === 'disabled') {
        appMode = 'disabled';
        AuthUI.showDisabled(user);
        return;
      }
      appMode = 'error';
      AuthUI.showError('We couldn\'t open your workspace', 'Your account is signed in, but no workspace could be resolved.');
    } catch (err) {
      if (seq !== sessionSeq) return;
      console.error('[Worksemble] Workspace load failed:', err);
      resolvingUid = null;
      hadCloudSession = true;
      appMode = 'error';
      AuthUI.showError('We couldn\'t load your workspace', describeCloudError(err));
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
        showToast('Workspace data refreshed from Firebase.');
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
      showToast(`Could not refresh workspace: ${describeCloudError(err)}`);
    } finally {
      refreshing = false;
    }
  }

  async function handleResendVerification() {
    const user = firebase.auth && firebase.auth.currentUser;
    if (!user) return;
    try {
      await sendAccountVerification(user);
      showToast('Verification email sent. Check your inbox (and spam folder).');
    } catch (err) {
      const code = String(err && err.code ? err.code : '');
      if (code === 'auth/too-many-requests') showToast('Please wait a moment before requesting another email.');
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
      showToast(`Password reset email sent to ${email}.`);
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

  function playerRec(state, trn) {
    if (state.ui.playerPreview) {
      if (!state.ui.previewProgress) state.ui.previewProgress = { checkedBlocks: {}, quizDraft: {} };
      return state.ui.previewProgress;
    }
    return Store.getProgressRecord(state.activeEmployeeId, trn.id);
  }

  // Advances one slide; a quiz answer with a branch definition jumps to its target block.
  function playerNext(state) {
    const trn = state.trainings.find(t => t.id === state.ui.playingTrainingId);
    if (!trn) return;
    const blocks = trn.blocks || [];
    const index = Math.min(Math.max(0, Number(state.ui.playerIndex) || 0), blocks.length);
    if (index >= blocks.length) return;
    const rec = playerRec(state, trn);
    const blk = blocks[index];
    let target = index + 1;
    if (blk && blk.type === 'quiz' && blk.branches) {
      const picked = rec.quizDraft ? rec.quizDraft[blk.id] : undefined;
      const branchTarget = picked !== undefined ? blk.branches[picked] : undefined;
      if (branchTarget) {
        const found = blocks.findIndex(x => x.id === branchTarget);
        if (found >= 0) target = found;
      }
    }
    state.ui.playerHistory = [...(state.ui.playerHistory || []), index];
    state.ui.playerIndex = target;
    render();
  }

  // Goes back through the actually visited slides (branch jumps included).
  function playerPrev(state) {
    const history = state.ui.playerHistory || [];
    if (history.length) {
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
      AuthUI.showLoading('Signing out...');
      await signOutAccount();
      // onAuthChange(null) switches to the sign-in screen.
    } catch (err) {
      console.error('[Worksemble] Sign-out failed:', err);
      if (Store.getState().cloudMode) {
        appMode = 'app';
        render();
        showToast('Could not sign out. Please try again.');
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
    appEl.innerHTML = `
      <div class="app-shell ${sidebarPrefs.collapsed ? 'sidebar-is-collapsed' : ''}" style="--sidebar-width:${sidebarPrefs.width}px">
        ${UI.renderSidebar(state)}
        <div class="main-area">
          ${UI.renderTopbar(state)}
          <main class="content-wrap">
            ${showVerifyBanner ? CloudPages.verificationBanner(state) : ''}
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
    if (UI.markRequired) UI.markRequired(appEl);
    if (window.Worksemble.Widgets) window.Worksemble.Widgets.enhance(appEl);
    if (state.cloudMode) hydrateMedia(appEl, state.cloud.orgId);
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
      title: template ? `${template.title} (Custom)` : 'New Interactive Training Module',
      description: template ? template.summary : 'Structured operational learning module.',
      category: template ? Development.normalizeCategory(template.type) : 'Onboarding',
      department: 'All Departments',
      skillName: '',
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
    showToast('A file is still uploading. Save again when it has finished.');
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
      showToast('Please enter a template title before saving.');
      return;
    }
    const idx = state.templates.findIndex(t => t.id === draft._templateId);
    if (idx < 0) {
      showToast('That template no longer exists.');
      return;
    }
    const groupedModules = Development.draftModulesWithBlocks(draft);
    const patch = {
      title: draft.title.trim(),
      summary: draft.description || '',
      type: Development.normalizeCategory(draft.category),
      industry: Development.normalizeIndustry(draft.industry),
      durationMin: Math.max(1, Number(draft.durationMin) || 5),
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
        return 'Template updated. Future assignments will use the new version.';
      });
      return;
    }
    applyLocal();
    Store.save();
    showToast('Template updated. Future assignments will use the new version.');
  }

  function saveBuilderTraining(publish) {
    const state = Store.getState();
    const draft = state.ui.builderDraft;
    if (!draft || mediaStillUploading()) return;
    if (!draft.title.trim()) {
      showToast('Please enter a module title before saving.');
      return;
    }

    const category = Development.normalizeCategory(draft.category);
    const finalModule = {
      ...JSON.parse(JSON.stringify(draft)),
      title: draft.title.trim(),
      category,
      skillName: (draft.skillName || '').trim() || category,
      durationMin: Math.max(1, Number(draft.durationMin) || Math.max(4, draft.blocks.length * 3)),
      dueDate: draft.dueDate || null,
      status: publish ? 'published' : 'draft',
      updatedAt: Store.shiftDate(0)
    };
    delete finalModule._templateId;
    const groupedModules = Development.draftModulesWithBlocks(draft);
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
            detail: `Assigned to ${finalModule.assignedTo.length} employee(s)${finalModule.dueDate ? ` · due ${Store.formatShortDate(finalModule.dueDate)}` : ''}.`,
            route: 'training',
            targetId: finalModule.id,
            audience: 'all'
          });
        }
        applyLocal();
        return publish ? 'Training module published and assigned to selected employees!' : 'Training module saved as draft.';
      });
      return;
    }

    applyLocal();
    if (publish) {
      Store.addNotification({
        category: 'Training',
        title: `New training published: ${finalModule.title}`,
        detail: `Assigned to ${finalModule.assignedTo.length} employee(s)${finalModule.dueDate ? ` · due ${Store.formatShortDate(finalModule.dueDate)}` : ''}.`,
        route: 'training',
        targetId: finalModule.id,
        audience: 'all'
      });
    }
    Store.save();
    showToast(publish ? 'Training module published and assigned to selected employees!' : 'Training module saved as draft.');
  }

  function exportReportCsv(state) {
    const data = Monitor.getReportRows(state);
    const csvEscape = val => `"${String(val).replace(/"/g, '""')}"`;
    const lines = [
      data.headers.map(csvEscape).join(','),
      ...data.rows.map(r => r.map(csvEscape).join(','))
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `worksemble-${state.ui.reportType || 'report'}-${Store.shiftDate(0)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('CSV report exported.');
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
    const summary = message || (first ? 'Check the highlighted fields. Nothing has been saved yet.' : '');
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
        'professionalField', 'field', 'educationLevel', 'degree', 'fieldOfStudy', 'specialization'
      ].map(name => [name, value(name)])),
      nationality: customNationality ? value('nationalityOther') : value('nationality'),
      skills: fd.getAll('skills').map(name => ({ name: String(name), level: levelOf(String(name)) })),
      certifications: value('certifications').split('\n'),
      interests: value('interests').split(',')
    });
    if (customNationality && !patch.nationality) errors.nationalityOther = 'Enter your nationality or choose one from the list.';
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
      showToast(directorySynced ? 'Profile saved.' : 'Profile saved, but your team directory entry could not be updated.');
      if (Store.getState().route !== 'profile') return;
      document.getElementById('profile-details-form')?.scrollIntoView({ block: 'start' });
    } catch (err) {
      console.error('[Worksemble] Profile save failed:', err);
      if (err.code === 'username-taken') showProfileErrors(form, { username: err.message });
      else showProfileErrors(form, {}, `Your changes were not saved. ${describeCloudError(err)}`);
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
          showToast('Role switching is disabled in live mode.');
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
        showToast(nextRole === 'employee' ? 'Switched to Employee Experience.' : 'Switched to Admin Experience.');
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
        if (!confirm(`Delete template "${tpl.title}"? Trainings already created from it are not affected.`)) break;
        if (state.cloudMode) {
          runCloudAction(async () => {
            await deleteTemplate(state, tpl.id);
            state.templates = state.templates.filter(t => t.id !== tpl.id);
            if (state.ui.previewTemplateId === tpl.id) state.ui.previewTemplateId = null;
            return 'Template deleted.';
          });
          break;
        }
        state.templates = state.templates.filter(t => t.id !== tpl.id);
        if (state.ui.previewTemplateId === tpl.id) state.ui.previewTemplateId = null;
        Store.save();
        showToast('Template deleted.');
        break;
      }
      case 'delete-training': {
        const trn = state.trainings.find(t => t.id === actEl.dataset.id);
        if (!trn) break;
        if (state.cloudMode && !isOrgAdmin(state)) {
          showToast('Only workspace owners and admins can delete training modules.');
          break;
        }
        if (!confirm(`Delete training module "${trn.title}"? Completion records for this module will no longer be shown.`)) break;
        if (state.cloudMode) {
          runCloudAction(async () => {
            await deleteTraining(state, trn.id);
            state.trainings = state.trainings.filter(t => t.id !== trn.id);
            Object.values(state.trainingProgress).forEach(byTrn => { delete byTrn[trn.id]; });
            return 'Training module deleted.';
          });
          break;
        }
        state.trainings = state.trainings.filter(t => t.id !== trn.id);
        Object.values(state.trainingProgress).forEach(byTrn => { delete byTrn[trn.id]; });
        Store.save();
        showToast('Training module deleted.');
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
        render();
        break;
      case 'builder-add-block':
        if (state.ui.builderDraft) {
          const draft = state.ui.builderDraft;
          const moduleId = state.ui.builderModuleId || (draft.modules[0] && draft.modules[0].id);
          const blk = Development.createDefaultBlock(actEl.dataset.type);
          if (moduleId) blk.moduleId = moduleId;
          draft.blocks.push(blk);
          Store.save();
          render();
        }
        break;
      case 'builder-move-block': {
        const idx = Number(actEl.dataset.idx);
        const dir = Number(actEl.dataset.dir);
        const arr = state.ui.builderDraft?.blocks;
        if (arr && arr[idx]) {
          const modId = arr[idx].moduleId;
          let target = idx + dir;
          while (target >= 0 && target < arr.length && arr[target].moduleId !== modId) target += dir;
          if (target >= 0 && target < arr.length) {
            const [item] = arr.splice(idx, 1);
            arr.splice(target, 0, item);
            Store.save();
            render();
          }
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
          title: `Module ${draft.modules.length + 1}`,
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
          showToast('A training needs at least one module.');
          break;
        }
        if (draft.blocks.some(blk => blk.moduleId === id)) {
          showToast('Move or delete this module’s blocks first.');
          break;
        }
        const mod = draft.modules.find(m => m.id === id) || {};
        if (!confirm(`Delete module "${mod.title || 'this module'}"?`)) break;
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
        const idx = Number(actEl.dataset.idx);
        const arr = state.ui.builderDraft?.blocks;
        if (arr && arr[idx]) {
          const copy = JSON.parse(JSON.stringify(arr[idx]));
          copy.id = Store.uid('blk');
          arr.splice(idx + 1, 0, copy);
          Store.save();
          render();
        }
        break;
      }
      case 'builder-del-block': {
        const idx = Number(actEl.dataset.idx);
        const arr = state.ui.builderDraft?.blocks;
        if (arr) {
          arr.splice(idx, 1);
          Store.save();
          render();
        }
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
        const modules = Development.draftModulesWithBlocks(d).map(m => ({
          ...m,
          blocks: m.blocks.map(blk => ({ ...JSON.parse(JSON.stringify(blk)), id: Store.uid('blk') }))
        }));
        const tplPayload = {
          title: d.title || 'Custom Template',
          industry: 'Cross-Industry',
          type: Development.normalizeCategory(d.category),
          durationMin: Math.max(1, Number(d.durationMin) || 5),
          summary: d.description || 'Saved from Training Modular Builder.',
          modules,
          blocks: modules.flatMap(m => m.blocks)
        };
        if (state.cloudMode) {
          runCloudAction(async () => {
            const saved = await createTemplate(state, tplPayload);
            state.templates.unshift(saved);
            return 'Saved as a reusable template in Development → Templates!';
          });
          break;
        }
        state.templates.unshift({ id: Store.uid('tpl'), ...tplPayload });
        Store.save();
        showToast('Saved as a reusable template in Development → Templates!');
        break;
      }
      case 'quick-publish-training': {
        const trn = state.trainings.find(t => t.id === actEl.dataset.id);
        if (!trn) break;
        if (state.cloudMode) {
          runCloudAction(async () => {
            await publishTraining(state, trn);
            trn.status = 'published';
            trn.updatedAt = Store.shiftDate(0);
            await safeNotify(state, {
              category: 'Training',
              title: `Published: ${trn.title}`,
              detail: `Available to ${trn.assignedTo.length} assigned team members.`,
              route: 'training',
              targetId: trn.id,
              audience: 'all'
            });
            return 'Training module published!';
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
        showToast('Training module published!');
        break;
      }
      case 'start-training': {
        const trn = state.trainings.find(t => t.id === actEl.dataset.id);
        if (!trn) break;
        const isPreview = actEl.dataset.preview === '1' || state.role !== 'employee';
        if (!isPreview && trn.status !== 'published') {
          showToast('This module is still a draft and is not yet open to employees.');
          break;
        }
        if (!isPreview && !trn.assignedTo.includes(state.activeEmployeeId)) {
          showToast('This module is not assigned to the active employee. Use Preview Player to review it.');
          break;
        }
        state.ui.playerOrigin = state.route;
        state.ui.playerPreview = isPreview;
        state.ui.playerIndex = 0;
        state.ui.playerHistory = [];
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
        state.ui.playerIndex = 0;
        state.ui.playerHistory = [];
        state.route = ['growth', 'employee_hub', 'training'].includes(origin) ? origin : 'training';
        render();
        break;
      }
      case 'player-pick-quiz': {
        const trn = state.trainings.find(t => t.id === state.ui.playingTrainingId);
        if (!trn) break;
        const blockId = actEl.dataset.block;
        const opt = Number(actEl.dataset.opt);
        const isPreview = state.ui.playerPreview === true;
        if (isPreview) {
          if (!state.ui.previewProgress) state.ui.previewProgress = { checkedBlocks: {}, quizDraft: {} };
          const pp = state.ui.previewProgress;
          if (!pp.quizDraft) pp.quizDraft = {};
          if (pp.quizDraft[blockId] === opt) delete pp.quizDraft[blockId];
          else pp.quizDraft[blockId] = opt;
        } else {
          const rec = Store.ensureProgress(state.activeEmployeeId, trn.id);
          if (rec.quizDraft[blockId] === opt) delete rec.quizDraft[blockId];
          else rec.quizDraft[blockId] = opt;
          Store.save();
          scheduleDraftSave(state, trn.id);
        }
        render();
        break;
      }
      case 'player-next':
        playerNext(state);
        break;
      case 'player-prev':
        playerPrev(state);
        break;
      case 'player-restart':
        state.ui.playerIndex = 0;
        state.ui.playerHistory = [];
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
          showToast('Preview Mode does not record completion. Open the module from My Training as an employee to complete it for real.');
          break;
        }
        if (state.cloudMode) {
          const empId = myEmployeeId();
          if (!empId) {
            showToast('Your account is not linked to an employee record yet.');
            break;
          }
          if (trn.status !== 'published') {
            showToast('This module is still a draft and cannot be completed.');
            break;
          }
          const rec = Store.getProgressRecord(empId, trn.id);
          if (rec.completed) {
            showToast('This module is already completed.');
            break;
          }
          const missing = Development.getMissingRequirements(trn, rec);
          if (missing.length) {
            showToast(`Still needed: ${missing[0]}${missing.length > 1 ? ` (+${missing.length - 1} more)` : ''}.`);
            break;
          }
          clearTimeout(draftSaveTimer);
          draftSaveTimer = null;
          runCloudAction(async () => {
            await completeTrainingProgress(state, trn.id, empId, {
              checkedBlocks: rec.checkedBlocks,
              quizDraft: rec.quizDraft,
              startedAt: rec.startedAt || Store.shiftDate(0)
            });
            const local = Store.ensureProgress(empId, trn.id);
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
            return 'Training completed and saved to your record.';
          });
          break;
        }
        const res = Development.completeTraining(state, trn);
        if (!res.ok) {
          showToast(res.message);
          break;
        }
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
            return 'Goal status updated.';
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
        if (!confirm(`Delete department "${name}"?`)) break;
        if (state.cloudMode) {
          runCloudAction(async () => {
            const remaining = await deleteDepartment(state, { id, name });
            state.departments = (state.departments || []).filter(d => d.name !== name);
            state.organization.departments = remaining;
            return 'Department deleted.';
          });
          break;
        }
        state.organization.departments = state.organization.departments.filter(d => d !== name);
        Store.save();
        showToast('Department deleted.');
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
        if (!confirm(`Delete group "${name}"?`)) break;
        if (state.cloudMode) {
          runCloudAction(async () => {
            await deleteGroup(state, id);
            state.groups = (state.groups || []).filter(g => g.id !== id);
            return 'Group deleted.';
          });
          break;
        }
        state.groups = (state.groups || []).filter(g => g.id !== id);
        Store.save();
        showToast('Group deleted.');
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
        if (!confirm(`Delete project "${name}"?`)) break;
        if (state.cloudMode) {
          runCloudAction(async () => {
            await deleteProject(state, id);
            state.projects = (state.projects || []).filter(p => p.id !== id);
            return 'Project deleted.';
          });
          break;
        }
        state.projects = (state.projects || []).filter(p => p.id !== id);
        Store.save();
        showToast('Project deleted.');
        break;
      }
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
          showToast('Previewing as an employee is only available in the demo workspace.');
          break;
        }
        state.activeEmployeeId = actEl.dataset.id;
        state.role = 'employee';
        state.route = 'employee_hub';
        state.modal = null;
        Store.save();
        showToast(`Now viewing as ${Store.getActiveEmployee().name}.`);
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
            return pinned ? 'Message pinned.' : 'Message unpinned.';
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
        if (!confirm('Delete this message?')) break;
        if (state.cloudMode) {
          runCloudAction(async () => {
            await deleteMessage(state, channelId, messageId);
            state.messages = state.messages.filter(m => m.id !== messageId);
            return 'Message deleted.';
          });
          break;
        }
        state.messages = state.messages.filter(m => m.id !== messageId);
        Store.save();
        showToast('Message deleted.');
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
          showToast('Move this folder’s contents first.');
          break;
        }
        if (!confirm(`Delete folder "${name}"?`)) break;
        if (state.cloudMode) {
          runCloudAction(async () => {
            await deleteSpaceFolder(state, spaceId, id);
            state.spaceFolders = (state.spaceFolders || []).filter(f => f.id !== id);
            if (state.ui.spaceFolderId === id) state.ui.spaceFolderId = null;
            return 'Folder deleted.';
          });
          break;
        }
        state.spaceFolders = (state.spaceFolders || []).filter(f => f.id !== id);
        if (state.ui.spaceFolderId === id) state.ui.spaceFolderId = null;
        Store.save();
        showToast('Folder deleted.');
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
            showToast('Only workspace owners and admins can delete events.');
            break;
          }
          runCloudAction(async () => {
            await deleteEvent(state, ev.id);
            state.events = state.events.filter(x => x.id !== ev.id);
            state.modal = null;
            return 'Event removed from calendar.';
          });
          break;
        }
        state.events = state.events.filter(ev => ev.id !== actEl.dataset.id);
        state.modal = null;
        Store.save();
        showToast('Event removed from calendar.');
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
            return `Task moved to ${res.status === 'done' ? 'Completed' : res.status === 'in_progress' ? 'In Progress' : 'To Do'}.`;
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
        showToast(`Task moved to ${t.status === 'done' ? 'Completed' : t.status === 'in_progress' ? 'In Progress' : 'To Do'}.`);
        break;
      }

      // Monitor & Account
      case 'toggle-kpi': {
        const key = actEl.dataset.key;
        if (state.cloudMode && !isOrgAdmin(state)) {
          showToast('Only workspace owners and admins can change KPI widgets.');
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
            .then(() => showToast('All notifications marked as read.'))
            .catch(err => showToast(describeCloudError(err)));
        } else {
          showToast('All notifications marked as read.');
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
        if (confirm('Reset all Worksemble demo data back to initial defaults?')) {
          Store.reset();
          showToast('Demo workspace restored to initial defaults.');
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

    if (el.dataset.blockIdx !== undefined && state.ui.builderDraft) {
      const blk = state.ui.builderDraft.blocks[Number(el.dataset.blockIdx)];
      if (!blk) return;
      if (el.dataset.blockField === 'itemsText') {
        blk.items = el.value.split('\n').map(s => s.trim()).filter(Boolean);
      } else if (el.dataset.blockOpt !== undefined) {
        blk.options = blk.options || ['', '', ''];
        blk.options[Number(el.dataset.blockOpt)] = el.value;
      } else if (el.dataset.blockField) {
        blk[el.dataset.blockField] = el.value;
      }
      Store.save();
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

    if (el.dataset.action === 'player-toggle-check') {
      const trn = state.trainings.find(t => t.id === state.ui.playingTrainingId);
      if (!trn) return;
      if (state.ui.playerPreview) {
        const pp = state.ui.previewProgress || (state.ui.previewProgress = { checkedBlocks: {}, quizDraft: {} });
        if (el.checked) pp.checkedBlocks[el.dataset.key] = true;
        else delete pp.checkedBlocks[el.dataset.key];
      } else {
        const rec = Store.ensureProgress(state.activeEmployeeId, trn.id);
        if (el.checked) rec.checkedBlocks[el.dataset.key] = true;
        else delete rec.checkedBlocks[el.dataset.key];
        Store.save();
        scheduleDraftSave(state, trn.id);
      }
      render();
      return;
    }

    if (el.dataset.branchOpt !== undefined && state.ui.builderDraft) {
      const blk = state.ui.builderDraft.blocks[Number(el.dataset.blockIdx)];
      if (blk) {
        blk.branches = blk.branches || {};
        if (el.value) blk.branches[el.dataset.branchOpt] = el.value;
        else delete blk.branches[el.dataset.branchOpt];
        Store.save();
      }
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
        showToast('Only workspace owners and admins can change notification preferences.');
        return;
      }
      state.notifPrefs[el.dataset.key] = el.checked;
      Store.save();
      if (state.cloudMode) {
        saveOrgSettings(state, { kpiConfig: state.kpiConfig, notifPrefs: state.notifPrefs })
          .then(() => showToast('Notification preference updated.'))
          .catch(err => {
            state.notifPrefs[el.dataset.key] = !el.checked;
            el.checked = !el.checked;
            showToast(describeCloudError(err));
          });
      } else {
        showToast('Notification preference updated.');
      }
      return;
    }

    if (el.dataset.action === 'change-language') {
      if (state.cloudMode && !isOrgAdmin(state)) {
        render();
        showToast('Only workspace owners and admins can change the workspace language.');
        return;
      }
      const previous = state.organization.language;
      state.organization.language = el.value;
      Store.save();
      if (state.cloudMode) {
        updateOrganization(state, { language: el.value })
          .then(() => showToast('Display language saved.'))
          .catch(err => {
            state.organization.language = previous;
            render();
            showToast(describeCloudError(err));
          });
      } else {
        showToast('Display language preference saved (demo).');
      }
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

    if (f.id === 'modal-add-person-form') {
      const name = val('name');
      if (!name) return;
      if (state.cloudMode) {
        if (!isOrgAdmin(state)) {
          showToast('Only workspace owners and admins can add employees.');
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
          state.modal = null;
          return `${name} added to Members & Growth.`;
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
        goals: [{ id: Store.uid('g'), title: 'Complete Workplace Orientation', status: 'In Progress', due: Store.shiftDate(7) }],
        milestones: ['Joined Organization'],
        feedback: [],
        adminCompensationNote: 'New hire initial record (Admin-only)'
      };
      state.modal = null;
      Store.save();
      showToast(`${name} added to Members & Growth.`);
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
          return `"${newTrn.title}" published & assigned!`;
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
      showToast(`"${newTrn.title}" published & assigned!`);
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
          return 'Development goal added.';
        });
        return;
      }
      state.growthRecords[empId] = state.growthRecords[empId] || { skills: [], goals: [], milestones: [], feedback: [], adminCompensationNote: '' };
      state.growthRecords[empId].goals.push(goal);
      Store.addActivity({ empId, type: 'goal', text: `Assigned development goal “${title}”` });
      state.modal = null;
      Store.save();
      showToast('Development goal added.');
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
          return 'Evaluation feedback saved and shared with the employee.';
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
      showToast('Evaluation feedback saved and shared with the employee.');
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
          return 'Conversation created.';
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
      showToast('Conversation created.');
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
        time: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false }),
        text,
        attachment: state.ui.chatDraftAttachment || null,
        replyTo
      });
      state.ui.chatDraftAttachment = null;
      state.ui.chatReplyTo = null;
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
          state.modal = null;
          return 'Announcement published to Space!';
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
      showToast('Announcement published to Space!');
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
          return 'Resource added to Space.';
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
      showToast('Resource added to Space.');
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
          state.modal = null;
          return 'Note posted to Space board.';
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
      showToast('Note posted to Space board.');
      return;
    }

    if (f.id === 'modal-create-department-form') {
      const name = val('name');
      const description = val('description');
      if (!name) return;
      if (state.cloudMode) {
        runCloudAction(async () => {
          const dept = await createDepartment(state, { name, description });
          state.departments = [...(state.departments || []), dept];
          state.organization.departments = [...(state.organization.departments || []), dept.name];
          state.modal = null;
          return `Department "${dept.name}" created.`;
        });
        return;
      }
      if (!state.organization.departments.includes(name)) state.organization.departments.push(name);
      state.modal = null;
      Store.save();
      showToast(`Department "${name}" created.`);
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
          return 'Department members updated.';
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
      showToast('Department members updated.');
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
          return groupId ? 'Group updated.' : `Group "${input.name}" created.`;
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
      showToast(groupId ? 'Group updated.' : `Group "${input.name}" created.`);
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
          return projectId ? 'Project updated.' : `Project "${input.name}" created.`;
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
      showToast(projectId ? 'Project updated.' : `Project "${input.name}" created.`);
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
          return `Folder "${folder.name}" created.`;
        });
        return;
      }
      state.spaceFolders = [...(state.spaceFolders || []), { id: Store.uid('fld'), spaceId, name, parentId }];
      state.modal = null;
      Store.save();
      showToast(`Folder "${name}" created.`);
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
          return 'Space created.';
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
      showToast('Space created.');
      return;
    }

    if (f.id === 'modal-create-event-form') {
      const participants = fd.getAll('participants');
      const audienceGroupIds = fd.getAll('audienceGroupIds');
      const audienceDepartmentIds = fd.getAll('audienceDepartmentIds');
      const hasAudience = audienceGroupIds.length > 0 || audienceDepartmentIds.length > 0;
      const input = {
        title: val('title'),
        type: val('type'),
        recurrence: val('recurrence'),
        date: val('date'),
        location: val('location'),
        start: val('start'),
        end: val('end'),
        description: val('description'),
        participants: participants.length ? participants : (hasAudience ? [] : state.employees.map(e => e.id)),
        audienceGroupIds,
        audienceDepartmentIds
      };
      if (!input.title) return;
      if (state.cloudMode) {
        runCloudAction(async () => {
          const evt = await createEvent(state, input);
          state.events.push(evt);
          await safeNotify(state, {
            category: 'Schedule',
            title: `New Event: ${evt.title}`,
            detail: `${Store.formatShortDate(evt.date)} at ${evt.start} (${evt.location}).`,
            route: 'calendar',
            targetId: evt.id,
            audience: 'all'
          });
          state.modal = null;
          return 'Event added to Calendar & participants notified!';
        });
        return;
      }
      const evt = { id: Store.uid('evt'), ...input };
      state.events.push(evt);
      Store.addNotification({
        category: 'Schedule',
        title: `New Event: ${evt.title}`,
        detail: `${Store.formatShortDate(evt.date)} at ${evt.start} (${evt.location}).`,
        route: 'calendar',
        targetId: evt.id,
        audience: 'all'
      });
      state.modal = null;
      Store.save();
      showToast('Event added to Calendar & participants notified!');
      return;
    }

    if (f.id === 'modal-create-task-form') {
      const assigneeId = val('assigneeId');
      if (!assigneeId) {
        showToast('Add a member in Members before assigning tasks.');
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
            detail: `Assigned to ${emp ? emp.name : 'employee'} · Due ${Store.formatShortDate(tsk.deadline)}.`,
            route: 'workload',
            targetId: tsk.id,
            audience: 'employee',
            recipientEmployeeId: assigneeId
          });
          state.modal = null;
          return `Task assigned to ${emp ? emp.name : 'employee'}!`;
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
        detail: `Assigned to ${emp ? emp.name : 'employee'} · Due ${Store.formatShortDate(tsk.deadline)}.`,
        route: 'workload',
        targetId: tsk.id,
        audience: 'all'
      });
      state.modal = null;
      Store.save();
      showToast(`Task assigned to ${emp ? emp.name : 'employee'}!`);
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
          showToast('Only workspace owners and admins can change phase length.');
          return;
        }
        runCloudAction(async () => {
          await saveOrgSettings(state, { kpiConfig: state.kpiConfig, notifPrefs: state.notifPrefs, phaseMonths: months });
          state.organization.phaseMonths = months;
          return 'Phase length updated.';
        });
        return;
      }
      state.organization.phaseMonths = months;
      Store.save();
      showToast('Phase length updated (demo).');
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
          return 'Workspace settings updated.';
        });
        return;
      }
      state.organization.name = patch.name;
      state.organization.industry = patch.industry;
      state.organization.timezone = patch.timezone;
      Store.save();
      showToast('Organization settings updated.');
      return;
    }

    if (f.id === 'settings-add-dept-form') {
      const d = val('department');
      if (!d) return;
      if (state.organization.departments.includes(d)) {
        showToast('That department already exists.');
        return;
      }
      if (state.cloudMode) {
        if (!isOrgAdmin(state)) {
          showToast('Only workspace owners and admins can add departments.');
          return;
        }
        runCloudAction(async () => {
          const next = [...state.organization.departments, d];
          await updateOrganization(state, { departments: next });
          state.organization.departments = next;
          return `Department "${d}" added.`;
        });
        return;
      }
      state.organization.departments.push(d);
      Store.save();
      showToast(`Department "${d}" added.`);
      return;
    }

    if (f.id === 'settings-add-team-form') {
      const t = val('team');
      if (!t) return;
      if (state.organization.teams.includes(t)) {
        showToast('That team already exists.');
        return;
      }
      if (state.cloudMode) {
        if (!isOrgAdmin(state)) {
          showToast('Only workspace owners and admins can add teams.');
          return;
        }
        runCloudAction(async () => {
          const next = [...state.organization.teams, t];
          await updateOrganization(state, { teams: next });
          state.organization.teams = next;
          return `Team "${t}" added.`;
        });
        return;
      }
      state.organization.teams.push(t);
      Store.save();
      showToast(`Team "${t}" added.`);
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
    if (state.route === 'training' && state.ui.trainingMode === 'player' && !state.modal && !state.mobileMoreOpen) {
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
      }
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
    AuthUI.showLoading('Checking your workspace...');
  }

  boot();
})();
