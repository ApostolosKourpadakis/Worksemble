/* Worksemble Account Module: Profile & Settings */
window.Worksemble = window.Worksemble || {};

window.Worksemble.Account = (() => {
  const { Store, UI } = window.Worksemble;
  const { esc, icon, avatar, pageHeader } = UI;

  /* =========================================================
     1. PROFILE SUBMODULE
     ========================================================= */
  function renderProfile(state) {
    const isEmployee = state.role === 'employee';
    const user = isEmployee ? Store.getActiveEmployee() : state.adminProfile;
    const prog = isEmployee ? Store.getEmployeeTrainingProgress(user.id) : null;
    const tasks = isEmployee ? state.tasks.filter(t => t.assigneeId === user.id) : [];

    return `
      ${pageHeader(
        'Account / Profile',
        'My Profile',
        isEmployee
          ? 'Your personal workspace details, development progress, and active responsibilities.'
          : 'Administrator account details and organization oversight overview.',
        `<button type="button" class="btn secondary" data-route="settings">${icon('settings', 15)} Edit Preferences</button>`
      )}

      <div class="split-main">
        <div class="card">
          <div class="row wrap" style="gap:16px;margin-bottom:20px">
            ${avatar(user, 68)}
            <div>
              <span class="badge ${isEmployee ? 'yellow' : 'blue'}">${isEmployee ? esc(user.roleLevel) : 'Workspace Administrator'}</span>
              <h2 style="margin:6px 0 3px;font-size:21px">${esc(user.name)}</h2>
              <div style="color:var(--muted);font-size:13.5px">${esc(user.title)} · ${esc(user.department)}</div>
            </div>
          </div>

          <div class="grid-2">
            <div style="padding:12px;background:var(--bg);border-radius:10px;border:1px solid var(--border)">
              <div style="font-size:11px;color:var(--muted);text-transform:uppercase;font-weight:700">Email</div>
              <div style="margin-top:4px;font-weight:600">${esc(user.email)}</div>
            </div>
            <div style="padding:12px;background:var(--bg);border-radius:10px;border:1px solid var(--border)">
              <div style="font-size:11px;color:var(--muted);text-transform:uppercase;font-weight:700">Phone</div>
              <div style="margin-top:4px;font-weight:600">${esc(user.phone)}</div>
            </div>
            <div style="padding:12px;background:var(--bg);border-radius:10px;border:1px solid var(--border)">
              <div style="font-size:11px;color:var(--muted);text-transform:uppercase;font-weight:700">Location</div>
              <div style="margin-top:4px;font-weight:600">${esc(user.location)}</div>
            </div>
            <div style="padding:12px;background:var(--bg);border-radius:10px;border:1px solid var(--border)">
              <div style="font-size:11px;color:var(--muted);text-transform:uppercase;font-weight:700">Organization</div>
              <div style="margin-top:4px;font-weight:600">${esc(state.organization.name)}</div>
            </div>
          </div>
        </div>

        <div class="stack">
          ${isEmployee ? `
            <div class="card">
              <div class="card-head">
                <div>
                  <h3>Personal Development Snapshot</h3>
                  <p>Connected to Growth & Training</p>
                </div>
              </div>
              <div class="row between" style="margin-bottom:6px;font-size:13px">
                <span>Assigned Trainings Completed</span>
                <strong>${prog.completed}/${prog.total} (${prog.pct}%)</strong>
              </div>
              <div class="progress ${prog.pct === 100 ? 'success' : ''}" style="margin-bottom:14px"><span style="width:${prog.pct}%"></span></div>
              <div class="row between" style="font-size:13px;margin-bottom:14px">
                <span>Open Workload Tasks</span>
                <strong>${tasks.filter(t => t.status !== 'done').length}</strong>
              </div>
              <button type="button" class="btn full secondary" data-route="growth">Open Growth Profile</button>
            </div>
          ` : `
            <div class="card">
              <div class="card-head">
                <div>
                  <h3>Administrator Overview</h3>
                  <p>Active workspace governance summary</p>
                </div>
              </div>
              <div class="list-row"><span>Managed Employees</span><strong>${state.employees.length}</strong></div>
              <div class="list-row"><span>Published Trainings</span><strong>${state.trainings.filter(t => t.status === 'published').length}</strong></div>
              <div class="list-row"><span>Shared Spaces</span><strong>${state.spaces.length}</strong></div>
            </div>
          `}
        </div>
      </div>
    `;
  }

  /* =========================================================
     2. SETTINGS SUBMODULE
     ========================================================= */
  function renderSettings(state) {
    const isEmployee = state.role === 'employee';
    const tab = state.ui.settingsTab || 'account';
    const effectiveTab = isEmployee && ['workspace', 'teams', 'permissions'].includes(tab) ? 'account' : tab;

    const tabs = [
      { id: 'account', label: 'Personal Account' },
      ...(!isEmployee ? [
        { id: 'workspace', label: 'Workspace & Organization' },
        { id: 'teams', label: 'Departments & Teams' },
        { id: 'permissions', label: 'Roles & Permissions' }
      ] : []),
      { id: 'preferences', label: 'Notifications & Privacy' }
    ];

    return `
      ${pageHeader(
        'Account / Settings',
        'Workspace & Account Settings',
        'Organized configuration across personal preferences, workspace details, organizational units, and access control.'
      )}

      <div class="tabs" style="margin-bottom:16px">
        ${tabs.map(t => `
          <button type="button" class="tab-btn ${effectiveTab === t.id ? 'active' : ''}" data-action="select-settings-tab" data-tab="${t.id}">${esc(t.label)}</button>
        `).join('')}
      </div>

      ${effectiveTab === 'account' ? `
        <div class="card" style="max-width:680px">
          <div class="card-head"><div><h3>Personal Account & Appearance</h3><p>Customize how Worksemble looks and feels for you</p></div></div>
          <div class="list-row">
            <div>
              <strong>Color Theme</strong>
              <small style="display:block;color:var(--muted)">Switch between Light and Dark interface</small>
            </div>
            <button type="button" class="btn secondary sm" data-action="toggle-theme">
              ${icon(state.theme === 'dark' ? 'sun' : 'moon', 14)} ${state.theme === 'dark' ? 'Switch to Light' : 'Switch to Dark'}
            </button>
          </div>
          <div class="list-row">
            <div>
              <strong>Display Language</strong>
              <small style="display:block;color:var(--muted)">Current workspace interface language</small>
            </div>
            <select class="field" style="max-width:200px" data-action="change-language">
              <option ${state.organization.language === 'English (EN)' ? 'selected' : ''}>English (EN)</option>
              <option ${state.organization.language === 'Greek (EL — Demo Label)' ? 'selected' : ''}>Greek (EL — Demo Label)</option>
            </select>
          </div>
        </div>
      ` : ''}

      ${effectiveTab === 'workspace' ? `
        <div class="card" style="max-width:680px">
          <div class="card-head"><div><h3>Organization Configuration</h3><p>Adapt Worksemble to your industry and company structure</p></div></div>
          <form id="settings-org-form">
            <div class="field-block">
              <label class="field-label" for="org-name">Organization Name</label>
              <input id="org-name" name="name" class="field" value="${esc(state.organization.name)}" required>
            </div>
            <div class="field-block">
              <label class="field-label" for="org-industry">Industry Profile</label>
              <select id="org-industry" name="industry" class="field">
                ${[
                  'Multi-Site Operations & Services',
                  'Hospitality & Accommodation',
                  'Restaurants, Cafes & Food Service',
                  'Retail & Commercial',
                  'Office & Professional Services'
                ].map(ind => `<option ${state.organization.industry === ind ? 'selected' : ''}>${ind}</option>`).join('')}
              </select>
            </div>
            <div class="field-block">
              <label class="field-label" for="org-tz">Default Timezone</label>
              <input id="org-tz" name="timezone" class="field" value="${esc(state.organization.timezone)}">
            </div>
            <button type="submit" class="btn">${icon('check', 14)} Save Organization Settings</button>
          </form>
        </div>
      ` : ''}

      ${effectiveTab === 'teams' ? `
        <div class="grid-2">
          <div class="card">
            <div class="card-head"><div><h3>Departments</h3><p>Organizational divisions</p></div></div>
            <div class="filter-pills" style="margin-bottom:14px">
              ${state.organization.departments.map(d => `<span class="badge blue">${esc(d)}</span>`).join('')}
            </div>
            <form id="settings-add-dept-form" class="row">
              <input name="department" class="field" placeholder="New department name..." required>
              <button type="submit" class="btn sm">${icon('plus', 14)} Add</button>
            </form>
          </div>
          <div class="card">
            <div class="card-head"><div><h3>Teams & Sites</h3><p>Operational groups</p></div></div>
            <div class="filter-pills" style="margin-bottom:14px">
              ${state.organization.teams.map(t => `<span class="badge yellow">${esc(t)}</span>`).join('')}
            </div>
            <form id="settings-add-team-form" class="row">
              <input name="team" class="field" placeholder="New team name..." required>
              <button type="submit" class="btn sm">${icon('plus', 14)} Add</button>
            </form>
          </div>
        </div>
      ` : ''}

      ${effectiveTab === 'permissions' ? `
        <div class="card">
          <div class="card-head">
            <div>
              <h3>Role-Based Access & GDPR Privacy Boundaries</h3>
              <p>Clear separation between public company info, team spaces, personal records, and administrator-only data</p>
            </div>
          </div>
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>Capability / Data Layer</th>
                  <th>Admin</th>
                  <th>Team Lead</th>
                  <th>Employee</th>
                </tr>
              </thead>
              <tbody>
                <tr><td>Training Builder & Template Publishing</td><td>Full Access</td><td>View & Suggest</td><td>Assigned Player Only</td></tr>
                <tr><td>Member Compensation & HR Notes</td><td>Access-Controlled</td><td>Hidden</td><td>Hidden</td></tr>
                <tr><td>Shared Spaces & Announcements</td><td>Create & Manage Spaces</td><td>Post to Team Space</td><td>Read & Board Notes</td></tr>
                <tr><td>Business Metrics & Reporting Exports</td><td>Full Access</td><td>Team Scope</td><td>Hidden</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      ` : ''}

      ${effectiveTab === 'preferences' ? `
        <div class="card" style="max-width:680px">
          <div class="card-head"><div><h3>Notifications & Demo Data Controls</h3><p>Manage alert categories and local browser persistence</p></div></div>
          ${[
            ['trainingAssigned', 'Training Assignments & Deadlines'],
            ['scheduleChanges', 'Calendar Events & Schedule Updates'],
            ['taskDeadlines', 'Workload Task Reminders'],
            ['spaceAnnouncements', 'Space Announcements']
          ].map(([k, lbl]) => `
            <label class="list-row" style="cursor:pointer">
              <span><strong>${lbl}</strong></span>
              <input type="checkbox" data-action="toggle-notif-pref" data-key="${k}" ${state.notifPrefs[k] ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--blue)">
            </label>
          `).join('')}
          <div style="margin-top:18px;padding-top:16px;border-top:1px solid var(--border)" class="row between wrap">
            <div>
              <strong>Reset Demo Workspace</strong>
              <small style="display:block;color:var(--muted)">Restore original sample data and clear local changes</small>
            </div>
            <button type="button" class="btn danger sm" data-action="reset-demo-data">${icon('rotate', 14)} Reset Demo</button>
          </div>
        </div>
      ` : ''}
    `;
  }

  return {
    renderProfile,
    renderSettings
  };
})();
