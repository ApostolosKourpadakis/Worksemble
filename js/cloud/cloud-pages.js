/* Worksemble Cloud Pages: real Admin Home, live profile/settings, honest placeholders.
 * Classic IIFE attached to window.Worksemble (loaded before app.js in main.js).
 * In cloud mode every number is counted from the workspace data that was read from Firestore;
 * in local demo mode Admin Home is computed from the labelled sample state.
 */
import { USERNAME_HINT, profileCompletion } from './profile-model.ts';
import { tr, trv, trs, languagePicker } from '../i18n/i18n.ts';
import { locationsCard, whereText } from '../modules/event-view.ts';
import { choiceField } from '../modules/suggest.ts';

window.Worksemble = window.Worksemble || {};

window.Worksemble.CloudPages = (() => {
  const { UI, Store } = window.Worksemble;
  const { esc, icon, avatar, pageHeader, kpiCard } = UI;

  const ROLE_LABELS = { owner: tr('Owner'), admin: tr('Admin'), manager: tr('Manager'), employee: tr('Employee') };
  const FIELD_OPTIONS = [
    'Technology & Software',
    'Retail & Commercial',
    'Hospitality & Food Service',
    'Operations & Logistics',
    'Customer Experience & Support',
    'Administration & Office',
    'Finance & Professional Services',
    'Healthcare & Wellness',
    'Education & Training',
    'Construction & Real Estate',
    'Creative & Media',
    'Other'
  ];
  const ACTIVITY_ICONS = {
    training: 'training',
    task: 'workload',
    goal: 'growth',
    feedback: 'chatroom',
    team: 'personnel',
    system: 'clock'
  };

  function roleLabel(role) {
    if (!role) return tr('Member');
    if (ROLE_LABELS[role]) return ROLE_LABELS[role];
    return String(role).charAt(0).toUpperCase() + String(role).slice(1);
  }

  function accountTypeLabel(type) {
    return type === 'individual' ? tr('Individual') : tr('Organization');
  }

  function initialsFromName(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'WS';
    return parts.slice(0, 2).map(p => p[0].toUpperCase()).join('');
  }

  function fmtShort(iso) {
    if (!iso) return '—';
    try { return Store.formatShortDate(String(iso).slice(0, 10)); } catch (e) { return String(iso); }
  }

  function fmtLong(iso) {
    if (!iso) return '—';
    try { return Store.formatDate(String(iso).slice(0, 10)); } catch (e) { return String(iso); }
  }

  function greetingWord() {
    const h = new Date().getHours();
    if (h < 12) return tr('Good morning');
    if (h < 18) return tr('Good afternoon');
    return tr('Good evening');
  }

  function emptyState(iconName, title, text) {
    return `
      <div class="empty-state ah-empty">
        <span class="ah-empty-icon">${icon(iconName, 20)}</span>
        <strong>${esc(title)}</strong>
        <span>${esc(text)}</span>
      </div>
    `;
  }

  function infoBox(label, value) {
    return `
      <div class="ah-info-box">
        <span>${esc(label)}</span>
        <strong>${esc(value || '—')}</strong>
      </div>
    `;
  }

  /* ------------------------------------------------------------------ */
  /* Dashboard data: Firestore (cloud) or bundled sample state (demo)    */
  /* ------------------------------------------------------------------ */

  function buildDemoDashboard(state) {
    const today = Store.shiftDate(0);
    const employees = state.employees || [];
    const members = state.members || [];
    const trainings = state.trainings || [];
    const tasks = state.tasks || [];
    const events = state.events || [];

    const activeCount = employees.filter(e => String(e.status).toLowerCase() === 'active').length;
    const pendingCount = employees.filter(e => ['invited', 'onboarding'].includes(String(e.status).toLowerCase())).length;

    const published = trainings.filter(t => t.status === 'published');
    const drafts = trainings.filter(t => t.status === 'draft');
    let completedAssigned = 0;
    let totalAssigned = 0;
    for (const emp of employees) {
      const progressMap = (state.trainingProgress && state.trainingProgress[emp.id]) || {};
      for (const trn of published) {
        const assignedTo = Array.isArray(trn.assignedTo) ? trn.assignedTo : [];
        if (assignedTo.includes(emp.id) || assignedTo.includes('all')) {
          totalAssigned += 1;
          if (progressMap[trn.id] && progressMap[trn.id].completed) completedAssigned += 1;
        }
      }
    }
    const trainingPct = totalAssigned > 0 ? Math.round((completedAssigned / totalAssigned) * 100) : 0;

    const taskDone = tasks.filter(t => ['done', 'completed'].includes(String(t.status).toLowerCase())).length;
    const taskTotal = tasks.length;
    const taskOpen = taskTotal - taskDone;
    const taskPct = taskTotal > 0 ? Math.round((taskDone / taskTotal) * 100) : 0;

    const upcoming = events
      .filter(ev => ev.date && ev.date >= today)
      .sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')));

    const deptCounts = new Map();
    for (const emp of employees) {
      const dept = emp.department || 'Unassigned';
      deptCounts.set(dept, (deptCounts.get(dept) || 0) + 1);
    }
    const deptList = [...deptCounts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    const maxDept = deptList.reduce((m, d) => Math.max(m, d.count), 0) || 1;
    const departments = deptList.map(d => ({
      ...d,
      width: Math.round((d.count / maxDept) * 100),
      pct: employees.length ? Math.round((d.count / employees.length) * 100) : 0
    }));

    const nameById = new Map(employees.map(e => [e.id, e.name]));
    const recentActivity = (state.activityLog || []).slice(0, 5).map(a => ({
      id: a.id,
      type: a.type || 'system',
      text: a.text || '',
      date: a.date || '',
      empName: a.empId ? (nameById.get(a.empId) || null) : null
    }));

    const recentNotifications = (state.notifications || []).slice(0, 4).map(n => ({
      id: n.id,
      category: n.category || 'Update',
      title: n.title || '',
      detail: n.detail || '',
      time: n.time || ''
    }));

    return {
      generatedForDate: today,
      team: {
        total: employees.length,
        active: activeCount,
        pending: pendingCount,
        memberships: members.length || employees.length
      },
      training: {
        completed: completedAssigned,
        assigned: totalAssigned,
        pct: trainingPct,
        published: published.length,
        drafts: drafts.length,
        total: trainings.length
      },
      tasks: { total: taskTotal, open: taskOpen, done: taskDone, pct: taskPct },
      events: {
        upcomingCount: upcoming.length,
        next: upcoming[0] || null,
        upcoming: upcoming.slice(0, 3)
      },
      departments,
      recentActivity,
      recentNotifications,
      totalMembers: employees.length
    };
  }

  function displayDashboard(state) {
    // Always counted from what is loaded now, so that a task just assigned is included at once.
    return buildDemoDashboard(state);
  }

  /* ------------------------------------------------------------------ */
  /* Admin Home                                                          */
  /* ------------------------------------------------------------------ */

  function renderAdminHome(state) {
    const isDemo = !state.cloudMode;
    const profile = (state.cloud && state.cloud.profile) || {};
    const org = state.organization || {};
    const dash = displayDashboard(state);
    const displayName = profile.displayName || (state.adminProfile && state.adminProfile.name) || 'there';
    const firstName = String(displayName).trim().split(/\s+/)[0] || 'there';
    const role = profile.role || 'owner';
    const accountType = profile.accountType || org.accountType || 'organization';
    const isOrg = accountType === 'organization';
    const workspaceName = org.name || (isOrg ? tr('Your organization') : tr('Your workspace'));

    const headerActions = isDemo
      ? `<span class="badge yellow">${icon('shield', 13)} ${tr('Sample data preview')}</span>`
      : `<span class="badge success">${icon('shield', 13)} ${tr('Live from Firebase')}</span>
         <button type="button" class="btn secondary" data-action="refresh-workspace">${icon('rotate', 15)} ${tr('Refresh data')}</button>`;

    const header = pageHeader(
      tr('{0} · Admin Home', workspaceName),
      `${greetingWord()}, ${firstName}`,
      tr('Here\'s what\'s happening in {0} today.', isOrg ? workspaceName : tr('your workspace')),
      headerActions
    );

    const kpis = [
      kpiCard(
        tr('Team members'),
        String(dash.team.total),
        tr('{0} active · {1} onboarding or invited', dash.team.active, dash.team.pending),
        'personnel',
        'blue'
      ),
      kpiCard(
        tr('Training completion'),
        `${dash.training.pct}%`,
        dash.training.assigned > 0
          ? tr('{0} of {1} assigned modules completed', dash.training.completed, dash.training.assigned)
          : tr('No published assignments yet'),
        'training',
        'yellow'
      ),
      kpiCard(
        tr('Open tasks'),
        String(dash.tasks.open),
        dash.tasks.total > 0
          ? tr('{0} of {1} tasks completed', dash.tasks.done, dash.tasks.total)
          : tr('No tasks created yet'),
        'workload',
        'red'
      ),
      kpiCard(
        tr('Upcoming events'),
        String(dash.events.upcomingCount),
        dash.events.next
          ? tr('Next: {0} · {1}', dash.events.next.title, fmtShort(dash.events.next.date))
          : tr('Nothing scheduled yet'),
        'calendar',
        'blue'
      )
    ].join('');

    const trainingHint = dash.training.assigned > 0
      ? tr('{0} of {1} assigned modules completed across {2}.', dash.training.completed, dash.training.assigned, dash.training.published === 1 ? tr('{0} published module', dash.training.published) : tr('{0} published modules', dash.training.published))
      : tr('No published training has been assigned yet. Assigned modules will be tracked here.');
    const taskHint = dash.tasks.total > 0
      ? tr('{0} of {1} tasks completed.', dash.tasks.done, dash.tasks.total)
      : tr('No tasks have been created for this workspace yet.');

    const overviewCard = `
      <section class="card">
        <div class="card-head">
          <div>
            <h3>${tr('Workspace overview')}</h3>
            <p>${isDemo ? tr('Computed from the bundled sample workspace') : tr('Live totals from your Firestore workspace')}</p>
          </div>
        </div>
        <div class="ah-progress-block">
          <div class="ah-progress-top"><span>${tr('Training completion')}</span><strong>${dash.training.pct}%</strong></div>
          <div class="progress ${dash.training.pct === 100 ? 'success' : ''}"><span style="width:${dash.training.pct}%"></span></div>
          <div class="ah-progress-hint">${esc(trainingHint)}</div>
        </div>
        <div class="ah-progress-block">
          <div class="ah-progress-top"><span>${tr('Task completion')}</span><strong>${dash.tasks.pct}%</strong></div>
          <div class="progress yellow"><span style="width:${dash.tasks.pct}%"></span></div>
          <div class="ah-progress-hint">${esc(taskHint)}</div>
        </div>
        <div class="ah-mini-grid">
          <div class="ah-mini"><span>${tr('Published modules')}</span><strong>${dash.training.published}</strong></div>
          <div class="ah-mini"><span>${tr('Draft modules')}</span><strong>${dash.training.drafts}</strong></div>
          <div class="ah-mini"><span>${tr('Workspace memberships')}</span><strong>${dash.team.memberships}</strong></div>
        </div>
      </section>
    `;

    const shortcuts = [
      { route: 'personnel', icon: 'personnel', tone: 'blue', title: tr('Members'), desc: tr('Member directory & roles') },
      { route: 'training', icon: 'training', tone: 'yellow', title: tr('Training'), desc: tr('Modules & assignments') },
      { route: 'templates', icon: 'templates', tone: 'red', title: tr('Templates'), desc: tr('Reusable learning modules') },
      { route: 'calendar', icon: 'calendar', tone: 'blue', title: tr('Calendar'), desc: tr('Events & schedule') },
      { route: 'workload', icon: 'workload', tone: 'yellow', title: tr('Workload'), desc: tr('Tasks & priorities') },
      { route: 'metrics', icon: 'metrics', tone: 'red', title: tr('Business Metrics'), desc: tr('Monitor performance') }
    ];

    const shortcutsCard = `
      <section class="card">
        <div class="card-head">
          <div>
            <h3>${tr('Quick actions')}</h3>
            <p>${tr('Jump into a Worksemble module')}</p>
          </div>
        </div>
        <div class="ah-shortcut-grid">
          ${shortcuts.map(s => `
            <button type="button" class="ah-shortcut" data-route="${s.route}">
              <span class="ah-shortcut-icon ${s.tone}">${icon(s.icon, 18)}</span>
              <span class="ah-shortcut-text">
                <strong>${esc(s.title)}</strong>
                <small>${esc(s.desc)}</small>
              </span>
              <span class="ah-shortcut-arrow">${icon('chevronRight', 15)}</span>
            </button>
          `).join('')}
        </div>
        ${state.cloudMode ? `<div class="ah-module-note">${icon('shield', 14)} <span>${tr('All modules — Growth, Templates, Training, Members, Chatroom, Space, Calendar, Events, Workload, Business Metrics, Reporting and Notifications — read and write live Firestore data for this workspace.')}</span></div>` : ''}
      </section>
    `;

    const activityCard = `
      <section class="card">
        <div class="card-head">
          <div>
            <h3>${tr('Recent activity')}</h3>
            <p>${tr('Cross-module workspace history')}</p>
          </div>
        </div>
        ${dash.recentActivity.length ? `
          <div class="ah-activity-list">
            ${dash.recentActivity.map(a => `
              <div class="ah-activity-item">
                <span class="ah-activity-icon">${icon(ACTIVITY_ICONS[a.type] || 'clock', 15)}</span>
                <div class="ah-activity-body">
                  <strong>${esc(trs(a.text))}</strong>
                  <small>${esc([a.empName, fmtShort(a.date)].filter(Boolean).join(' · '))}</small>
                </div>
              </div>
            `).join('')}
          </div>
        ` : emptyState('clock', tr('No activity yet'), tr('Training completions, task updates and team changes will appear here as your workspace is used.'))}
      </section>
    `;

    const workspaceCard = `
      <section class="card">
        <div class="card-head">
          <div>
            <h3>${tr('Workspace profile')}</h3>
            <p>${isDemo ? tr('Sample organization details') : tr('Your signup details, stored in Firebase')}</p>
          </div>
        </div>
        <div class="ah-detail-list">
          <div><span>${tr('Workspace')}</span><strong>${esc(workspaceName)}</strong></div>
          <div><span>${tr('Account type')}</span><span class="badge ${isOrg ? 'blue' : 'yellow'}">${esc(accountTypeLabel(accountType))}</span></div>
          <div><span>${tr('Field / Industry')}</span><strong>${esc(trv(org.industry) || trv(profile.field) || '—')}</strong></div>
          <div><span>${tr('Team size')}</span><strong>${esc(trv(org.teamSize) || trv(profile.teamSize) || '—')}</strong></div>
          <div><span>${tr('Your role')}</span><strong>${esc(displayName)} · ${esc(roleLabel(role))}</strong></div>
          ${state.cloudMode ? `<div><span>${tr('Workspace ID')}</span><code class="ah-code">${esc((state.cloud && state.cloud.orgId) || '—')}</code></div>` : ''}
        </div>
      </section>
    `;

    const deptCard = `
      <section class="card">
        <div class="card-head">
          <div>
            <h3>${tr('Team by department')}</h3>
            <p>${tr('{0} in the directory', dash.team.total === 1 ? tr('{0} team member', dash.team.total) : tr('{0} team members', dash.team.total))}</p>
          </div>
        </div>
        ${dash.departments.length ? `
          <div class="ah-dept-list">
            ${dash.departments.map(d => `
              <div class="ah-dept-row">
                <div class="ah-progress-top"><span>${esc(d.name)}</span><strong>${d.count}</strong></div>
                <div class="progress"><span style="width:${d.width}%"></span></div>
              </div>
            `).join('')}
          </div>
        ` : emptyState('personnel', tr('No team members yet'), tr('People added to this workspace will be grouped by department here.'))}
      </section>
    `;

    const scheduleCard = `
      <section class="card">
        <div class="card-head">
          <div>
            <h3>${tr('Upcoming schedule')}</h3>
            <p>${tr('Next events from the workspace calendar')}</p>
          </div>
        </div>
        ${dash.events.upcoming.length ? `
          <div class="ah-event-list">
            ${dash.events.upcoming.map(ev => `
              <div class="ah-event-item">
                <span class="ah-event-date">${esc(fmtShort(ev.date))}</span>
                <div class="ah-event-body">
                  <strong>${esc(ev.title)}</strong>
                  <small>${esc([ev.start ? `${ev.start}${ev.end ? '–' + ev.end : ''}` : '', whereText(ev)].filter(Boolean).join(' · ') || tr('All day'))}</small>
                </div>
              </div>
            `).join('')}
          </div>
        ` : emptyState('calendar', tr('No upcoming events'), tr('Scheduled events will appear here with their date, time and location.'))}
      </section>
    `;

    const noticesCard = `
      <section class="card">
        <div class="card-head">
          <div>
            <h3>${tr('Latest notices')}</h3>
            <p>${tr('Recent workspace notifications')}</p>
          </div>
        </div>
        ${dash.recentNotifications.length ? `
          <div class="ah-notice-list">
            ${dash.recentNotifications.map(n => `
              <div class="ah-notice-item">
                <div class="ah-notice-top">
                  <span class="badge blue">${esc(trv(n.category))}</span>
                  <small>${esc(trs(n.time || ''))}</small>
                </div>
                <strong>${esc(trs(n.title))}</strong>
                ${n.detail ? `<small>${esc(trs(n.detail))}</small>` : ''}
              </div>
            `).join('')}
          </div>
        ` : emptyState('notifications', tr('No notifications yet'), tr('Workspace notices and reminders will be listed here.'))}
      </section>
    `;

    return `
      ${header}
      ${isDemo ? `
        <div class="callout yellow" style="margin-bottom:16px">
          ${icon('shield', 16)}
          <div><strong>${tr('Sample data preview.')}</strong> ${tr('This dashboard is computed from the bundled Northline Group demo state. In the Firebase-connected build, Admin Home shows your organization\'s real Firestore data.')}</div>
        </div>
      ` : ''}
      <div class="grid-4">${kpis}</div>
      <div class="split-main" style="margin-top:16px">
        <div class="stack">
          ${overviewCard}
          ${shortcutsCard}
          ${activityCard}
        </div>
        <div class="stack">
          ${workspaceCard}
          ${deptCard}
          ${scheduleCard}
          ${noticesCard}
        </div>
      </div>
    `;
  }

  /* ------------------------------------------------------------------ */
  /* Verification banner                                                 */
  /* ------------------------------------------------------------------ */

  function verificationBanner(state) {
    const profile = (state.cloud && state.cloud.profile) || {};
    const email = profile.email || '';
    return `
      <div class="verify-banner" role="status">
        <span class="verify-icon">${icon('shield', 18)}</span>
        <div class="grow">
          <strong>${tr('Verify your email address')}</strong>
          <span>${tr('We sent a verification link to')} <b>${esc(email)}</b>${tr('. You can already use your workspace.')}</span>
        </div>
        <div class="row wrap">
          <button type="button" class="btn sm secondary" data-action="resend-verification">${icon('send', 14)} ${tr('Resend email')}</button>
          <button type="button" class="btn sm ghost" data-action="dismiss-verification">${tr('Dismiss')}</button>
        </div>
      </div>
    `;
  }

  /* ------------------------------------------------------------------ */
  /* Cloud Profile & Settings                                            */
  /* ------------------------------------------------------------------ */

  // Dismissing hides the reminder on this device for a week; it stops for good once the profile is complete.
  const BANNER_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
  const bannerKey = state => `worksemble-profile-banner-${state.cloud.profile.uid}`;

  function dismissProfileBanner(state) {
    state.ui.profileBannerDismissed = true;
    try { localStorage.setItem(bannerKey(state), String(Date.now())); } catch (e) { /* ignore */ }
  }

  function profileBannerSnoozed(state) {
    if (state.ui.profileBannerDismissed) return true;
    try {
      return Date.now() - Number(localStorage.getItem(bannerKey(state)) || 0) < BANNER_SNOOZE_MS;
    } catch (e) {
      return false;
    }
  }

  function profileCompletionBanner(state) {
    if (!state.cloudMode || !['admin_home', 'employee_hub'].includes(state.route)) return '';
    const { percent, complete, missing } = profileCompletion(state.cloud.profile);
    if (complete || profileBannerSnoozed(state)) return '';
    const preview = missing.slice(0, 3).join(', ') + (missing.length > 3 ? ` ${tr('and {0} more', missing.length - 3)}` : '');
    return `
      <section class="verify-banner profile-banner" aria-label="${tr('Profile completion')}">
        <span class="verify-icon">${icon('profile', 18)}</span>
        <div class="grow">
          <strong>${tr('Your profile is {0}% complete', percent)}</strong>
          <span>${tr('Still to add: {0}. You can fill these in any time and save as you go.', esc(preview))}</span>
          <div class="progress" role="progressbar" aria-label="${tr('Profile completion')}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><span style="width:${percent}%"></span></div>
        </div>
        <div class="row wrap">
          <button type="button" class="btn sm" data-action="complete-profile">${tr('Complete profile')}</button>
          <button type="button" class="btn sm ghost" data-action="dismiss-profile-banner">${tr('Dismiss')}</button>
        </div>
      </section>
    `;
  }

  /** Read-only: these belong to the organization's own records and are never copied into the profile. */
  function renderWorkRecords(state) {
    const empId = state.cloud.membership && state.cloud.membership.employeeId;
    const progress = (state.trainingProgress && state.trainingProgress[empId]) || {};
    const trainings = Object.entries(progress)
      .filter(([, record]) => record && record.completed)
      .map(([id, record]) => ({
        title: (state.trainings.find(t => t.id === id) || {}).title || tr('Archived training'),
        meta: record.completedAt ? fmtLong(record.completedAt) : tr('Completed')
      }));
    const open = (state.tasks || [])
      .filter(t => empId && t.assigneeId === empId && t.status !== 'done')
      .sort((a, b) => String(a.deadline).localeCompare(String(b.deadline)))
      .map(t => ({ title: t.title, meta: t.deadline ? tr('Due {0}', Store.formatShortDate(t.deadline)) : '' }));
    const tasks = (state.tasks || [])
      .filter(t => empId && t.assigneeId === empId && t.status === 'done')
      .map(t => ({ title: t.title, meta: t.completedAt ? fmtLong(t.completedAt) : tr('Done') }));
    const projects = (state.projects || [])
      .filter(project => empId && (project.memberEmployeeIds || []).includes(empId))
      .map(project => ({ title: project.name, meta: trv((project.memberRoles || {})[empId] || 'Viewer') }));
    const group = (title, items, empty) => `
      <h4 class="record-title">${title} <span>${items.length}</span></h4>
      ${items.length
        ? items.slice(0, 5).map(item => `<div class="list-row"><span>${esc(item.title)}</span><strong>${esc(item.meta)}</strong></div>`).join('')
          + (items.length > 5 ? `<p class="record-empty">${tr('and {0} more', items.length - 5)}</p>` : '')
        : `<p class="record-empty">${empty}</p>`}
    `;
    return `
      <section class="card" id="profile-work-records">
        <div class="card-head"><div><h3>${tr('Work record')}</h3><p>${tr('Updated automatically from this workspace')}</p></div></div>
        ${group(tr('My open tasks'), open, tr('No task is waiting for you.'))}
        ${group(tr('Project roles'), projects, tr('You are not on a project yet.'))}
        ${group(tr('Trainings completed'), trainings, tr('Completed trainings appear here.'))}
        ${group(tr('Tasks completed'), tasks, tr('Finished tasks appear here.'))}
      </section>
    `;
  }

  function renderProfile(state) {
    if (!state.cloudMode) return '';
    const p = (state.cloud && state.cloud.profile) || {};
    const org = state.organization || {};
    const dash = displayDashboard(state);
    const role = p.role || 'owner';
    const accountType = p.accountType || org.accountType || 'organization';
    const verified = !!p.emailVerified;
    const isEmployee = role === 'employee';
    const homeRoute = isEmployee ? 'employee_hub' : 'admin_home';
    const person = { initials: initialsFromName(p.displayName), avatarTone: 'navy', photoURL: p.photoURL };

    const summaryCard = `
      <section class="card">
        <div class="card-head">
          <div>
            <h3>${tr('Workspace')}</h3>
            <p>${tr('Organization linked to this session')}</p>
          </div>
        </div>
        <div class="list-row"><span>${tr('Name')}</span><strong>${esc(org.name || '—')}</strong></div>
        <div class="list-row"><span>${tr('Account type')}</span><strong>${esc(accountTypeLabel(accountType))}</strong></div>
        <div class="list-row"><span>${tr('Directory members')}</span><strong>${dash ? dash.team.total : (state.employees || []).length}</strong></div>
        <div class="list-row"><span>${tr('Training completion')}</span><strong>${dash ? `${dash.training.pct}%` : '—'}</strong></div>
        <div class="list-row"><span>${isEmployee ? tr('My open tasks') : tr('Open tasks of the whole team')}</span><strong>${dash.tasks.open}</strong></div>
      </section>
    `;

    const sessionCard = `
      <section class="card">
        <div class="card-head">
          <div>
            <h3>${tr('Session &amp; security')}</h3>
            <p>${tr('Account access and live data')}</p>
          </div>
        </div>
        <div class="stack" style="gap:10px">
          <button type="button" class="btn secondary full" data-action="open-workspaces">${icon('building', 15)} ${tr('Your workspaces')}</button>
          <button type="button" class="btn secondary full" data-action="refresh-workspace">${icon('rotate', 15)} ${tr('Refresh workspace data')}</button>
          ${!verified ? `<button type="button" class="btn secondary full" data-action="resend-verification">${icon('send', 15)} ${tr('Resend verification email')}</button>` : ''}
          <button type="button" class="btn secondary full" data-route="settings">${icon('settings', 15)} ${tr('Open Settings')}</button>
          <button type="button" class="btn danger full" data-action="sign-out">${icon('logout', 15)} ${tr('Sign out')}</button>
        </div>
      </section>
    `;

    const Catalog = window.Worksemble.Catalog || { SKILLS: [], GENDERS: [], EDUCATION_LEVELS: [] };
    const ownEmpId = state.cloud && state.cloud.membership ? state.cloud.membership.employeeId : null;
    const mergedSkills = ownEmpId ? Store.getMemberSkills(ownEmpId) : [];
    const skillEntries = (mergedSkills.length
      ? mergedSkills
      : (Array.isArray(p.skills) ? p.skills : [])
        .map(s => (typeof s === 'string' ? { name: s, level: 50 } : s)))
      .filter(s => s && s.name);
    const nationalityList = Catalog.NATIONALITIES || [];
    const currentNationality = p.nationality || '';
    const nationalityIsCustom = !!currentNationality && !nationalityList.includes(currentNationality);
    const certificationLines = (Array.isArray(p.certifications) ? p.certifications : [])
      .map(c => (typeof c === 'string' ? c : (c && c.name)))
      .filter(Boolean);
    const interestText = (Array.isArray(p.interests) ? p.interests : []).join(', ');
    const completion = profileCompletion(p);
    const currentIndustry = p.field || '';
    const industryOptions = currentIndustry && !FIELD_OPTIONS.includes(currentIndustry)
      ? [currentIndustry, ...FIELD_OPTIONS]
      : FIELD_OPTIONS;
    const ownEmp = (state.employees || []).find(e => e.id === ownEmpId) || null;
    const ownDepartment = (ownEmp && ownEmp.department) || '';
    const departments = Array.from(new Set([ownDepartment, ...(org.departments || [])].filter(Boolean)));

    const input = (id, name, label, { max = 120, required = false, type = 'text', placeholder = '', hint = '', extra = '' } = {}) => `
      <div class="field-block">
        <label class="field-label ${required ? 'required' : ''}" for="${id}">${label}</label>
        <input id="${id}" name="${name}" type="${type}" class="field" ${type === 'text' ? `maxlength="${max}"` : ''}
          ${placeholder ? `placeholder="${esc(placeholder)}"` : ''} ${required ? 'aria-required="true"' : ''} ${extra} value="${esc(p[name] || '')}">
        ${hint ? `<div class="form-hint">${esc(hint)}</div>` : ''}
      </div>
    `;
    const select = (id, name, label, options, current) => `
      <div class="field-block">
        <label class="field-label" for="${id}">${label}</label>
        <select id="${id}" name="${name}" class="field">
          <option value="">${tr('Not specified')}</option>
          ${options.map(o => `<option value="${esc(o)}" ${o === current ? 'selected' : ''}>${esc(trv(o))}</option>`).join('')}
        </select>
      </div>
    `;
    const choice = (id, name, label, list, placeholder) => `
      <div class="field-block">
        <label class="field-label" for="${id}">${label}</label>
        ${choiceField({ id, list, value: p[name] || '', attrs: `name="${name}"`, placeholder })}
      </div>
    `;
    const years = Array.from({ length: 70 }, (_, i) => String(new Date().getFullYear() + 7 - i));
    const section = (key, title, subtitle, body) => {
      const { done, total } = completion.sections[key];
      return `
        <section class="card profile-section" aria-labelledby="prof-sec-${key}">
          <div class="card-head">
            <div><h3 id="prof-sec-${key}">${title}</h3><p>${subtitle}</p></div>
            <span class="badge ${done === total ? 'success' : 'yellow'}">${tr('{0} of {1}', done, total)}</span>
          </div>
          ${body}
        </section>
      `;
    };

    const detailsForm = `
      <form id="profile-details-form" class="stack" novalidate>
        <section class="card">
          <div class="card-head">
            <div>
              <h3>${tr('Edit profile')}</h3>
              <p>${completion.complete ? tr('Your profile is complete.') : tr('Still to add: {0}', esc(completion.missing.join(', ')))}</p>
            </div>
            <span class="badge ${completion.complete ? 'success' : 'yellow'}">${tr('{0}% complete', completion.percent)}</span>
          </div>
          <div class="progress ${completion.complete ? 'success' : ''}"><span style="width:${completion.percent}%"></span></div>
          <p class="form-hint">${tr('Your workspace can see your name, work email, department, picture, skills and certifications. Everything else here is private to you.')}</p>
        </section>

        ${section('personal', tr('Personal information'), tr('Your account details and a little about you'), `
          <div class="field-block profile-photo">
            <span id="prof-photo-preview">${avatar(person, 72)}</span>
            <div>
              <span class="field-label">${tr('Profile picture')}</span>
              <div class="row wrap">
                <label class="btn secondary sm" for="prof-photo-file">${tr('Choose picture')}</label>
                <input id="prof-photo-file" type="file" accept="image/jpeg,image/png,image/webp" class="visually-hidden" aria-label="${tr('Choose a profile picture')}">
                <button type="button" class="btn ghost sm" data-action="profile-photo-remove" ${p.photoURL ? '' : 'hidden'}>${tr('Remove')}</button>
              </div>
              <div class="form-hint">${tr('JPG, PNG or WebP. Cropped to a square.')}</div>
            </div>
            <input type="hidden" id="prof-photo" name="photoURL" value="${esc(p.photoURL || '')}">
          </div>
          <div class="grid-2">
            ${input('prof-first', 'firstName', tr('First name'), { max: 60, required: true })}
            ${input('prof-last', 'lastName', tr('Last name'), { max: 60, required: true })}
            ${input('prof-username', 'username', tr('Username'), { max: 40, required: true, hint: USERNAME_HINT })}
            ${input('prof-birth', 'birthDate', tr('Date of birth'), { type: 'date', required: true })}
            ${select('prof-gender', 'gender', tr('Gender'), Catalog.GENDERS, p.gender)}
            <div class="field-block">
              <label class="field-label" for="prof-nationality">${tr('Nationality')}</label>
              <select id="prof-nationality" name="nationality" class="field">
                <option value="">${tr('Not specified')}</option>
                ${nationalityList.map(n => `<option value="${esc(n)}" ${n === currentNationality ? 'selected' : ''}>${esc(trv(n))}</option>`).join('')}
                <option value="__other__" ${nationalityIsCustom ? 'selected' : ''}>${tr('Other (specify)')}</option>
              </select>
              <div id="prof-nationality-other-wrap" style="margin-top:8px;${nationalityIsCustom ? '' : 'display:none'}">
                <input id="prof-nationality-other" name="nationalityOther" class="field" maxlength="80" placeholder="${tr('Enter your nationality')}" value="${esc(nationalityIsCustom ? currentNationality : '')}" aria-label="${tr('Specify nationality')}">
              </div>
            </div>
            ${input('prof-city', 'city', tr('City of residence'), { max: 80 })}
          </div>
        `)}

        ${section('professional', tr('Professional information'), tr('What you do'), `
          <div class="grid-2">
            ${input('prof-title', 'professionalTitle', tr('Professional title'), { max: 100, placeholder: tr('e.g. Marketing Specialist') })}
            ${input('prof-field', 'professionalField', tr('Professional field'), { max: 100, placeholder: tr('e.g. Finance') })}
            ${select('prof-industry', 'field', tr('Industry'), industryOptions, currentIndustry)}
            <div class="field-block">
              <label class="field-label" for="prof-department">${tr('Department at {0}', esc(org.name || tr('your workspace')))}</label>
              ${isEmployee || !ownEmp
                ? `<input id="prof-department" class="field" value="${esc(ownDepartment || tr('Not assigned'))}" disabled>
                   <div class="form-hint">${tr('Assigned by your organization.')}</div>`
                : `<select id="prof-department" name="department" class="field">
                     ${departments.map(d => `<option value="${esc(d)}" ${d === ownDepartment ? 'selected' : ''}>${esc(d)}</option>`).join('')}
                   </select>
                   <div class="form-hint">${tr('Applies to this workspace only.')}</div>`}
            </div>
          </div>
        `)}

        ${section('skills', tr('Skills and certifications'), tr('Pick from the list or add your own'), `
          ${window.Worksemble.UI.skillPills(Catalog.SKILLS, skillEntries.map(s => s.name))}
          <div class="field-block" style="margin-top:16px">
            <label class="field-label" for="prof-certs">${tr('Certifications (one per line)')}</label>
            <textarea id="prof-certs" data-no-mentions name="certifications" class="field" style="min-height:72px">${esc(certificationLines.join('\n'))}</textarea>
          </div>
        `)}

        ${section('education', tr('Education'), tr('Your studies'), `
          <div class="grid-2">
            ${select('prof-edu', 'educationLevel', tr('Highest education level'), Catalog.EDUCATION_LEVELS.includes(p.educationLevel) || !p.educationLevel ? Catalog.EDUCATION_LEVELS : [p.educationLevel, ...Catalog.EDUCATION_LEVELS], p.educationLevel)}
            ${input('prof-school', 'school', tr('School or university'), { placeholder: tr('e.g. University of Athens') })}
            ${choice('prof-degree', 'degree', tr('Degree'), 'degrees', tr('e.g. Bachelor of Science (BSc)'))}
            ${choice('prof-study', 'fieldOfStudy', tr('Field of study'), 'studies', tr('e.g. Business Administration'))}
            ${input('prof-spec', 'specialization', tr('Specialization'), { placeholder: tr('e.g. Digital marketing') })}
            <div class="field-row">
              ${select('prof-study-start', 'studyStart', tr('First year'), years, p.studyStart)}
              ${select('prof-study-end', 'studyEnd', tr('Last year (or expected)'), years, p.studyEnd)}
            </div>
          </div>
        `)}

        ${section('interests', tr('Personal interests'), tr('What you enjoy outside work'), `
          <div class="field-block">
            <label class="field-label" for="prof-interests">${tr('Interests (comma separated)')}</label>
            <input id="prof-interests" name="interests" class="field" placeholder="${tr('e.g. Hiking, Photography')}" value="${esc(interestText)}">
          </div>
        `)}

        <div class="profile-save-bar">
          <button type="submit" class="btn">${icon('check', 14)} ${tr('Save changes')}</button>
          <span class="form-hint">${tr('You can leave optional fields blank and finish later.')}</span>
        </div>
      </form>
    `;

    return `
      ${pageHeader(
        tr('Account / Profile'),
        tr('My Profile'),
        tr('Your Worksemble account and workspace profile — loaded from Firebase.'),
        `<button type="button" class="btn secondary" data-route="${homeRoute}">${icon('home', 15)} ${isEmployee ? tr('My Home') : tr('Admin Home')}</button>`
      )}
      <div class="split-main">
        <div class="stack">
        <section class="card">
          <div class="row wrap" style="gap:16px;margin-bottom:20px">
            ${avatar(person, 68)}
            <div>
              <div class="row wrap" style="gap:6px">
                <span class="badge blue">${esc(roleLabel(role))}</span>
                <span class="badge ${accountType === 'individual' ? 'yellow' : 'blue'}">${esc(accountTypeLabel(accountType))}</span>
                <span class="badge ${verified ? 'success' : 'red'}">${verified ? tr('Email verified') : tr('Email not verified')}</span>
              </div>
              <h2 style="margin:8px 0 3px;font-size:21px">${esc(p.displayName || tr('Workspace member'))}</h2>
              <div style="color:var(--muted);font-size:13.5px">${esc(trv(p.roleTitle) || roleLabel(role))} · ${esc(org.name || tr('Workspace'))}</div>
            </div>
          </div>
          <div class="grid-2">
            ${infoBox(tr('Username'), '@' + (p.username || '—'))}
            ${infoBox(tr('Email'), p.email || '—')}
            ${infoBox(tr('Account type'), accountTypeLabel(accountType))}
            ${infoBox(tr('Field / Industry'), trv(org.industry || p.field) || '—')}
            ${infoBox(tr('Team size'), trv(org.teamSize || p.teamSize) || '—')}
            ${infoBox(tr('Workspace role'), roleLabel(role))}
            ${infoBox(tr('Member since'), p.joinedAt ? fmtLong(p.joinedAt) : '—')}
            ${infoBox(tr('Workspace ID'), (state.cloud && state.cloud.orgId) || '—')}
          </div>
        </section>
        ${detailsForm}
        </div>
        <div class="stack">
          ${renderWorkRecords(state)}
          ${summaryCard}
          ${sessionCard}
        </div>
      </div>
    `;
  }

  function renderSettings(state) {
    if (!state.cloudMode) return '';
    const p = (state.cloud && state.cloud.profile) || {};
    const org = state.organization || {};
    const verified = !!p.emailVerified;
    const accountType = p.accountType || org.accountType || 'organization';
    const membershipRole = (state.cloud && state.cloud.membership && state.cloud.membership.role) || p.role || 'owner';
    const canEditOrg = ['owner', 'admin'].includes(membershipRole);
    const depts = Array.isArray(org.departments) ? org.departments : [];
    const teams = Array.isArray(org.teams) ? org.teams : [];
    const fields = FIELD_OPTIONS;
    const currentIndustry = org.industry || p.field || '';
    const industryOptions = currentIndustry && !fields.includes(currentIndustry)
      ? [currentIndustry, ...fields]
      : fields;
    const notifPrefs = state.notifPrefs || {};
    const prefsList = [
      ['trainingAssigned', tr('Training Assignments & Deadlines')],
      ['scheduleChanges', tr('Calendar Events & Schedule Updates')],
      ['taskDeadlines', tr('Workload Task Reminders')],
      ['spaceAnnouncements', tr('Space Announcements')]
    ];

    const orgFormCard = canEditOrg ? `
      <form id="settings-org-form" class="card">
        <div class="card-head">
          <div><h3>${tr('Workspace details')}</h3><p>${tr('Edit your organization profile — saved to Cloud Firestore')}</p></div>
          <span class="badge success">${icon('shield', 12)} ${tr('Editable')}</span>
        </div>
        <div class="grid-2">
          <div class="field-block">
            <label class="field-label" for="cloud-org-name">${tr('Workspace name')}</label>
            <input id="cloud-org-name" name="name" class="field" required minlength="2" maxlength="100" value="${esc(org.name || '')}">
          </div>
          <div class="field-block">
            <label class="field-label" for="cloud-org-industry">${tr('Field / Industry')}</label>
            <select id="cloud-org-industry" name="industry" class="field">
              ${industryOptions.map(ind => `<option value="${esc(ind)}" ${ind === currentIndustry ? 'selected' : ''}>${esc(trv(ind))}</option>`).join('')}
            </select>
          </div>
          <div class="field-block">
            <label class="field-label" for="cloud-org-tz">${tr('Default timezone')}</label>
            <input id="cloud-org-tz" name="timezone" class="field" maxlength="80" value="${esc(org.timezone || '')}" placeholder="${tr('e.g., Europe/Athens')}">
          </div>
          <div class="field-block">
            <label class="field-label">${tr('Account type &amp; workspace ID')}</label>
            <div class="field" style="display:flex;align-items:center;gap:8px;background:var(--bg)">
              <span class="badge ${accountType === 'individual' ? 'yellow' : 'blue'}">${esc(accountTypeLabel(accountType))}</span>
              <code class="ah-code">${esc((state.cloud && state.cloud.orgId) || '—')}</code>
            </div>
          </div>
        </div>
        <div class="row" style="margin-top:12px">
          <button type="submit" class="btn">${icon('check', 14)} ${tr('Save workspace details')}</button>
        </div>
      </form>
    ` : `
      <section class="card">
        <div class="card-head">
          <div><h3>${tr('Workspace details')}</h3><p>${tr('Stored in Cloud Firestore')}</p></div>
        </div>
        <div class="grid-2">
          ${infoBox(tr('Workspace name'), org.name || '—')}
          ${infoBox(tr('Account type'), accountTypeLabel(accountType))}
          ${infoBox(tr('Field / Industry'), trv(currentIndustry) || '—')}
          ${infoBox(tr('Team size'), trv(org.teamSize || p.teamSize) || '—')}
          ${infoBox(tr('Your role'), roleLabel(membershipRole))}
          ${infoBox(tr('Workspace ID'), (state.cloud && state.cloud.orgId) || '—')}
        </div>
        <div class="ah-module-note" style="margin-top:14px">
          ${icon('shield', 14)}
          <span>${tr('Workspace details, departments, teams and notification preferences can only be changed by a workspace owner or admin.')}</span>
        </div>
      </section>
    `;

    const departmentsCard = `
      <section class="card">
        <div class="card-head">
          <div><h3>${tr('Departments')}</h3><p>${tr('{0} of 25 used{1}', depts.length, canEditOrg ? ` · ${tr('stored on your workspace')}` : '')}</p></div>
        </div>
        <div class="filter-pills" style="margin-bottom:14px">
          ${depts.length
            ? depts.map(d => (canEditOrg
              ? `<button type="button" class="badge blue" data-action="edit-department" data-name="${esc(d)}" title="${tr('Rename')}">${esc(d)} ${icon('edit', 11)}</button>`
              : `<span class="badge blue">${esc(d)}</span>`)).join('')
            : `<span style="font-size:12.5px;color:var(--muted)">${tr('No departments saved yet.')}</span>`}
        </div>
        ${canEditOrg ? `
          <form id="settings-add-dept-form" class="row">
            <input name="department" class="field" placeholder="${tr('New department name...')}" required maxlength="60" aria-label="${tr('New department name')}">
            <button type="submit" class="btn sm" ${depts.length >= 25 ? 'disabled' : ''}>${icon('plus', 14)} ${tr('Add')}</button>
          </form>
          ${depts.length >= 25 ? `<div style="font-size:12px;color:var(--muted);margin-top:8px">${tr('Maximum of 25 departments reached.')}</div>` : ''}
        ` : ''}
      </section>
    `;

    const teamsCard = `
      <section class="card">
        <div class="card-head">
          <div><h3>${tr('Teams &amp; Sites')}</h3><p>${tr('{0} of 30 used{1}', teams.length, canEditOrg ? ` · ${tr('stored on your workspace')}` : '')}</p></div>
        </div>
        <div class="filter-pills" style="margin-bottom:14px">
          ${teams.length
            ? teams.map(t => `<span class="badge yellow">${esc(t)}</span>`).join('')
            : `<span style="font-size:12.5px;color:var(--muted)">${tr('No teams saved yet.')}</span>`}
        </div>
        ${canEditOrg ? `
          <form id="settings-add-team-form" class="row">
            <input name="team" class="field" placeholder="${tr('New team or site name...')}" required maxlength="60" aria-label="${tr('New team name')}">
            <button type="submit" class="btn sm" ${teams.length >= 30 ? 'disabled' : ''}>${icon('plus', 14)} ${tr('Add')}</button>
          </form>
          ${teams.length >= 30 ? `<div style="font-size:12px;color:var(--muted);margin-top:8px">${tr('Maximum of 30 teams reached.')}</div>` : ''}
        ` : ''}
      </section>
    `;

    const preferencesCard = `
      <section class="card">
        <div class="card-head">
          <div><h3>${tr('Notifications &amp; language')}</h3><p>${canEditOrg ? tr('Workspace preferences saved to Firestore') : tr('Workspace preferences (owner/admin only)')}</p></div>
        </div>
        ${prefsList.map(([k, lbl]) => `
          <label class="list-row" style="cursor:${canEditOrg ? 'pointer' : 'default'}">
            <span><strong>${lbl}</strong></span>
            <input type="checkbox" data-action="toggle-notif-pref" data-key="${k}" ${notifPrefs[k] ? 'checked' : ''} ${canEditOrg ? '' : 'disabled'} style="width:18px;height:18px;accent-color:var(--blue)">
          </label>
        `).join('')}
        <div class="list-row">
          <div class="row-meta"><strong>${tr('Display language')}</strong><small>${tr('Only changes what you see on this device')}</small></div>
          ${languagePicker('settings-language')}
        </div>
        ${!canEditOrg ? `<div style="font-size:12px;color:var(--muted);margin-top:8px">${tr('Only workspace owners and admins can change notification preferences.')}</div>` : ''}
      </section>
    `;

    const phase = Store.computePhase();
    const phaseCard = canEditOrg ? `
      <form id="settings-phase-form" class="card">
        <div class="card-head">
          <div><h3>${tr('Phases &amp; levels')}</h3><p>${tr('Workspace phases start from your Team\'s creation date')}</p></div>
          <span class="badge blue">${tr('Phase {0}', phase.number)}</span>
        </div>
        <div class="list-row">
          <span>${tr('Current phase window')}</span>
          <strong>${esc(phase.startsAt)} → ${esc(phase.endsAt)}</strong>
        </div>
        <div class="field-block">
          <label class="field-label" for="cloud-phase-months">${tr('Phase length (months)')}</label>
          <input id="cloud-phase-months" name="phaseMonths" type="number" min="1" max="12" class="field" value="${phase.months}">
        </div>
        <div style="font-size:12px;color:var(--muted);margin-bottom:10px">
          ${tr('Levels are per user: every member starts at Level 1 and earns points from completed trainings (10), completed tasks (5), acquired skills (15), completed goals (20) and certifications (20). 100 points = 1 level.')}
        </div>
        <button type="submit" class="btn">${icon('check', 14)} ${tr('Save phase length')}</button>
      </form>
    ` : '';

    return `
      ${pageHeader(
        tr('Account / Settings'),
        tr('Workspace & Account Settings'),
        tr('Manage your appearance, workspace details, departments and notification preferences — stored live in Firebase.')
      )}
      <div class="split-main">
        <div class="stack">
          <section class="card">
            <div class="card-head">
              <div><h3>${tr('Account &amp; security')}</h3><p>${tr('Managed by Firebase Authentication')}</p></div>
            </div>
            <div class="list-row">
              <div class="row-meta"><strong>${tr('Email address')}</strong><small>${esc(p.email || '—')}</small></div>
              <span class="badge ${verified ? 'success' : 'red'}">${verified ? tr('Verified') : tr('Not verified')}</span>
            </div>
            <div class="list-row">
              <div class="row-meta"><strong>${tr('Username')}</strong><small>@${esc(p.username || '—')}</small></div>
            </div>
            <div class="list-row">
              <div class="row-meta"><strong>${tr('Password')}</strong><small>${tr('Send a secure reset link to your email to change it.')}</small></div>
              <button type="button" class="btn secondary sm" data-action="send-password-reset">${icon('send', 14)} ${tr('Send reset email')}</button>
            </div>
            ${!verified ? `
              <div class="list-row">
                <div class="row-meta"><strong>${tr('Email verification')}</strong><small>${tr('You can already use your workspace. Verifying confirms the address is yours.')}</small></div>
                <button type="button" class="btn secondary sm" data-action="resend-verification">${icon('send', 14)} ${tr('Resend verification')}</button>
              </div>
            ` : ''}
          </section>

          ${orgFormCard}

          <div class="grid-2">
            ${departmentsCard}
            ${teamsCard}
          </div>
          ${locationsCard(state)}
          ${phaseCard}
        </div>

        <div class="stack">
          <section class="card">
            <div class="card-head">
              <div><h3>${tr('Appearance')}</h3><p>${tr('Interface theme for this browser session')}</p></div>
            </div>
            <div class="list-row">
              <div class="row-meta"><strong>${tr('Color theme')}</strong><small>${tr('Switch between Light and Dark interface')}</small></div>
              <button type="button" class="btn secondary sm" data-action="toggle-theme">
                ${icon(state.theme === 'dark' ? 'sun' : 'moon', 14)} ${state.theme === 'dark' ? tr('Switch to Light') : tr('Switch to Dark')}
              </button>
            </div>
          </section>
          <section class="card">
            <div class="card-head">
              <div><h3>${tr('Install the app')}</h3><p>${tr('Open Worksemble in its own window, like any other app')}</p></div>
            </div>
            ${window.Worksemble.PWA.slot('settings')}
          </section>
          ${preferencesCard}
          <section class="card">
            <div class="card-head">
              <div><h3>${tr('Session')}</h3><p>${tr('Live workspace connection')}</p></div>
            </div>
            <div class="stack" style="gap:10px">
              <button type="button" class="btn secondary full" data-action="open-workspaces">${icon('building', 15)} ${tr('Your workspaces')}</button>
              <button type="button" class="btn secondary full" data-action="refresh-workspace">${icon('rotate', 15)} ${tr('Refresh workspace data')}</button>
              <button type="button" class="btn danger full" data-action="sign-out">${icon('logout', 15)} ${tr('Sign out')}</button>
            </div>
          </section>
        </div>
      </div>
    `;
  }

  /* ------------------------------------------------------------------ */
  /* Honest placeholders for modules not yet wired to Firestore          */
  /* ------------------------------------------------------------------ */

  function renderUnavailable(state, route) {
    const meta = UI.ROUTE_TITLES[route] || { group: tr('Workspace'), label: tr('Module') };
    const isEmployee = state.role === 'employee';
    const homeRoute = isEmployee ? 'employee_hub' : 'admin_home';
    return `
      ${pageHeader(meta.group, meta.label, tr('Not connected to Firebase yet.'))}
      <div class="card">
        <div class="empty-state ah-unavailable">
          <span class="ah-empty-icon lg">${icon('lock', 24)}</span>
          <strong>${tr('{0} isn\'t live in this workspace yet', esc(meta.label))}</strong>
          <span>${tr('Your account, profile and Admin Home are stored in Firebase, but this module hasn\'t been connected to your organization\'s live data yet. In live mode no sample data is shown here, so nothing on this screen is simulated.')}</span>
          <div class="row wrap" style="justify-content:center;margin-top:6px">
            <button type="button" class="btn" data-route="${homeRoute}">${icon('home', 15)} ${isEmployee ? tr('Back to My Home') : tr('Back to Admin Home')}</button>
            <button type="button" class="btn secondary" data-route="profile">${icon('profile', 15)} ${tr('View Profile')}</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderEmployeeHome(state) {
    const Employee = window.Worksemble.Employee;
    if (Employee && typeof Employee.renderEmployeeHub === 'function') {
      return Employee.renderEmployeeHub(state);
    }
    const p = (state.cloud && state.cloud.profile) || {};
    const org = state.organization || {};
    const first = String(p.displayName || 'there').split(/\s+/)[0];
    return `
      ${pageHeader(
        tr('{0} · Employee Workspace', org.name || tr('Workspace')),
        tr('Welcome, {0}', first),
        tr('You are signed in to your organization.')
      )}
      <div class="card empty-state">
        <strong>${tr('Employee Home is temporarily unavailable')}</strong>
        <span>${tr('Refresh the page to reload your workspace modules.')}</span>
      </div>
    `;
  }

  return {
    roleLabel,
    accountTypeLabel,
    renderAdminHome,
    verificationBanner,
    profileCompletionBanner,
    dismissProfileBanner,
    renderProfile,
    renderSettings,
    renderUnavailable,
    renderEmployeeHome,
    buildDemoDashboard
  };
})();
