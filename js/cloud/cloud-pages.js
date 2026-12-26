/* Worksemble Cloud Pages: real Admin Home, live profile/settings, honest placeholders.
 * Classic IIFE attached to window.Worksemble (loaded before app.js in main.js).
 * In cloud mode every number comes from Firestore (via state.cloud.dashboard);
 * in local demo mode Admin Home is computed from the labelled sample state.
 */
window.Worksemble = window.Worksemble || {};

window.Worksemble.CloudPages = (() => {
  const { UI, Store } = window.Worksemble;
  const { esc, icon, avatar, pageHeader, kpiCard } = UI;

  const ROLE_LABELS = { owner: 'Owner', admin: 'Admin', manager: 'Manager', employee: 'Employee' };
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
    if (!role) return 'Member';
    if (ROLE_LABELS[role]) return ROLE_LABELS[role];
    return String(role).charAt(0).toUpperCase() + String(role).slice(1);
  }

  function accountTypeLabel(type) {
    return type === 'individual' ? 'Individual' : 'Organization';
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
    if (h < 12) return 'Good morning';
    if (h < 18) return 'Good afternoon';
    return 'Good evening';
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
    if (state.cloud && state.cloud.dashboard) return state.cloud.dashboard;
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
    const workspaceName = org.name || (isOrg ? 'Your organization' : 'Your workspace');

    const headerActions = isDemo
      ? `<span class="badge yellow">${icon('shield', 13)} Sample data preview</span>`
      : `<span class="badge success">${icon('shield', 13)} Live from Firebase</span>
         <button type="button" class="btn secondary" data-action="refresh-workspace">${icon('rotate', 15)} Refresh data</button>`;

    const header = pageHeader(
      `${workspaceName} · Admin Home`,
      `${greetingWord()}, ${firstName}`,
      `Here's what's happening in ${isOrg ? workspaceName : 'your workspace'} today.`,
      headerActions
    );

    const kpis = [
      kpiCard(
        'Team members',
        String(dash.team.total),
        `${dash.team.active} active · ${dash.team.pending} onboarding or invited`,
        'personnel',
        'blue'
      ),
      kpiCard(
        'Training completion',
        `${dash.training.pct}%`,
        dash.training.assigned > 0
          ? `${dash.training.completed} of ${dash.training.assigned} assigned modules completed`
          : 'No published assignments yet',
        'training',
        'yellow'
      ),
      kpiCard(
        'Open tasks',
        String(dash.tasks.open),
        dash.tasks.total > 0
          ? `${dash.tasks.done} of ${dash.tasks.total} tasks completed`
          : 'No tasks created yet',
        'workload',
        'red'
      ),
      kpiCard(
        'Upcoming events',
        String(dash.events.upcomingCount),
        dash.events.next
          ? `Next: ${dash.events.next.title} · ${fmtShort(dash.events.next.date)}`
          : 'Nothing scheduled yet',
        'calendar',
        'blue'
      )
    ].join('');

    const trainingHint = dash.training.assigned > 0
      ? `${dash.training.completed} of ${dash.training.assigned} assigned modules completed across ${dash.training.published} published module${dash.training.published === 1 ? '' : 's'}.`
      : 'No published training has been assigned yet. Assigned modules will be tracked here.';
    const taskHint = dash.tasks.total > 0
      ? `${dash.tasks.done} of ${dash.tasks.total} tasks completed.`
      : 'No tasks have been created for this workspace yet.';

    const overviewCard = `
      <section class="card">
        <div class="card-head">
          <div>
            <h3>Workspace overview</h3>
            <p>${isDemo ? 'Computed from the bundled sample workspace' : 'Live totals from your Firestore workspace'}</p>
          </div>
        </div>
        <div class="ah-progress-block">
          <div class="ah-progress-top"><span>Training completion</span><strong>${dash.training.pct}%</strong></div>
          <div class="progress ${dash.training.pct === 100 ? 'success' : ''}"><span style="width:${dash.training.pct}%"></span></div>
          <div class="ah-progress-hint">${esc(trainingHint)}</div>
        </div>
        <div class="ah-progress-block">
          <div class="ah-progress-top"><span>Task completion</span><strong>${dash.tasks.pct}%</strong></div>
          <div class="progress yellow"><span style="width:${dash.tasks.pct}%"></span></div>
          <div class="ah-progress-hint">${esc(taskHint)}</div>
        </div>
        <div class="ah-mini-grid">
          <div class="ah-mini"><span>Published modules</span><strong>${dash.training.published}</strong></div>
          <div class="ah-mini"><span>Draft modules</span><strong>${dash.training.drafts}</strong></div>
          <div class="ah-mini"><span>Workspace memberships</span><strong>${dash.team.memberships}</strong></div>
        </div>
      </section>
    `;

    const shortcuts = [
      { route: 'personnel', icon: 'personnel', tone: 'blue', title: 'Members', desc: 'Member directory & roles' },
      { route: 'training', icon: 'training', tone: 'yellow', title: 'Training', desc: 'Modules & assignments' },
      { route: 'templates', icon: 'templates', tone: 'red', title: 'Templates', desc: 'Reusable learning modules' },
      { route: 'calendar', icon: 'calendar', tone: 'blue', title: 'Calendar', desc: 'Events & schedule' },
      { route: 'workload', icon: 'workload', tone: 'yellow', title: 'Workload', desc: 'Tasks & priorities' },
      { route: 'metrics', icon: 'metrics', tone: 'red', title: 'Business Metrics', desc: 'Monitor performance' }
    ];

    const shortcutsCard = `
      <section class="card">
        <div class="card-head">
          <div>
            <h3>Quick actions</h3>
            <p>Jump into a Worksemble module</p>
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
        ${state.cloudMode ? `<div class="ah-module-note">${icon('shield', 14)} <span>All modules — Growth, Templates, Training, Members, Chatroom, Space, Calendar, Events, Workload, Business Metrics, Reporting and Notifications — read and write live Firestore data for this workspace.</span></div>` : ''}
      </section>
    `;

    const activityCard = `
      <section class="card">
        <div class="card-head">
          <div>
            <h3>Recent activity</h3>
            <p>Cross-module workspace history</p>
          </div>
        </div>
        ${dash.recentActivity.length ? `
          <div class="ah-activity-list">
            ${dash.recentActivity.map(a => `
              <div class="ah-activity-item">
                <span class="ah-activity-icon">${icon(ACTIVITY_ICONS[a.type] || 'clock', 15)}</span>
                <div class="ah-activity-body">
                  <strong>${esc(a.text)}</strong>
                  <small>${esc([a.empName, fmtShort(a.date)].filter(Boolean).join(' · '))}</small>
                </div>
              </div>
            `).join('')}
          </div>
        ` : emptyState('clock', 'No activity yet', 'Training completions, task updates and team changes will appear here as your workspace is used.')}
      </section>
    `;

    const workspaceCard = `
      <section class="card">
        <div class="card-head">
          <div>
            <h3>Workspace profile</h3>
            <p>${isDemo ? 'Sample organization details' : 'Your signup details, stored in Firebase'}</p>
          </div>
        </div>
        <div class="ah-detail-list">
          <div><span>Workspace</span><strong>${esc(workspaceName)}</strong></div>
          <div><span>Account type</span><span class="badge ${isOrg ? 'blue' : 'yellow'}">${esc(accountTypeLabel(accountType))}</span></div>
          <div><span>Field / Industry</span><strong>${esc(org.industry || profile.field || '—')}</strong></div>
          <div><span>Team size</span><strong>${esc(org.teamSize || profile.teamSize || '—')}</strong></div>
          <div><span>Your role</span><strong>${esc(displayName)} · ${esc(roleLabel(role))}</strong></div>
          ${state.cloudMode ? `<div><span>Workspace ID</span><code class="ah-code">${esc((state.cloud && state.cloud.orgId) || '—')}</code></div>` : ''}
        </div>
      </section>
    `;

    const deptCard = `
      <section class="card">
        <div class="card-head">
          <div>
            <h3>Team by department</h3>
            <p>${dash.team.total} team member${dash.team.total === 1 ? '' : 's'} in the directory</p>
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
        ` : emptyState('personnel', 'No team members yet', 'People added to this workspace will be grouped by department here.')}
      </section>
    `;

    const scheduleCard = `
      <section class="card">
        <div class="card-head">
          <div>
            <h3>Upcoming schedule</h3>
            <p>Next events from the workspace calendar</p>
          </div>
        </div>
        ${dash.events.upcoming.length ? `
          <div class="ah-event-list">
            ${dash.events.upcoming.map(ev => `
              <div class="ah-event-item">
                <span class="ah-event-date">${esc(fmtShort(ev.date))}</span>
                <div class="ah-event-body">
                  <strong>${esc(ev.title)}</strong>
                  <small>${esc([ev.start ? `${ev.start}${ev.end ? '–' + ev.end : ''}` : '', ev.location].filter(Boolean).join(' · ') || 'All day')}</small>
                </div>
              </div>
            `).join('')}
          </div>
        ` : emptyState('calendar', 'No upcoming events', 'Scheduled events will appear here with their date, time and location.')}
      </section>
    `;

    const noticesCard = `
      <section class="card">
        <div class="card-head">
          <div>
            <h3>Latest notices</h3>
            <p>Recent workspace notifications</p>
          </div>
        </div>
        ${dash.recentNotifications.length ? `
          <div class="ah-notice-list">
            ${dash.recentNotifications.map(n => `
              <div class="ah-notice-item">
                <div class="ah-notice-top">
                  <span class="badge blue">${esc(n.category)}</span>
                  <small>${esc(n.time || '')}</small>
                </div>
                <strong>${esc(n.title)}</strong>
                ${n.detail ? `<small>${esc(n.detail)}</small>` : ''}
              </div>
            `).join('')}
          </div>
        ` : emptyState('notifications', 'No notifications yet', 'Workspace notices and reminders will be listed here.')}
      </section>
    `;

    return `
      ${header}
      ${isDemo ? `
        <div class="callout yellow" style="margin-bottom:16px">
          ${icon('shield', 16)}
          <div><strong>Sample data preview.</strong> This dashboard is computed from the bundled Northline Group demo state. In the Firebase-connected build, Admin Home shows your organization's real Firestore data.</div>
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
          <strong>Verify your email address</strong>
          <span>We sent a verification link to <b>${esc(email)}</b>. Your workspace is active now; verifying unlocks invitation features.</span>
        </div>
        <div class="row wrap">
          <button type="button" class="btn sm secondary" data-action="resend-verification">${icon('send', 14)} Resend email</button>
          <button type="button" class="btn sm ghost" data-action="dismiss-verification">Dismiss</button>
        </div>
      </div>
    `;
  }

  /* ------------------------------------------------------------------ */
  /* Cloud Profile & Settings                                            */
  /* ------------------------------------------------------------------ */

  function profileMissingFields(profile) {
    const p = profile || {};
    const missing = [];
    [
      ['gender', 'Gender'],
      ['nationality', 'Nationality'],
      ['city', 'City of residence'],
      ['professionalTitle', 'Professional title'],
      ['professionalField', 'Professional field'],
      ['educationLevel', 'Highest education level']
    ].forEach(([key, label]) => {
      if (!String(p[key] || '').trim()) missing.push(label);
    });
    const skills = Array.isArray(p.skills) ? p.skills : [];
    if (!skills.length) missing.push('Skills');
    return missing;
  }

  function profileCompletionBanner(state) {
    if (!state.cloudMode) return '';
    const p = (state.cloud && state.cloud.profile) || {};
    const missing = profileMissingFields(p);
    if (!missing.length) return '';
    const preview = missing.slice(0, 3).join(', ') + (missing.length > 3 ? ` +${missing.length - 3} more` : '');
    return `
      <div class="verify-banner" role="status">
        <span class="verify-icon">${icon('profile', 18)}</span>
        <div class="grow">
          <strong>Complete your profile</strong>
          <span>Add the rest of your details (${esc(preview)}) so your team can find and understand you.</span>
        </div>
        <div class="row wrap">
          <button type="button" class="btn sm" data-action="complete-profile">Complete profile</button>
        </div>
      </div>
    `;
  }

  function renderProfile(state) {
    if (!state.cloudMode) return '';
    const p = (state.cloud && state.cloud.profile) || {};
    const org = state.organization || {};
    const dash = state.cloud.dashboard || null;
    const role = p.role || 'owner';
    const accountType = p.accountType || org.accountType || 'organization';
    const verified = !!p.emailVerified;
    const isEmployee = role === 'employee';
    const homeRoute = isEmployee ? 'employee_hub' : 'admin_home';
    const person = { initials: initialsFromName(p.displayName), avatarTone: 'navy' };

    const summaryCard = `
      <section class="card">
        <div class="card-head">
          <div>
            <h3>Workspace</h3>
            <p>Organization linked to this session</p>
          </div>
        </div>
        <div class="list-row"><span>Name</span><strong>${esc(org.name || '—')}</strong></div>
        <div class="list-row"><span>Account type</span><strong>${esc(accountTypeLabel(accountType))}</strong></div>
        <div class="list-row"><span>Directory members</span><strong>${dash ? dash.team.total : (state.employees || []).length}</strong></div>
        <div class="list-row"><span>Training completion</span><strong>${dash ? `${dash.training.pct}%` : '—'}</strong></div>
        <div class="list-row"><span>Open tasks</span><strong>${dash ? dash.tasks.open : '—'}</strong></div>
      </section>
    `;

    const sessionCard = `
      <section class="card">
        <div class="card-head">
          <div>
            <h3>Session &amp; security</h3>
            <p>Account access and live data</p>
          </div>
        </div>
        <div class="stack" style="gap:10px">
          <button type="button" class="btn secondary full" data-action="refresh-workspace">${icon('rotate', 15)} Refresh workspace data</button>
          ${!verified ? `<button type="button" class="btn secondary full" data-action="resend-verification">${icon('send', 15)} Resend verification email</button>` : ''}
          <button type="button" class="btn secondary full" data-route="settings">${icon('settings', 15)} Open Settings</button>
          <button type="button" class="btn danger full" data-action="sign-out">${icon('logout', 15)} Sign out</button>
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
    const missing = profileMissingFields(p);
    const completionPct = Math.max(0, Math.min(100, Math.round(((7 - missing.length) / 7) * 100)));
    const currentIndustry = p.field || org.industry || '';
    const industryOptions = currentIndustry && !FIELD_OPTIONS.includes(currentIndustry)
      ? [currentIndustry, ...FIELD_OPTIONS]
      : FIELD_OPTIONS;

    const detailsForm = `
      <form id="profile-details-form" class="card">
        <div class="card-head">
          <div>
            <h3>Profile details</h3>
            <p>Shown to your team · ${missing.length ? `${missing.length} item${missing.length > 1 ? 's' : ''} still missing` : 'all set'}</p>
          </div>
          <span class="badge ${missing.length ? 'yellow' : 'success'}">${completionPct}% complete</span>
        </div>
        <div class="progress" style="margin-bottom:18px"><span style="width:${completionPct}%"></span></div>

        <h3 style="font-size:14px;margin:0 0 10px">Personal</h3>
        <div class="grid-2">
          <div class="field-block">
            <label class="field-label" for="prof-first">First name</label>
            <input id="prof-first" name="firstName" class="field" maxlength="60" value="${esc(p.firstName || '')}">
          </div>
          <div class="field-block">
            <label class="field-label" for="prof-last">Last name</label>
            <input id="prof-last" name="lastName" class="field" maxlength="60" value="${esc(p.lastName || '')}">
          </div>
          <div class="field-block">
            <label class="field-label" for="prof-username">Username</label>
            <input id="prof-username" name="username" class="field" minlength="2" maxlength="60" value="${esc(p.username || '')}">
          </div>
          <div class="field-block">
            <label class="field-label" for="prof-birth">Date of birth</label>
            <input id="prof-birth" name="birthDate" type="date" class="field" value="${esc(p.birthDate || '')}">
          </div>
          <div class="field-block">
            <label class="field-label required" for="prof-gender">Gender</label>
            <select id="prof-gender" name="gender" class="field" aria-required="true">
              ${['', ...Catalog.GENDERS].map(g => `<option value="${esc(g)}" ${g === (p.gender || '') ? 'selected' : ''}>${g ? esc(g) : 'Not specified'}</option>`).join('')}
            </select>
          </div>
          <div class="field-block">
            <label class="field-label required" for="prof-nationality">Nationality</label>
            <select id="prof-nationality" name="nationality" class="field" aria-required="true">
              <option value="" ${currentNationality ? '' : 'selected'}>Select nationality...</option>
              ${nationalityList.map(n => `<option value="${esc(n)}" ${n === currentNationality ? 'selected' : ''}>${esc(n)}</option>`).join('')}
              <option value="__other__" ${nationalityIsCustom ? 'selected' : ''}>Other (specify)</option>
            </select>
            <div id="prof-nationality-other-wrap" style="margin-top:8px;${nationalityIsCustom ? '' : 'display:none'}">
              <input id="prof-nationality-other" name="nationalityOther" class="field" maxlength="80" placeholder="Enter your nationality" value="${esc(nationalityIsCustom ? currentNationality : '')}" aria-label="Specify nationality">
            </div>
          </div>
          <div class="field-block">
            <label class="field-label required" for="prof-city">City of residence</label>
            <input id="prof-city" name="city" class="field" maxlength="80" value="${esc(p.city || '')}" aria-required="true">
          </div>
        </div>

        <h3 style="font-size:14px;margin:18px 0 10px">Professional</h3>
        <div class="grid-2">
          <div class="field-block">
            <label class="field-label required" for="prof-title">Professional title</label>
            <input id="prof-title" name="professionalTitle" class="field" maxlength="100" placeholder="e.g. Marketing Specialist" value="${esc(p.professionalTitle || '')}" aria-required="true">
          </div>
          <div class="field-block">
            <label class="field-label required" for="prof-field">Professional field</label>
            <input id="prof-field" name="professionalField" class="field" maxlength="100" placeholder="e.g. Finance" value="${esc(p.professionalField || '')}" aria-required="true">
          </div>
          <div class="field-block">
            <label class="field-label" for="prof-industry">Industry</label>
            <select id="prof-industry" name="field" class="field">
              ${industryOptions.map(ind => `<option value="${esc(ind)}" ${ind === currentIndustry ? 'selected' : ''}>${esc(ind)}</option>`).join('')}
            </select>
          </div>
        </div>

        <h3 style="font-size:14px;margin:18px 0 10px">Skills <span class="req" aria-hidden="true">*</span></h3>
        ${window.Worksemble.UI.skillPills(Catalog.SKILLS, skillEntries.map(s => s.name))}

        <h3 style="font-size:14px;margin:18px 0 10px">Education</h3>
        <div class="grid-2">
          <div class="field-block">
            <label class="field-label required" for="prof-edu">Highest education level</label>
            <select id="prof-edu" name="educationLevel" class="field" aria-required="true">
              ${['', ...Catalog.EDUCATION_LEVELS].map(lv => `<option value="${esc(lv)}" ${lv === (p.educationLevel || '') ? 'selected' : ''}>${lv ? esc(lv) : 'Not specified'}</option>`).join('')}
            </select>
          </div>
          <div class="field-block">
            <label class="field-label" for="prof-degree">Degree</label>
            <input id="prof-degree" name="degree" class="field" maxlength="120" value="${esc(p.degree || '')}">
          </div>
          <div class="field-block">
            <label class="field-label" for="prof-study">Field of study</label>
            <input id="prof-study" name="fieldOfStudy" class="field" maxlength="120" value="${esc(p.fieldOfStudy || '')}">
          </div>
          <div class="field-block">
            <label class="field-label" for="prof-spec">Specialization</label>
            <input id="prof-spec" name="specialization" class="field" maxlength="120" value="${esc(p.specialization || '')}">
          </div>
        </div>

        <h3 style="font-size:14px;margin:18px 0 10px">Certifications &amp; interests</h3>
        <div class="field-block">
          <label class="field-label" for="prof-certs">Certifications (one per line)</label>
          <textarea id="prof-certs" name="certifications" class="field" style="min-height:72px">${esc(certificationLines.join('\n'))}</textarea>
        </div>
        <div class="field-block">
          <label class="field-label" for="prof-interests">Interests (comma separated)</label>
          <input id="prof-interests" name="interests" class="field" value="${esc(interestText)}">
        </div>

        <div class="row" style="margin-top:14px">
          <button type="submit" class="btn">${icon('check', 14)} Save profile</button>
        </div>
      </form>
    `;

    return `
      ${pageHeader(
        'Account / Profile',
        'My Profile',
        'Your Worksemble account and workspace profile — loaded from Firebase.',
        `<button type="button" class="btn secondary" data-route="${homeRoute}">${icon('home', 15)} ${isEmployee ? 'My Home' : 'Admin Home'}</button>`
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
                <span class="badge ${verified ? 'success' : 'red'}">${verified ? 'Email verified' : 'Email not verified'}</span>
              </div>
              <h2 style="margin:8px 0 3px;font-size:21px">${esc(p.displayName || 'Workspace member')}</h2>
              <div style="color:var(--muted);font-size:13.5px">${esc(p.roleTitle || roleLabel(role))} · ${esc(org.name || 'Workspace')}</div>
            </div>
          </div>
          <div class="grid-2">
            ${infoBox('Username', '@' + (p.username || '—'))}
            ${infoBox('Email', p.email || '—')}
            ${infoBox('Account type', accountTypeLabel(accountType))}
            ${infoBox('Field / Industry', org.industry || p.field || '—')}
            ${infoBox('Team size', org.teamSize || p.teamSize || '—')}
            ${infoBox('Workspace role', roleLabel(role))}
            ${infoBox('Member since', p.joinedAt ? fmtLong(p.joinedAt) : '—')}
            ${infoBox('Workspace ID', (state.cloud && state.cloud.orgId) || '—')}
          </div>
        </section>
        ${detailsForm}
        </div>
        <div class="stack">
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
      ['trainingAssigned', 'Training Assignments & Deadlines'],
      ['scheduleChanges', 'Calendar Events & Schedule Updates'],
      ['taskDeadlines', 'Workload Task Reminders'],
      ['spaceAnnouncements', 'Space Announcements']
    ];
    const languages = ['English (EN)', 'Greek (EL — Demo Label)'];
    const currentLanguage = org.language || 'English (EN)';

    const orgFormCard = canEditOrg ? `
      <form id="settings-org-form" class="card">
        <div class="card-head">
          <div><h3>Workspace details</h3><p>Edit your organization profile — saved to Cloud Firestore</p></div>
          <span class="badge success">${icon('shield', 12)} Editable</span>
        </div>
        <div class="grid-2">
          <div class="field-block">
            <label class="field-label" for="cloud-org-name">Workspace name</label>
            <input id="cloud-org-name" name="name" class="field" required minlength="2" maxlength="100" value="${esc(org.name || '')}">
          </div>
          <div class="field-block">
            <label class="field-label" for="cloud-org-industry">Field / Industry</label>
            <select id="cloud-org-industry" name="industry" class="field">
              ${industryOptions.map(ind => `<option value="${esc(ind)}" ${ind === currentIndustry ? 'selected' : ''}>${esc(ind)}</option>`).join('')}
            </select>
          </div>
          <div class="field-block">
            <label class="field-label" for="cloud-org-tz">Default timezone</label>
            <input id="cloud-org-tz" name="timezone" class="field" maxlength="80" value="${esc(org.timezone || '')}" placeholder="e.g., Europe/Athens">
          </div>
          <div class="field-block">
            <label class="field-label">Account type &amp; workspace ID</label>
            <div class="field" style="display:flex;align-items:center;gap:8px;background:var(--bg)">
              <span class="badge ${accountType === 'individual' ? 'yellow' : 'blue'}">${esc(accountTypeLabel(accountType))}</span>
              <code class="ah-code">${esc((state.cloud && state.cloud.orgId) || '—')}</code>
            </div>
          </div>
        </div>
        <div class="row" style="margin-top:12px">
          <button type="submit" class="btn">${icon('check', 14)} Save workspace details</button>
        </div>
      </form>
    ` : `
      <section class="card">
        <div class="card-head">
          <div><h3>Workspace details</h3><p>Stored in Cloud Firestore</p></div>
        </div>
        <div class="grid-2">
          ${infoBox('Workspace name', org.name || '—')}
          ${infoBox('Account type', accountTypeLabel(accountType))}
          ${infoBox('Field / Industry', currentIndustry || '—')}
          ${infoBox('Team size', org.teamSize || p.teamSize || '—')}
          ${infoBox('Your role', roleLabel(membershipRole))}
          ${infoBox('Workspace ID', (state.cloud && state.cloud.orgId) || '—')}
        </div>
        <div class="ah-module-note" style="margin-top:14px">
          ${icon('shield', 14)}
          <span>Workspace details, departments, teams and notification preferences can only be changed by a workspace owner or admin.</span>
        </div>
      </section>
    `;

    const departmentsCard = `
      <section class="card">
        <div class="card-head">
          <div><h3>Departments</h3><p>${depts.length} of 25 used${canEditOrg ? ' · stored on your workspace' : ''}</p></div>
        </div>
        <div class="filter-pills" style="margin-bottom:14px">
          ${depts.length
            ? depts.map(d => `<span class="badge blue">${esc(d)}</span>`).join('')
            : '<span style="font-size:12.5px;color:var(--muted)">No departments saved yet.</span>'}
        </div>
        ${canEditOrg ? `
          <form id="settings-add-dept-form" class="row">
            <input name="department" class="field" placeholder="New department name..." required maxlength="60" aria-label="New department name">
            <button type="submit" class="btn sm" ${depts.length >= 25 ? 'disabled' : ''}>${icon('plus', 14)} Add</button>
          </form>
          ${depts.length >= 25 ? '<div style="font-size:12px;color:var(--muted);margin-top:8px">Maximum of 25 departments reached.</div>' : ''}
        ` : ''}
      </section>
    `;

    const teamsCard = `
      <section class="card">
        <div class="card-head">
          <div><h3>Teams &amp; Sites</h3><p>${teams.length} of 30 used${canEditOrg ? ' · stored on your workspace' : ''}</p></div>
        </div>
        <div class="filter-pills" style="margin-bottom:14px">
          ${teams.length
            ? teams.map(t => `<span class="badge yellow">${esc(t)}</span>`).join('')
            : '<span style="font-size:12.5px;color:var(--muted)">No teams saved yet.</span>'}
        </div>
        ${canEditOrg ? `
          <form id="settings-add-team-form" class="row">
            <input name="team" class="field" placeholder="New team or site name..." required maxlength="60" aria-label="New team name">
            <button type="submit" class="btn sm" ${teams.length >= 30 ? 'disabled' : ''}>${icon('plus', 14)} Add</button>
          </form>
          ${teams.length >= 30 ? '<div style="font-size:12px;color:var(--muted);margin-top:8px">Maximum of 30 teams reached.</div>' : ''}
        ` : ''}
      </section>
    `;

    const preferencesCard = `
      <section class="card">
        <div class="card-head">
          <div><h3>Notifications &amp; language</h3><p>${canEditOrg ? 'Workspace preferences saved to Firestore' : 'Workspace preferences (owner/admin only)'}</p></div>
        </div>
        ${prefsList.map(([k, lbl]) => `
          <label class="list-row" style="cursor:${canEditOrg ? 'pointer' : 'default'}">
            <span><strong>${lbl}</strong></span>
            <input type="checkbox" data-action="toggle-notif-pref" data-key="${k}" ${notifPrefs[k] ? 'checked' : ''} ${canEditOrg ? '' : 'disabled'} style="width:18px;height:18px;accent-color:var(--blue)">
          </label>
        `).join('')}
        <div class="list-row">
          <div class="row-meta"><strong>Display language</strong><small>Workspace interface language</small></div>
          ${canEditOrg
            ? `<select class="field" style="max-width:220px" data-action="change-language" aria-label="Display language">
                ${languages.map(l => `<option value="${esc(l)}" ${l === currentLanguage ? 'selected' : ''}>${esc(l)}</option>`).join('')}
                ${languages.includes(currentLanguage) ? '' : `<option value="${esc(currentLanguage)}" selected>${esc(currentLanguage)}</option>`}
              </select>`
            : `<span class="badge blue">${esc(currentLanguage)}</span>`}
        </div>
        ${!canEditOrg ? '<div style="font-size:12px;color:var(--muted);margin-top:8px">Only workspace owners and admins can change notification preferences and language.</div>' : ''}
      </section>
    `;

    const phase = Store.computePhase();
    const phaseCard = canEditOrg ? `
      <form id="settings-phase-form" class="card">
        <div class="card-head">
          <div><h3>Phases &amp; levels</h3><p>Workspace phases start from your Team's creation date</p></div>
          <span class="badge blue">${esc(phase.label)}</span>
        </div>
        <div class="list-row">
          <span>Current phase window</span>
          <strong>${esc(phase.startsAt)} → ${esc(phase.endsAt)}</strong>
        </div>
        <div class="field-block">
          <label class="field-label" for="cloud-phase-months">Phase length (months)</label>
          <input id="cloud-phase-months" name="phaseMonths" type="number" min="1" max="12" class="field" value="${phase.months}">
        </div>
        <div style="font-size:12px;color:var(--muted);margin-bottom:10px">
          Levels are per user: every member starts at Level 1 and earns points from completed trainings (10), completed tasks (5), acquired skills (15), completed goals (20) and certifications (20). 100 points = 1 level.
        </div>
        <button type="submit" class="btn">${icon('check', 14)} Save phase length</button>
      </form>
    ` : '';

    return `
      ${pageHeader(
        'Account / Settings',
        'Workspace & Account Settings',
        'Manage your appearance, workspace details, departments and notification preferences — stored live in Firebase.'
      )}
      <div class="split-main">
        <div class="stack">
          <section class="card">
            <div class="card-head">
              <div><h3>Account &amp; security</h3><p>Managed by Firebase Authentication</p></div>
            </div>
            <div class="list-row">
              <div class="row-meta"><strong>Email address</strong><small>${esc(p.email || '—')}</small></div>
              <span class="badge ${verified ? 'success' : 'red'}">${verified ? 'Verified' : 'Not verified'}</span>
            </div>
            <div class="list-row">
              <div class="row-meta"><strong>Username</strong><small>@${esc(p.username || '—')}</small></div>
            </div>
            <div class="list-row">
              <div class="row-meta"><strong>Password</strong><small>Send a secure reset link to your email to change it.</small></div>
              <button type="button" class="btn secondary sm" data-action="send-password-reset">${icon('send', 14)} Send reset email</button>
            </div>
            ${!verified ? `
              <div class="list-row">
                <div class="row-meta"><strong>Email verification</strong><small>Your workspace is active; verifying unlocks invitation features.</small></div>
                <button type="button" class="btn secondary sm" data-action="resend-verification">${icon('send', 14)} Resend verification</button>
              </div>
            ` : ''}
          </section>

          ${orgFormCard}

          <div class="grid-2">
            ${departmentsCard}
            ${teamsCard}
          </div>
          ${phaseCard}
        </div>

        <div class="stack">
          <section class="card">
            <div class="card-head">
              <div><h3>Appearance</h3><p>Interface theme for this browser session</p></div>
            </div>
            <div class="list-row">
              <div class="row-meta"><strong>Color theme</strong><small>Switch between Light and Dark interface</small></div>
              <button type="button" class="btn secondary sm" data-action="toggle-theme">
                ${icon(state.theme === 'dark' ? 'sun' : 'moon', 14)} ${state.theme === 'dark' ? 'Switch to Light' : 'Switch to Dark'}
              </button>
            </div>
          </section>
          ${preferencesCard}
          <section class="card">
            <div class="card-head">
              <div><h3>Session</h3><p>Live workspace connection</p></div>
            </div>
            <div class="stack" style="gap:10px">
              <button type="button" class="btn secondary full" data-action="refresh-workspace">${icon('rotate', 15)} Refresh workspace data</button>
              <button type="button" class="btn danger full" data-action="sign-out">${icon('logout', 15)} Sign out</button>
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
    const meta = UI.ROUTE_TITLES[route] || { group: 'Workspace', label: 'Module' };
    const isEmployee = state.role === 'employee';
    const homeRoute = isEmployee ? 'employee_hub' : 'admin_home';
    return `
      ${pageHeader(meta.group, meta.label, 'Not connected to Firebase yet.')}
      <div class="card">
        <div class="empty-state ah-unavailable">
          <span class="ah-empty-icon lg">${icon('lock', 24)}</span>
          <strong>${esc(meta.label)} isn't live in this workspace yet</strong>
          <span>Your account, profile and Admin Home are stored in Firebase, but this module hasn't been connected to your organization's live data yet. In live mode no sample data is shown here, so nothing on this screen is simulated.</span>
          <div class="row wrap" style="justify-content:center;margin-top:6px">
            <button type="button" class="btn" data-route="${homeRoute}">${icon('home', 15)} ${isEmployee ? 'Back to My Home' : 'Back to Admin Home'}</button>
            <button type="button" class="btn secondary" data-route="profile">${icon('profile', 15)} View Profile</button>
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
        `${org.name || 'Workspace'} · Employee Workspace`,
        `Welcome, ${first}`,
        'You are signed in to your organization.'
      )}
      <div class="card empty-state">
        <strong>Employee Home is temporarily unavailable</strong>
        <span>Refresh the page to reload your workspace modules.</span>
      </div>
    `;
  }

  return {
    roleLabel,
    accountTypeLabel,
    renderAdminHome,
    verificationBanner,
    profileCompletionBanner,
    profileMissingFields,
    renderProfile,
    renderSettings,
    renderUnavailable,
    renderEmployeeHome,
    buildDemoDashboard
  };
})();
