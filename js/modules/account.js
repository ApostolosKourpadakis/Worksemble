/* Worksemble Account Module: Profile & Settings */
import { tr, trv, languagePicker } from '../i18n/i18n.ts';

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
        tr('Account / Profile'),
        tr('My Profile'),
        isEmployee
          ? tr('Your personal workspace details, development progress, and active responsibilities.')
          : tr('Administrator account details and organization oversight overview.'),
        `<button type="button" class="btn secondary" data-route="settings">${icon('settings', 15)} ${tr('Edit Preferences')}</button>`
      )}

      <div class="split-main">
        <div class="card">
          <div class="row wrap" style="gap:16px;margin-bottom:20px">
            ${avatar(user, 68)}
            <div>
              <span class="badge ${isEmployee ? 'yellow' : 'blue'}">${isEmployee ? esc(trv(user.roleLevel)) : tr('Workspace Administrator')}</span>
              <h2 style="margin:6px 0 3px;font-size:21px">${esc(user.name)}</h2>
              <div style="color:var(--muted);font-size:13.5px">${esc(user.title)} · ${esc(user.department)}</div>
            </div>
          </div>

          <div class="grid-2">
            <div style="padding:12px;background:var(--bg);border-radius:10px;border:1px solid var(--border)">
              <div style="font-size:11px;color:var(--muted);text-transform:uppercase;font-weight:700">${tr('Email')}</div>
              <div style="margin-top:4px;font-weight:600">${esc(user.email)}</div>
            </div>
            <div style="padding:12px;background:var(--bg);border-radius:10px;border:1px solid var(--border)">
              <div style="font-size:11px;color:var(--muted);text-transform:uppercase;font-weight:700">${tr('Phone')}</div>
              <div style="margin-top:4px;font-weight:600">${esc(user.phone)}</div>
            </div>
            <div style="padding:12px;background:var(--bg);border-radius:10px;border:1px solid var(--border)">
              <div style="font-size:11px;color:var(--muted);text-transform:uppercase;font-weight:700">${tr('Location')}</div>
              <div style="margin-top:4px;font-weight:600">${esc(user.location)}</div>
            </div>
            <div style="padding:12px;background:var(--bg);border-radius:10px;border:1px solid var(--border)">
              <div style="font-size:11px;color:var(--muted);text-transform:uppercase;font-weight:700">${tr('Organization')}</div>
              <div style="margin-top:4px;font-weight:600">${esc(state.organization.name)}</div>
            </div>
          </div>
        </div>

        <div class="stack">
          ${isEmployee ? `
            <div class="card">
              <div class="card-head">
                <div>
                  <h3>${tr('Personal Development Snapshot')}</h3>
                  <p>${tr('Connected to Growth & Training')}</p>
                </div>
              </div>
              <div class="row between" style="margin-bottom:6px;font-size:13px">
                <span>${tr('Assigned Trainings Completed')}</span>
                <strong>${prog.completed}/${prog.total} (${prog.pct}%)</strong>
              </div>
              <div class="progress ${prog.pct === 100 ? 'success' : ''}" style="margin-bottom:14px"><span style="width:${prog.pct}%"></span></div>
              <div class="row between" style="font-size:13px;margin-bottom:14px">
                <span>${tr('Open Workload Tasks')}</span>
                <strong>${tasks.filter(t => t.status !== 'done').length}</strong>
              </div>
              <button type="button" class="btn full secondary" data-route="growth">${tr('Open Growth Profile')}</button>
            </div>
          ` : `
            <div class="card">
              <div class="card-head">
                <div>
                  <h3>${tr('Administrator Overview')}</h3>
                  <p>${tr('Active workspace governance summary')}</p>
                </div>
              </div>
              <div class="list-row"><span>${tr('Managed Employees')}</span><strong>${state.employees.length}</strong></div>
              <div class="list-row"><span>${tr('Published Trainings')}</span><strong>${state.trainings.filter(t => t.status === 'published').length}</strong></div>
              <div class="list-row"><span>${tr('Shared Spaces')}</span><strong>${state.spaces.length}</strong></div>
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
      { id: 'account', label: tr('Personal Account') },
      ...(!isEmployee ? [
        { id: 'workspace', label: tr('Workspace & Organization') },
        { id: 'teams', label: tr('Departments & Teams') },
        { id: 'permissions', label: tr('Roles & Permissions') }
      ] : []),
      { id: 'preferences', label: tr('Notifications & Privacy') }
    ];

    return `
      ${pageHeader(
        tr('Account / Settings'),
        tr('Workspace & Account Settings'),
        tr('Organized configuration across personal preferences, workspace details, organizational units, and access control.')
      )}

      <div class="tabs" style="margin-bottom:16px">
        ${tabs.map(t => `
          <button type="button" class="tab-btn ${effectiveTab === t.id ? 'active' : ''}" data-action="select-settings-tab" data-tab="${t.id}">${esc(t.label)}</button>
        `).join('')}
      </div>

      ${effectiveTab === 'account' ? `
        <div class="card" style="max-width:680px">
          <div class="card-head"><div><h3>${tr('Personal Account & Appearance')}</h3><p>${tr('Customize how Worksemble looks and feels for you')}</p></div></div>
          <div class="list-row">
            <div>
              <strong>${tr('Color Theme')}</strong>
              <small style="display:block;color:var(--muted)">${tr('Switch between Light and Dark interface')}</small>
            </div>
            <button type="button" class="btn secondary sm" data-action="toggle-theme">
              ${icon(state.theme === 'dark' ? 'sun' : 'moon', 14)} ${state.theme === 'dark' ? tr('Switch to Light') : tr('Switch to Dark')}
            </button>
          </div>
          <div class="list-row">
            <div>
              <strong>${tr('Display language')}</strong>
              <small style="display:block;color:var(--muted)">${tr('Only changes what you see on this device')}</small>
            </div>
            ${languagePicker('settings-language')}
          </div>
        </div>
      ` : ''}

      ${effectiveTab === 'workspace' ? `
        <div class="card" style="max-width:680px">
          <div class="card-head"><div><h3>${tr('Organization Configuration')}</h3><p>${tr('Adapt Worksemble to your industry and company structure')}</p></div></div>
          <form id="settings-org-form">
            <div class="field-block">
              <label class="field-label" for="org-name">${tr('Organization Name')}</label>
              <input id="org-name" name="name" class="field" value="${esc(state.organization.name)}" required>
            </div>
            <div class="field-block">
              <label class="field-label" for="org-industry">${tr('Industry Profile')}</label>
              <select id="org-industry" name="industry" class="field">
                ${[
                  'Multi-Site Operations & Services',
                  'Hospitality & Accommodation',
                  'Restaurants, Cafes & Food Service',
                  'Retail & Commercial',
                  'Office & Professional Services'
                ].map(ind => `<option ${state.organization.industry === ind ? 'selected' : ''} value="${ind}">${trv(ind)}</option>`).join('')}
              </select>
            </div>
            <div class="field-block">
              <label class="field-label" for="org-tz">${tr('Default Timezone')}</label>
              <input id="org-tz" name="timezone" class="field" value="${esc(state.organization.timezone)}">
            </div>
            <button type="submit" class="btn">${icon('check', 14)} ${tr('Save Organization Settings')}</button>
          </form>
        </div>
      ` : ''}

      ${effectiveTab === 'teams' ? `
        <div class="grid-2">
          <div class="card">
            <div class="card-head"><div><h3>${tr('Departments')}</h3><p>${tr('Organizational divisions')}</p></div></div>
            <div class="filter-pills" style="margin-bottom:14px">
              ${state.organization.departments.map(d => `<span class="badge blue">${esc(d)}</span>`).join('')}
            </div>
            <form id="settings-add-dept-form" class="row">
              <input name="department" class="field" placeholder="${tr('New department name...')}" required>
              <button type="submit" class="btn sm">${icon('plus', 14)} ${tr('Add')}</button>
            </form>
          </div>
          <div class="card">
            <div class="card-head"><div><h3>${tr('Teams & Sites')}</h3><p>${tr('Operational groups')}</p></div></div>
            <div class="filter-pills" style="margin-bottom:14px">
              ${state.organization.teams.map(t => `<span class="badge yellow">${esc(t)}</span>`).join('')}
            </div>
            <form id="settings-add-team-form" class="row">
              <input name="team" class="field" placeholder="${tr('New team name...')}" required>
              <button type="submit" class="btn sm">${icon('plus', 14)} ${tr('Add')}</button>
            </form>
          </div>
        </div>
      ` : ''}

      ${effectiveTab === 'permissions' ? `
        <div class="card">
          <div class="card-head">
            <div>
              <h3>${tr('Role-Based Access & GDPR Privacy Boundaries')}</h3>
              <p>${tr('Clear separation between public company info, team spaces, personal records, and administrator-only data')}</p>
            </div>
          </div>
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>${tr('Capability / Data Layer')}</th>
                  <th>${tr('Admin')}</th>
                  <th>${tr('Team Lead')}</th>
                  <th>${tr('Employee')}</th>
                </tr>
              </thead>
              <tbody>
                <tr><td>${tr('Training Builder & Template Publishing')}</td><td>${tr('Full Access')}</td><td>${tr('View & Suggest')}</td><td>${tr('Assigned Player Only')}</td></tr>
                <tr><td>${tr('Member Compensation & HR Notes')}</td><td>${tr('Access-Controlled')}</td><td>${tr('Hidden')}</td><td>${tr('Hidden')}</td></tr>
                <tr><td>${tr('Shared Spaces & Announcements')}</td><td>${tr('Create & Manage Spaces')}</td><td>${tr('Post to Team Space')}</td><td>${tr('Read & Board Notes')}</td></tr>
                <tr><td>${tr('Business Metrics & Reporting Exports')}</td><td>${tr('Full Access')}</td><td>${tr('Team Scope')}</td><td>${tr('Hidden')}</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      ` : ''}

      ${effectiveTab === 'preferences' ? `
        <div class="card" style="max-width:680px">
          <div class="card-head"><div><h3>${tr('Notifications & Demo Data Controls')}</h3><p>${tr('Manage alert categories and local browser persistence')}</p></div></div>
          ${[
            ['trainingAssigned', tr('Training Assignments & Deadlines')],
            ['scheduleChanges', tr('Calendar Events & Schedule Updates')],
            ['taskDeadlines', tr('Workload Task Reminders')],
            ['spaceAnnouncements', tr('Space Announcements')]
          ].map(([k, lbl]) => `
            <label class="list-row" style="cursor:pointer">
              <span><strong>${lbl}</strong></span>
              <input type="checkbox" data-action="toggle-notif-pref" data-key="${k}" ${state.notifPrefs[k] ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--blue)">
            </label>
          `).join('')}
          <div style="margin-top:18px;padding-top:16px;border-top:1px solid var(--border)" class="row between wrap">
            <div>
              <strong>${tr('Reset Demo Workspace')}</strong>
              <small style="display:block;color:var(--muted)">${tr('Restore original sample data and clear local changes')}</small>
            </div>
            <button type="button" class="btn danger sm" data-action="reset-demo-data">${icon('rotate', 14)} ${tr('Reset Demo')}</button>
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
