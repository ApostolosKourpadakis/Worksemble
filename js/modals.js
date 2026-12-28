/* Worksemble Modal Dialogs & Mobile More Menu */
import { tr, trv } from './i18n/i18n.ts';
import { finishedModal } from './modules/look-view.ts';
import { accessModal, requestModal, workspacesModal } from './cloud/joining-view.ts';

window.Worksemble = window.Worksemble || {};

window.Worksemble.Modals = (() => {
  const { Store, UI, Schedule } = window.Worksemble;
  const { esc, icon, avatar } = UI;

  function shell(title, subtitle, bodyHtml, large = false) {
    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <section class="modal ${large ? 'lg' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
          <div class="modal-head">
            <div>
              <h2>${esc(title)}</h2>
              ${subtitle ? `<p>${esc(subtitle)}</p>` : ''}
            </div>
            <button type="button" class="icon-btn" data-action="close-modal" aria-label="${tr('Close modal')}">
              ${icon('close', 18)}
            </button>
          </div>
          <div class="modal-body">${bodyHtml}</div>
        </section>
      </div>
    `;
  }

  function render(state) {
    if (state.mobileMoreOpen) {
      return renderMobileMoreModal(state);
    }
    const m = state.modal;
    if (!m) return '';

    switch (m.type) {
      case 'search': return renderSearchModal(state);
      case 'finished': return finishedModal(m);
      case 'access': return accessModal(state, shell, m.id);
      case 'join_request': return requestModal(state, shell, m.id);
      case 'workspaces': return workspacesModal(state, shell);
      case 'add_person': return renderAddPersonModal(state);
      case 'person_profile': return renderPersonProfileModal(state, m.id);
      case 'preview_template': return renderTemplatePreviewModal(state, m.id);
      case 'assign_template': return renderAssignTemplateModal(state, m.id);
      case 'training_roster': return renderTrainingRosterModal(state, m.id);
      case 'add_goal': return renderAddGoalModal(state, m.empId);
      case 'add_feedback': return renderAddFeedbackModal(state, m.empId);
      case 'new_channel': return renderNewChannelModal(state);
      case 'add_announcement': return renderAddAnnouncementModal(state, m.spaceId);
      case 'add_space_doc': return renderAddSpaceDocModal(state, m.spaceId, m.folderId);
      case 'create_folder': return renderCreateFolderModal(state, m.spaceId, m.parentId);
      case 'add_space_note': return renderAddSpaceNoteModal(state, m.spaceId);
      case 'preview_space_doc': return renderPreviewSpaceDocModal(state, m.id);
      case 'create_space': return renderCreateSpaceModal(state);
      case 'create_event': return renderCreateEventModal(state);
      case 'event_detail': return renderEventDetailModal(state, m.id);
      case 'create_task': return renderCreateTaskModal(state);
      case 'create_department': return renderCreateDepartmentModal(state);
      case 'manage_department': return renderManageDepartmentModal(state, m.name);
      case 'create_group': return renderCreateGroupModal(state, m.id);
      case 'project': return renderProjectModal(state, m.id);
      default: return '';
    }
  }

  function renderMobileMoreModal(state) {
    const isEmployee = state.role === 'employee';
    const isCloud = !!state.cloudMode;
    const cloudProfile = (state.cloud && state.cloud.profile) || {};
    const roleLabels = { owner: tr('Owner'), admin: tr('Admin'), manager: tr('Manager'), employee: tr('Employee') };
    const homeRoute = isEmployee ? 'employee_hub' : 'admin_home';
    return shell(
      tr('Worksemble Navigation'),
      isEmployee ? tr('Employee Workspace Menu') : tr('All Platform Modules & Settings'),
      `
        <div class="stack" style="gap:10px">
          ${isCloud ? `
            <div class="row between" style="padding:10px 12px;background:var(--bg);border-radius:10px;border:1px solid var(--border);gap:10px;flex-wrap:wrap">
              <div style="min-width:0">
                <strong style="font-size:13px;display:block">${esc(cloudProfile.displayName || tr('Workspace member'))}</strong>
                <span style="font-size:12px;color:var(--muted)">${tr('{0} · Live workspace', esc(roleLabels[cloudProfile.role] || tr('Member')))}</span>
              </div>
              <button type="button" class="btn danger sm" data-action="sign-out">${icon('logout', 14)} ${tr('Sign out')}</button>
            </div>
          ` : `
            <div class="row between" style="padding:10px 12px;background:var(--bg);border-radius:10px;border:1px solid var(--border);gap:10px;flex-wrap:wrap">
              <strong style="font-size:13px">${tr('Experience Mode')} <span style="font-weight:500;color:var(--muted);font-size:11px">${tr('(sample data)')}</span></strong>
              <div class="role-switcher">
                <button type="button" class="${!isEmployee ? 'active' : ''}" data-action="switch-role" data-role="employer">${tr('Admin')}</button>
                <button type="button" class="${isEmployee ? 'active' : ''}" data-action="switch-role" data-role="employee">${tr('Employee')}</button>
              </div>
            </div>
          `}

          <button type="button" class="btn ${state.route === homeRoute ? '' : 'secondary'} sm" style="justify-content:flex-start" data-route="${homeRoute}">
            ${icon('home', 15)} ${isEmployee ? tr('My Home') : tr('Admin Home')}
          </button>

          ${UI.NAV_GROUPS.map(group => {
            const items = group.items.filter(i => !isEmployee || !i.employerOnly);
            if (!items.length) return '';
            return `
              <div>
                <div style="font-size:11px;font-weight:750;text-transform:uppercase;color:var(--muted);margin-bottom:6px">${esc(group.label)}</div>
                <div class="grid-2" style="gap:8px">
                  ${items.map(it => `
                    <button type="button" class="btn ${state.route === it.id ? '' : 'secondary'} sm" style="justify-content:flex-start" data-route="${it.id}">
                      ${icon(it.icon, 15)} ${esc(it.label)}
                    </button>
                  `).join('')}
                </div>
              </div>
            `;
          }).join('')}

          <div class="grid-2" style="gap:8px;padding-top:8px;border-top:1px solid var(--border)">
            <button type="button" class="btn secondary sm" data-route="profile">${icon('profile', 15)} ${tr('Profile')}</button>
            <button type="button" class="btn secondary sm" data-route="settings">${icon('settings', 15)} ${tr('Settings')}</button>
          </div>
        </div>
      `
    );
  }

  function renderSearchModal(state) {
    const q = (state.globalSearch || '').trim().toLowerCase();
    const emps = q ? state.employees.filter(e => [e.name, e.title, e.department].join(' ').toLowerCase().includes(q)) : [];
    const trainings = q ? state.trainings.filter(t => [t.title, t.category, t.description].join(' ').toLowerCase().includes(q)) : [];
    const events = q ? state.events.filter(ev => ev.title.toLowerCase().includes(q)) : [];
    const tasks = q ? state.tasks.filter(t => t.title.toLowerCase().includes(q)) : [];

    return shell(
      tr('Global Search'),
      tr('Jump directly to personnel, training modules, events, or workload tasks.'),
      `
        <div class="field-block">
          <input id="global-search-input" class="field" value="${esc(state.globalSearch || '')}" placeholder="${tr('Type a name, training title, event, or task...')}" autofocus>
        </div>
        ${!q ? `
          <div class="empty-state" style="padding:22px 10px">
            ${icon('search', 24)}
            <span>${tr('Start typing to search across all Worksemble modules.')}</span>
          </div>
        ` : `
          <div class="stack" style="gap:12px">
            ${emps.length ? `
              <div>
                <div class="field-label">${tr('Members')}</div>
                ${emps.map(e => `
                  <button type="button" class="list-row" style="width:100%;border:0;background:transparent;text-align:left" data-action="open-person-profile" data-id="${e.id}">
                    <div class="row">${avatar(e, 30)}<div><strong>${esc(e.name)}</strong><div style="font-size:12px;color:var(--muted)">${esc(trv(e.title))}</div></div></div>
                    <span class="badge blue">${tr('Profile')}</span>
                  </button>
                `).join('')}
              </div>
            ` : ''}

            ${trainings.length ? `
              <div>
                <div class="field-label">${tr('Training Modules')}</div>
                ${trainings.map(t => `
                  <button type="button" class="list-row" style="width:100%;border:0;background:transparent;text-align:left" data-action="start-training" data-id="${t.id}">
                    <div><strong>${esc(t.title)}</strong><div style="font-size:12px;color:var(--muted)">${tr('{0} · {1} blocks', esc(trv(t.category)), t.blocks.length)}</div></div>
                    <span class="badge yellow">${tr('Open')}</span>
                  </button>
                `).join('')}
              </div>
            ` : ''}

            ${events.length || tasks.length ? `
              <div>
                <div class="field-label">${tr('Schedule & Workload')}</div>
                ${events.map(ev => `
                  <button type="button" class="list-row" style="width:100%;border:0;background:transparent;text-align:left" data-action="open-event-detail" data-id="${ev.id}">
                    <div><strong>${esc(ev.title)}</strong><div style="font-size:12px;color:var(--muted)">${tr('Event · {0}', Store.formatShortDate(ev.date))}</div></div>
                    <span class="badge blue">${tr('Event')}</span>
                  </button>
                `).join('')}
                ${tasks.map(t => `
                  <button type="button" class="list-row" style="width:100%;border:0;background:transparent;text-align:left" data-route="workload">
                    <div><strong>${esc(t.title)}</strong><div style="font-size:12px;color:var(--muted)">${tr('Task · Due {0}', Store.formatShortDate(t.deadline))}</div></div>
                    <span class="badge red">${tr('Task')}</span>
                  </button>
                `).join('')}
              </div>
            ` : ''}

            ${!emps.length && !trainings.length && !events.length && !tasks.length ? `
              <div class="empty-state" style="padding:18px"><strong>${tr('No matching results for "{0}"', esc(q))}</strong></div>
            ` : ''}
          </div>
        `}
      `,
      true
    );
  }

  function renderAddPersonModal(state) {
    return shell(
      tr('Add New Employee'),
      tr('Adds an employee across Members, Growth, Training assignments, and Schedule.'),
      `
        <form id="modal-add-person-form">
          <div class="field-block">
            <label class="field-label">${tr('Full Name')}</label>
            <input name="name" class="field" placeholder="${tr('e.g., Jordan Patel')}" required>
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">${tr('Job Position')}</label>
              <input name="title" class="field" placeholder="${tr('e.g., Operations Specialist')}" required>
            </div>
            <div class="field-block">
              <label class="field-label">${tr('Department')}</label>
              <select name="department" class="field">
                ${state.organization.departments.map(d => `<option value="${esc(d)}">${esc(d)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">${tr('Team / Location')}</label>
              <select name="team" class="field">
                ${state.organization.teams.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}
              </select>
            </div>
            <div class="field-block">
              <label class="field-label">${tr('Organizational Role')}</label>
              <select name="roleLevel" class="field">
                <option value="Employee">${tr('Employee')}</option>
                <option value="Team Lead">${tr('Team Lead')}</option>
              </select>
            </div>
          </div>
          <div class="field-block">
            <label class="field-label">${tr('Work Email')}</label>
            <input name="email" type="email" class="field" placeholder="${tr('name@northline.demo')}" required>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">${tr('Cancel')}</button>
            <button type="submit" class="btn">${icon('plus', 14)} ${tr('Add Employee')}</button>
          </div>
        </form>
      `
    );
  }

  function renderPersonProfileModal(state, empId) {
    const emp = Store.getEmployee(empId);
    if (!emp) return '';
    const isEmployee = state.role === 'employee';
    const prog = Store.getEmployeeTrainingProgress(emp.id);
    const displaySkills = Store.getMemberSkills(emp.id);
    const empTasks = state.tasks.filter(t => t.assigneeId === emp.id && t.status !== 'done');
    const empEvents = state.events.filter(ev => ev.participants.includes(emp.id));

    return shell(
      emp.name,
      `${emp.title} · ${emp.department}`,
      `
        <div class="row wrap" style="gap:14px;margin-bottom:16px">
          ${avatar(emp, 56)}
          <div class="grow">
            <div class="row wrap" style="gap:7px">
              <span class="badge blue">${esc(trv(emp.roleLevel))}</span>
              <span class="badge yellow">${esc(emp.team)}</span>
              <span class="badge">${esc(trv(emp.status))}</span>
            </div>
            <div style="font-size:12.5px;color:var(--muted);margin-top:6px">${esc(emp.email)} · ${esc(emp.phone)} · ${esc(emp.location)}</div>
          </div>
        </div>

        ${!isEmployee ? `
          <div class="field-block">
            <label class="field-label">${tr('Skills ({0})', displaySkills.length)}</label>
            ${displaySkills.length ? `
              <div class="stack" style="gap:7px">
                ${displaySkills.map(sk => `
                  <div>
                    <div class="row between" style="font-size:12.5px;margin-bottom:3px">
                      <span>${esc(sk.name)}</span>
                      <strong>${sk.level}%</strong>
                    </div>
                    <div class="progress ${sk.level >= 80 ? 'success' : sk.level < 55 ? 'yellow' : ''}"><span style="width:${sk.level}%"></span></div>
                  </div>
                `).join('')}
              </div>
            ` : `<p style="color:var(--muted);font-size:12.5px;margin:0">${tr('No skills added to this profile yet.')}</p>`}
          </div>
          <div class="grid-3" style="margin-bottom:16px">
            <div class="card compact">
              <div style="font-size:11px;color:var(--muted)">${tr('Training Readiness')}</div>
              <strong style="font-size:20px">${prog.pct}%</strong>
              <div style="font-size:11.5px;color:var(--muted)">${tr('{0}/{1} modules', prog.completed, prog.total)}</div>
            </div>
            <div class="card compact">
              <div style="font-size:11px;color:var(--muted)">${tr('Open Tasks')}</div>
              <strong style="font-size:20px">${empTasks.length}</strong>
              <div style="font-size:11.5px;color:var(--muted)">${tr('In Workload')}</div>
            </div>
            <div class="card compact">
              <div style="font-size:11px;color:var(--muted)">${tr('Scheduled Events')}</div>
              <strong style="font-size:20px">${empEvents.length}</strong>
              <div style="font-size:11.5px;color:var(--muted)">${tr('Assigned')}</div>
            </div>
          </div>
        ` : `
          <div class="callout" style="margin-bottom:14px">
            ${icon('lock', 16)}
            <span>${tr('Colleague directory view: individual training scores and HR notes are restricted to administrators.')}</span>
          </div>
        `}

        <div class="modal-foot">
          <button type="button" class="btn secondary" data-action="close-modal">${tr('Close')}</button>
          ${!isEmployee ? `
            ${state.cloudMode ? '' : `<button type="button" class="btn yellow" data-action="preview-as-employee" data-id="${emp.id}">${tr('Switch to Employee View')}</button>`}
            <button type="button" class="btn" data-action="open-growth-for-emp" data-id="${emp.id}">${tr('Open Growth Profile')}</button>
          ` : ''}
        </div>
      `,
      true
    );
  }

  function renderTemplatePreviewModal(state, tplId) {
    const tpl = state.templates.find(t => t.id === tplId);
    if (!tpl) return '';
    const types = (window.Worksemble.Development && window.Worksemble.Development.BLOCK_TYPES) || [];
    const labelFor = type => (types.find(b => b.type === type) || { label: type }).label;
    return shell(
      tpl.title,
      tr('{0} · {1} min', `${trv(tpl.industry)} · ${trv(tpl.type)}`, tpl.durationMin),
      `
        <p style="margin-top:0;color:var(--ink-2)">${esc(tpl.summary)}</p>
        <div class="stack" style="gap:9px;margin-top:14px">
          ${tpl.blocks.map((b, i) => {
            let detail = b.body || '';
            if (['multi', 'match', 'order', 'typed', 'choice'].includes(b.type)) detail = b.question || '';
            else if (b.type === 'quiz') detail = `${b.question}${(b.options || []).length ? ` ${tr('— {0} answer options', b.options.length)}` : ''}`;
            else if (b.items && b.items.length) detail = b.items.map(x => `• ${x}`).join('  ');
            return `
            <div style="padding:12px;border:1px solid var(--border);border-radius:10px;background:var(--bg)">
              <div class="row between" style="margin-bottom:4px">
                <strong style="font-size:13.5px">${i + 1}. ${esc(b.title)}</strong>
                <span class="badge ${b.type === 'ack' ? 'yellow' : b.type === 'quiz' ? 'blue' : ''}">${esc(labelFor(b.type))}</span>
              </div>
              <div style="font-size:12.5px;color:var(--muted)">${esc(detail)}</div>
            </div>
          `;
          }).join('')}
        </div>
        <div class="modal-foot">
          <button type="button" class="btn secondary" data-action="close-modal">${tr('Close')}</button>
          <button type="button" class="btn secondary" data-action="edit-template" data-id="${tpl.id}">${icon('edit', 14)} ${tr('Edit Template')}</button>
          <button type="button" class="btn yellow" data-action="open-assign-template" data-id="${tpl.id}">${tr('Assign to Team')}</button>
          <button type="button" class="btn" data-action="duplicate-template" data-id="${tpl.id}">${icon('copy', 14)} ${tr('Duplicate & Customize')}</button>
        </div>
      `,
      true
    );
  }

  function renderTrainingRosterModal(state, trnId) {
    const trn = state.trainings.find(t => t.id === trnId);
    if (!trn) return '';
    const rows = trn.assignedTo.map(eid => {
      const emp = state.employees.find(e => e.id === eid);
      if (!emp) return null;
      const rec = (state.trainingProgress[eid] || {})[trnId];
      const status = rec && rec.completed ? 'Completed' : rec && rec.startedAt ? 'In Progress' : 'Not Started';
      const when = rec && rec.completed && rec.completedAt ? Store.formatShortDate(rec.completedAt) : '—';
      const cls = status === 'Completed' ? 'success' : status === 'In Progress' ? 'blue' : 'yellow';
      return `
        <div class="list-row" style="padding:10px 0">
          <div class="row">
            <span class="avatar sm ${esc(emp.avatarTone || 'blue')}">${esc(emp.initials || '')}</span>
            <div class="row-meta">
              <strong style="font-size:13px">${esc(emp.name)}</strong>
              <small>${esc(emp.title || '')} · ${esc(emp.team || emp.department || '')}</small>
            </div>
          </div>
          <div class="row" style="gap:10px">
            <small style="color:var(--muted)">${esc(trv(when))}</small>
            <span class="badge ${cls}">${trv(status)}</span>
          </div>
        </div>
      `;
    }).filter(Boolean);
    const done = trn.assignedTo.filter(eid => state.trainingProgress[eid]?.[trnId]?.completed).length;
    return shell(
      tr('{0} — Completion Roster', trn.title),
      tr('{0} of {1} assigned employees completed · Due {2}', done, trn.assignedTo.length, trn.dueDate ? Store.formatShortDate(trn.dueDate) : tr('not set')),
      rows.length
        ? `<div class="stack" style="gap:2px">${rows.join('')}</div>`
        : `<div class="empty-state"><strong>${tr('No employees assigned yet')}</strong><span>${tr('Edit this module in the builder to assign it.')}</span></div>`,
      true
    );
  }

  function renderAssignTemplateModal(state, tplId) {
    const tpl = state.templates.find(t => t.id === tplId);
    if (!tpl) return '';
    return shell(
      tr('Assign Template: {0}', tpl.title),
      tr('Creates a published Training module from this template and notifies selected assignees.'),
      `
        <form id="modal-assign-template-form">
          <input type="hidden" name="templateId" value="${esc(tpl.id)}">
          <div class="field-block">
            <label class="field-label">${tr('Published Module Title')}</label>
            <input name="title" class="field" value="${esc(tpl.title)}" required>
          </div>
          <div class="field-block">
            <label class="field-label">${tr('Target Department')}</label>
            <select name="department" class="field">
              <option value="All Departments">${tr('All Departments')}</option>
              ${state.organization.departments.map(d => `<option value="${esc(d)}">${esc(d)}</option>`).join('')}
            </select>
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">${tr('Complete By (optional)')}</label>
              <input name="dueDate" type="date" class="field" value="${Store.shiftDate(7)}">
            </div>
            <div class="field-block">
              <label class="field-label">${tr('Category')}</label>
              <input class="field" value="${esc(tpl.type)}" disabled>
            </div>
          </div>
          <div class="field-block">
            <label class="field-label">${tr('Select Assignees')}</label>
            <div style="max-height:170px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:10px">
              ${state.employees.map(e => `
                <label class="checklist-item">
                  <input type="checkbox" name="assignees" value="${e.id}" checked>
                  <span><strong>${esc(e.name)}</strong> <small style="color:var(--muted)">(${esc(e.department)})</small></span>
                </label>
              `).join('')}
            </div>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">${tr('Cancel')}</button>
            <button type="submit" class="btn">${icon('send', 14)} ${tr('Publish & Assign')}</button>
          </div>
        </form>
      `
    );
  }

  function renderAddGoalModal(state, empId) {
    const emp = Store.getEmployee(empId);
    const Catalog = window.Worksemble.Catalog || { SKILLS: [], PROFESSIONAL_FIELDS: [] };
    const projects = state.projects || [];
    return shell(
      tr('Add Development Goal'),
      emp ? tr('Assign a personal growth milestone for {0}', emp.name) : '',
      `
        <form id="modal-add-goal-form">
          <input type="hidden" name="empId" value="${esc(empId)}">
          <div class="field-block">
            <label class="field-label">${tr('Goal Title')}</label>
            <input name="title" class="field" placeholder="${tr('e.g., Complete Service Recovery workshop')}" required>
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">${tr('Target Date')}</label>
              <input name="due" type="date" class="field" value="${Store.shiftDate(14)}" required>
            </div>
            <div class="field-block">
              <label class="field-label">${tr('Project (optional)')}</label>
              <select name="projectId" class="field">
                <option value="">${tr('No project')}</option>
                ${projects.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">${tr('Field')}</label>
              <select name="field" class="field">
                <option value="">${tr('No field')}</option>
                ${Catalog.PROFESSIONAL_FIELDS.map(fd => `<option value="${esc(fd)}">${esc(trv(fd))}</option>`).join('')}
                <option value="Custom">${tr('Custom…')}</option>
              </select>
            </div>
            <div class="field-block">
              <label class="field-label">${tr('Custom field')}</label>
              <input name="customField" class="field" maxlength="60" placeholder="${tr('Only if you chose Custom')}">
            </div>
          </div>
          <div class="field-block">
            <label class="field-label">${tr('Skills to acquire')}</label>
            ${Store.getMemberSkills(empId).length ? `
              <div class="row wrap" style="gap:5px;margin-bottom:8px">
                ${Store.getMemberSkills(empId).map(sk => `<span class="badge blue" title="${sk.level}%">${esc(sk.name)} · ${sk.level}%</span>`).join('')}
              </div>
            ` : ''}
            <div style="max-height:200px;overflow-y:auto;padding:2px">
              ${window.Worksemble.UI.skillPills(Catalog.SKILLS, [])}
            </div>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">${tr('Cancel')}</button>
            <button type="submit" class="btn">${tr('Save Goal')}</button>
          </div>
        </form>
      `
    );
  }

  function renderAddFeedbackModal(state, empId) {
    const emp = Store.getEmployee(empId);
    return shell(
      tr('Add Feedback & Evaluation Note'),
      emp ? tr('Log coaching feedback for {0}', emp.name) : '',
      `
        <form id="modal-add-feedback-form">
          <input type="hidden" name="empId" value="${esc(empId)}">
          <div class="field-block">
            <label class="field-label">${tr('Evaluation Note')}</label>
            <textarea name="note" class="field" placeholder="${tr('Share constructive feedback or milestone recognition...')}" required></textarea>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">${tr('Cancel')}</button>
            <button type="submit" class="btn">${tr('Save Note')}</button>
          </div>
        </form>
      `
    );
  }

  function renderNewChannelModal(state) {
    return shell(
      tr('New Chatroom Conversation'),
      tr('Start a team channel or direct message thread.'),
      `
        <form id="modal-new-channel-form">
          <div class="field-block">
            <label class="field-label">${tr('Conversation Type')}</label>
            <select name="kind" class="field">
              <option value="Team Channel">${tr('Team Channel')}</option>
              <option value="Group Chat">${tr('Group Chat')}</option>
              <option value="Direct Message">${tr('Direct Message')}</option>
            </select>
          </div>
          <div class="field-block">
            <label class="field-label">${tr('Channel Name, Group Name or Person')}</label>
            <input name="name" class="field" placeholder="${tr('e.g., weekend-shift-coordination')}" required>
          </div>
          <div class="field-block">
            <label class="field-label">${tr('Topic / Purpose')}</label>
            <input name="topic" class="field" placeholder="${tr('Brief description of this conversation')}">
          </div>
          <div class="field-block">
            <label class="field-label">${tr('Members (used for Group Chats)')}</label>
            <div style="max-height:140px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:8px">
              ${(state.employees || []).map(e => `
                <label class="checklist-item">
                  <input type="checkbox" name="memberIds" value="${e.id}">
                  <span>${esc(e.name)} (${esc(e.department)})</span>
                </label>
              `).join('') || `<span style="font-size:12px;color:var(--muted)">${tr('No members yet.')}</span>`}
            </div>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">${tr('Cancel')}</button>
            <button type="submit" class="btn">${tr('Create Conversation')}</button>
          </div>
        </form>
      `
    );
  }

  function renderAddAnnouncementModal(state, spaceId) {
    return shell(
      tr('Post Space Announcement'),
      tr('Publishes to the selected Space and notifies team members.'),
      `
        <form id="modal-add-announcement-form">
          <input type="hidden" name="spaceId" value="${esc(spaceId)}">
          <div class="field-block">
            <label class="field-label">${tr('Announcement Title')}</label>
            <input name="title" class="field" required placeholder="${tr('e.g., Updated Q1 Safety Guidelines')}">
          </div>
          <div class="field-block">
            <label class="field-label">${tr('Message')}</label>
            <textarea name="body" class="field" required placeholder="${tr('Write the announcement details...')}"></textarea>
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">${tr('Address to Groups')}</label>
              <div style="max-height:100px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:8px">
                ${(state.groups || []).map(g => `
                  <label class="checklist-item"><input type="checkbox" name="audienceGroupIds" value="${g.id}"><span>${esc(g.name)}</span></label>
                `).join('') || `<span style="font-size:12px;color:var(--muted)">${tr('No groups yet.')}</span>`}
              </div>
            </div>
            <div class="field-block">
              <label class="field-label">${tr('Address to Departments')}</label>
              <div style="max-height:100px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:8px">
                ${(state.organization.departments || []).map(d => `
                  <label class="checklist-item"><input type="checkbox" name="audienceDepartmentIds" value="${esc(d)}"><span>${esc(d)}</span></label>
                `).join('')}
              </div>
            </div>
          </div>
          <div class="field-block">
            <label class="field-label">${tr('Attach files (from this Space)')}</label>
            <div style="max-height:100px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:8px">
              ${(state.spaceDocs || []).filter(d => d.spaceId === spaceId).map(d => `
                <label class="checklist-item"><input type="checkbox" name="attachments" value="${esc(d.title)}"><span>${esc(d.title)} (${esc(trv(d.format))})</span></label>
              `).join('') || `<span style="font-size:12px;color:var(--muted)">${tr('No files in this Space yet.')}</span>`}
            </div>
          </div>
          <label class="checklist-item">
            <input type="checkbox" name="pinned" value="1" checked>
            <span>${tr('Pin announcement to top of Space')}</span>
          </label>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">${tr('Cancel')}</button>
            <button type="submit" class="btn">${icon('megaphone', 14)} ${tr('Publish Announcement')}</button>
          </div>
        </form>
      `
    );
  }

  function renderAddSpaceDocModal(state, spaceId, folderId) {
    return shell(
      tr('Add Shared Resource'),
      tr('Add a folder document or knowledge link to this Space.'),
      `
        <form id="modal-add-space-doc-form">
          <input type="hidden" name="spaceId" value="${esc(spaceId)}">
          <input type="hidden" name="folderId" value="${esc(folderId || '')}">
          <div class="field-block">
            <label class="field-label">${tr('Document Title')}</label>
            <input name="title" class="field" required placeholder="${tr('e.g., Shift Handoff Quick Guide')}">
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">${tr('Folder')}</label>
              <input name="folder" class="field" value="SOPs" required>
            </div>
            <div class="field-block">
              <label class="field-label">${tr('Format')}</label>
              <select name="format" class="field">
                <option value="Document">${tr('Document')}</option>
                <option value="Policy PDF">${tr('Policy PDF')}</option>
                <option value="Spreadsheet">${tr('Spreadsheet')}</option>
                <option value="Playbook">${tr('Playbook')}</option>
              </select>
            </div>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">${tr('Cancel')}</button>
            <button type="submit" class="btn">${tr('Add Resource')}</button>
          </div>
        </form>
      `
    );
  }

  function renderAddSpaceNoteModal(state, spaceId) {
    return shell(
      tr('Add Collaborative Board Note'),
      tr('Share an operational update or reference note in this Space.'),
      `
        <form id="modal-add-space-note-form">
          <input type="hidden" name="spaceId" value="${esc(spaceId)}">
          <div class="field-block">
            <label class="field-label">${tr('Note Title')}</label>
            <input name="title" class="field" required placeholder="${tr('e.g., Equipment Inspection Schedule')}">
          </div>
          <div class="field-block">
            <label class="field-label">${tr('Note Content')}</label>
            <textarea name="body" class="field" required placeholder="${tr('Write note for team members...')}"></textarea>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">${tr('Cancel')}</button>
            <button type="submit" class="btn">${tr('Post Note')}</button>
          </div>
        </form>
      `
    );
  }

  function renderPreviewSpaceDocModal(state, docId) {
    const doc = state.spaceDocs.find(d => d.id === docId);
    if (!doc) return '';
    return shell(
      doc.title,
      tr('Folder: {0} · Format: {1} · Updated {2}', doc.folder, trv(doc.format), Store.formatDate(doc.updated)),
      `
        <div class="callout" style="margin-bottom:14px">
          ${icon('reporting', 18)}
          <div>
            <strong>${state.cloudMode ? tr('Shared Resource Index Entry') : tr('Demo Resource Preview')}</strong>
            <div style="margin-top:4px">${state.cloudMode
              ? tr('This title, folder, and format are stored in Firestore so your team can find the resource. File hosting is not enabled on the free Spark plan, so the document contents themselves are not uploaded here.')
              : tr('In production, this opens the centralized document viewer or linked cloud file inside Worksemble Space.')}</div>
          </div>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn" data-action="close-modal">${tr('Close')}</button>
        </div>
      `
    );
  }

  function renderCreateSpaceModal(state) {
    const depts = (state.organization && state.organization.departments) || [];
    const teams = (state.organization && state.organization.teams) || [];
    return shell(
      tr('Create Shared Space'),
      tr('Spaces group announcements, shared resources, and collaborative board notes by audience.'),
      `
        <form id="modal-create-space-form">
          <div class="field-block">
            <label class="field-label">${tr('Space Name')}</label>
            <input name="name" class="field" required maxlength="80" placeholder="${tr('e.g., Operations Hub')}">
          </div>
          <div class="field-block">
            <label class="field-label">${tr('Description')}</label>
            <textarea name="description" class="field" style="min-height:64px" placeholder="${tr('What team members will find in this Space...')}"></textarea>
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">${tr('Access')}</label>
              <select name="access" class="field">
                <option value="all">${tr('Everyone in the workspace')}</option>
                <option value="leads">${tr('Owners, admins, managers &amp; leads')}</option>
                <option value="department">${tr('One department')}</option>
                <option value="team">${tr('One team')}</option>
              </select>
            </div>
            <div class="field-block">
              <label class="field-label">${tr('Department / Team (for restricted access)')}</label>
              <select name="accessValue" class="field">
                ${depts.map(d => `<option value="${esc(d)}">${tr('Department: {0}', esc(d))}</option>`).join('')}
                ${teams.map(t => `<option value="${esc(t)}">${tr('Team: {0}', esc(t))}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">${tr('Cancel')}</button>
            <button type="submit" class="btn">${icon('plus', 14)} ${tr('Create Space')}</button>
          </div>
        </form>
      `
    );
  }

  function renderCreateEventModal(state) {
    return shell(
      tr('Create Organizational Event'),
      tr('Visible immediately on Calendar and in participants’ Employee schedules.'),
      `
        <form id="modal-create-event-form">
          <div class="field-block">
            <label class="field-label">${tr('Event Title')}</label>
            <input name="title" class="field" required placeholder="${tr('e.g., Monthly Quality Review')}">
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">${tr('Event Type')}</label>
              <select name="type" class="field">
                ${Schedule.EVENT_TYPES.map(t => `<option value="${t.key}">${esc(t.label)}</option>`).join('')}
              </select>
            </div>
            <div class="field-block">
              <label class="field-label">${tr('Recurrence')}</label>
              <select name="recurrence" class="field">
                <option value="One-time">${tr('One-time')}</option>
                <option value="Weekly">${tr('Weekly')}</option>
                <option value="Bi-weekly">${tr('Bi-weekly')}</option>
                <option value="Monthly">${tr('Monthly')}</option>
              </select>
            </div>
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">${tr('Date')}</label>
              <input name="date" type="date" class="field" value="${Store.shiftDate(1)}" required>
            </div>
            <div class="field-block">
              <label class="field-label">${tr('Location / Link')}</label>
              <input name="location" class="field" value="Downtown Hub / Stream" required>
            </div>
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">${tr('Start Time')}</label>
              <input name="start" type="time" class="field" value="10:00" required>
            </div>
            <div class="field-block">
              <label class="field-label">${tr('End Time')}</label>
              <input name="end" type="time" class="field" value="11:00" required>
            </div>
          </div>
          <div class="field-block">
            <label class="field-label">${tr('Description')}</label>
            <textarea name="description" class="field" style="min-height:68px" placeholder="${tr('Agenda or preparation notes...')}"></textarea>
          </div>
          <div class="field-block">
            <label class="field-label">${tr('Assign Participants')}</label>
            <div style="max-height:140px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:8px">
              ${state.employees.map(e => `
                <label class="checklist-item">
                  <input type="checkbox" name="participants" value="${e.id}" checked>
                  <span>${esc(e.name)} (${esc(e.department)})</span>
                </label>
              `).join('')}
            </div>
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">${tr('Or address a Group')}</label>
              <div style="max-height:110px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:8px">
                ${(state.groups || []).map(g => `
                  <label class="checklist-item">
                    <input type="checkbox" name="audienceGroupIds" value="${g.id}">
                    <span>${esc(g.name)} (${(g.memberEmployeeIds || []).length})</span>
                  </label>
                `).join('') || `<span style="font-size:12px;color:var(--muted)">${tr('No groups yet.')}</span>`}
              </div>
            </div>
            <div class="field-block">
              <label class="field-label">${tr('Or address a Department')}</label>
              <div style="max-height:110px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:8px">
                ${(state.organization.departments || []).map(d => `
                  <label class="checklist-item">
                    <input type="checkbox" name="audienceDepartmentIds" value="${esc(d)}">
                    <span>${esc(d)}</span>
                  </label>
                `).join('')}
              </div>
            </div>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">${tr('Cancel')}</button>
            <button type="submit" class="btn">${icon('plus', 14)} ${tr('Save Event')}</button>
          </div>
        </form>
      `,
      true
    );
  }

  function renderEventDetailModal(state, eventId) {
    const ev = state.events.find(e => e.id === eventId);
    if (!ev) return '';
    const meta = Schedule.EVENT_META[ev.type] || Schedule.EVENT_META.meeting;
    const isEmployee = state.role === 'employee';
    const cloudRole = (state.cloudMode && state.cloud && state.cloud.membership && state.cloud.membership.role) || null;
    const canDeleteEvent = !isEmployee && (!state.cloudMode || ['owner', 'admin'].includes(cloudRole));

    return shell(
      ev.title,
      `${meta.label} · ${Store.formatDate(ev.date)} · ${ev.start}–${ev.end}`,
      `
        <div class="row wrap" style="margin-bottom:12px">
          <span class="badge ${meta.badge}">${esc(meta.label)}</span>
          <span class="badge">${esc(trv(ev.recurrence) || tr('One-time'))}</span>
          <span class="badge">${icon('pin', 12)} ${esc(ev.location)}</span>
        </div>
        <p style="margin:0 0 16px;color:var(--ink-2)">${esc(ev.description || tr('No description provided.'))}</p>
        <div class="field-label">${tr('Participants ({0})', ev.participants.length)}</div>
        <div class="filter-pills" style="margin-bottom:14px">
          ${ev.participants.map(pid => {
            const p = Store.getEmployee(pid);
            return p ? `<span class="badge blue">${esc(p.name)}</span>` : '';
          }).join('')}
        </div>
        ${(ev.audienceGroupIds || []).length || (ev.audienceDepartmentIds || []).length ? `
          <div class="field-label">${tr('Also addressed to')}</div>
          <div class="filter-pills" style="margin-bottom:14px">
            ${(ev.audienceGroupIds || []).map(gid => {
              const g = (state.groups || []).find(x => x.id === gid);
              return g ? `<span class="badge yellow">${tr('{0} group', esc(g.name))}</span>` : '';
            }).join('')}
            ${(ev.audienceDepartmentIds || []).map(d => `<span class="badge blue">${tr('{0} dept.', esc(d))}</span>`).join('')}
          </div>
        ` : ''}
        <div class="modal-foot">
          ${canDeleteEvent ? `<button type="button" class="btn danger" data-action="delete-event" data-id="${ev.id}">${tr('Delete Event')}</button>` : ''}
          <button type="button" class="btn" data-action="close-modal">${tr('Close')}</button>
        </div>
      `
    );
  }

  function renderCreateTaskModal(state) {
    return shell(
      tr('Assign Responsibility / Task'),
      tr('Appears immediately on the Workload board and in the assignee’s Employee workspace.'),
      `
        <form id="modal-create-task-form">
          <div class="field-block">
            <label class="field-label">${tr('Task Title')}</label>
            <input name="title" class="field" required placeholder="${tr('e.g., Prepare safety equipment audit')}">
          </div>
          <div class="field-block">
            <label class="field-label">${tr('Instructions / Details')}</label>
            <textarea name="description" class="field" style="min-height:70px" placeholder="${tr('Clear expectations and handoff instructions...')}"></textarea>
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">${tr('Assign To')}</label>
              <select name="assigneeId" class="field">
                ${state.employees.length
                  ? state.employees.map(e => `<option value="${e.id}">${esc(e.name)} (${esc(e.team)})</option>`).join('')
                  : `<option value="">${tr('No employees in this workspace yet')}</option>`}
              </select>
            </div>
            <div class="field-block">
              <label class="field-label">${tr('Priority')}</label>
              <select name="priority" class="field">
                <option value="high">${tr('High')}</option>
                <option value="medium" selected>${tr('Medium')}</option>
                <option value="normal">${tr('Normal')}</option>
              </select>
            </div>
          </div>
          <div class="field-block">
            <label class="field-label">${tr('Deadline')}</label>
            <input name="deadline" type="date" class="field" value="${Store.shiftDate(2)}" required>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">${tr('Cancel')}</button>
            <button type="submit" class="btn">${icon('plus', 14)} ${tr('Assign Task')}</button>
          </div>
        </form>
      `
    );
  }

  function renderCreateDepartmentModal(state) {
    return shell(
      tr('Create Department'),
      tr('Departments group members by function across your Team.'),
      `
        <form id="modal-create-department-form">
          <div class="field-block">
            <label class="field-label">${tr('Department name')}</label>
            <input name="name" class="field" required maxlength="60" placeholder="${tr('e.g., Accounting')}">
          </div>
          <div class="field-block">
            <label class="field-label">${tr('Description')}</label>
            <textarea name="description" class="field" maxlength="300" style="min-height:64px" placeholder="${tr('What this department is responsible for...')}"></textarea>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">${tr('Cancel')}</button>
            <button type="submit" class="btn">${icon('plus', 14)} ${tr('Create Department')}</button>
          </div>
        </form>
      `
    );
  }

  function renderManageDepartmentModal(state, name) {
    return shell(
      tr('Manage {0} Members', name || tr('Department')),
      tr('Checked members belong to this department; unchecking moves them to another department.'),
      `
        <form id="modal-manage-department-form">
          <input type="hidden" name="departmentName" value="${esc(name || '')}">
          <div class="stack" style="gap:8px;max-height:360px;overflow:auto">
            ${(state.employees || []).map(e => `
              <label class="checklist-item">
                <input type="checkbox" name="memberIds" value="${e.id}" ${e.department === name ? 'checked' : ''}>
                <span>
                  <strong>${esc(e.name)}</strong>
                  <div style="font-size:11.5px;color:var(--muted)">${tr('{0} · currently: {1}', esc(e.title || ''), esc(e.department || tr('Unassigned')))}</div>
                </span>
              </label>
            `).join('') || `<div class="empty-state"><strong>${tr('No members in this workspace yet')}</strong></div>`}
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">${tr('Cancel')}</button>
            <button type="submit" class="btn">${icon('check', 14)} ${tr('Save Members')}</button>
          </div>
        </form>
      `
    );
  }

  function renderCreateGroupModal(state, groupId) {
    const group = groupId ? (state.groups || []).find(g => g.id === groupId) : null;
    const selected = new Set(group ? group.memberEmployeeIds || [] : []);
    return shell(
      group ? tr('Edit Group · {0}', group.name) : tr('Create Group'),
      tr('Groups can include members from different departments, levels and regions.'),
      `
        <form id="modal-create-group-form">
          <input type="hidden" name="groupId" value="${group ? group.id : ''}">
          <div class="field-block">
            <label class="field-label">${tr('Group name')}</label>
            <input name="name" class="field" required maxlength="60" value="${group ? esc(group.name) : ''}" placeholder="${tr('e.g., Leadership Circle')}">
          </div>
          <div class="field-block">
            <label class="field-label">${tr('Description')}</label>
            <textarea name="description" class="field" maxlength="300" style="min-height:60px" placeholder="${tr('What this group is for...')}">${group ? esc(group.description || '') : ''}</textarea>
          </div>
          <div class="field-block">
            <label class="field-label">${tr('Members')}</label>
            <div class="stack" style="gap:8px;max-height:300px;overflow:auto">
              ${(state.employees || []).map(e => `
                <label class="checklist-item">
                  <input type="checkbox" name="memberIds" value="${e.id}" ${selected.has(e.id) ? 'checked' : ''}>
                  <span>
                    <strong>${esc(e.name)}</strong>
                    <div style="font-size:11.5px;color:var(--muted)">${esc(e.title || '')} · ${esc(e.department || '')}</div>
                  </span>
                </label>
              `).join('') || `<div class="empty-state"><strong>${tr('No members yet')}</strong></div>`}
            </div>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">${tr('Cancel')}</button>
            <button type="submit" class="btn">${icon('check', 14)} ${group ? tr('Save Group') : tr('Create Group')}</button>
          </div>
        </form>
      `
    );
  }

  function renderProjectModal(state, projectId) {
    const project = projectId ? (state.projects || []).find(p => p.id === projectId) : null;
    const memberIds = new Set(project ? project.memberEmployeeIds || [] : []);
    const roles = project ? project.memberRoles || {} : {};
    const roleOptions = ['Admin', 'Editor', 'Viewer'];
    return shell(
      project ? tr('Manage Project · {0}', project.name) : tr('Create Project'),
      tr('Projects are workstreams inside your Team. Assign members and a role per member.'),
      `
        <form id="modal-project-form">
          <input type="hidden" name="projectId" value="${project ? project.id : ''}">
          <div class="field-block">
            <label class="field-label">${tr('Project name')}</label>
            <input name="name" class="field" required maxlength="80" value="${project ? esc(project.name) : ''}" placeholder="${tr('e.g., Product assurance')}">
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">${tr('Status')}</label>
              <select name="status" class="field">
                ${['active', 'paused', 'completed'].map(s => `<option value="${s}" ${project && project.status === s ? 'selected' : ''}>${trv(s.charAt(0).toUpperCase() + s.slice(1))}</option>`).join('')}
              </select>
            </div>
            <div class="field-block">
              <label class="field-label">${tr('Description')}</label>
              <input name="description" class="field" maxlength="500" value="${project ? esc(project.description) : ''}" placeholder="${tr('What this project delivers')}">
            </div>
          </div>
          <div class="field-block">
            <label class="field-label">${tr('Members &amp; project roles')}</label>
            <div class="stack" style="gap:8px;max-height:300px;overflow:auto">
              ${(state.employees || []).map(e => `
                <div class="row between wrap" style="border:1px solid var(--border);border-radius:10px;padding:8px 10px">
                  <label class="row" style="gap:8px;cursor:pointer">
                    <input type="checkbox" name="memberIds" value="${e.id}" ${memberIds.has(e.id) ? 'checked' : ''}>
                    <span>
                      <strong>${esc(e.name)}</strong>
                      <div style="font-size:11.5px;color:var(--muted)">${esc(e.title || '')} · ${esc(e.department || '')}</div>
                    </span>
                  </label>
                  <select name="role_${e.id}" class="field" style="max-width:120px;min-height:34px;padding:4px 8px" aria-label="${tr('{0} — project role', esc(e.name))}">
                    ${roleOptions.map(r => `<option value="${r}" ${((roles[e.id] || 'Viewer') === r) ? 'selected' : ''}>${trv(r)}</option>`).join('')}
                  </select>
                </div>
              `).join('') || `<div class="empty-state"><strong>${tr('No members yet')}</strong></div>`}
            </div>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">${tr('Cancel')}</button>
            <button type="submit" class="btn">${icon('check', 14)} ${project ? tr('Save Project') : tr('Create Project')}</button>
          </div>
        </form>
      `
    );
  }

  function renderCreateFolderModal(state, spaceId, parentId) {
    return shell(
      tr('New Folder'),
      tr('Folders organize files inside a Space like a drive.'),
      `
        <form id="modal-create-folder-form">
          <input type="hidden" name="spaceId" value="${esc(spaceId)}">
          <input type="hidden" name="parentId" value="${esc(parentId || '')}">
          <div class="field-block">
            <label class="field-label">${tr('Folder Name')}</label>
            <input name="name" class="field" required maxlength="80" placeholder="${tr('e.g., Contracts 2027')}">
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">${tr('Cancel')}</button>
            <button type="submit" class="btn">${icon('plus', 14)} ${tr('Create Folder')}</button>
          </div>
        </form>
      `
    );
  }

  return { render };
})();
