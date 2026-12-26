/* Worksemble Modal Dialogs & Mobile More Menu */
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
            <button type="button" class="icon-btn" data-action="close-modal" aria-label="Close modal">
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
    const roleLabels = { owner: 'Owner', admin: 'Admin', manager: 'Manager', employee: 'Employee' };
    const homeRoute = isEmployee ? 'employee_hub' : 'admin_home';
    return shell(
      'Worksemble Navigation',
      isEmployee ? 'Employee Workspace Menu' : 'All Platform Modules & Settings',
      `
        <div class="stack" style="gap:10px">
          ${isCloud ? `
            <div class="row between" style="padding:10px 12px;background:var(--bg);border-radius:10px;border:1px solid var(--border);gap:10px;flex-wrap:wrap">
              <div style="min-width:0">
                <strong style="font-size:13px;display:block">${esc(cloudProfile.displayName || 'Workspace member')}</strong>
                <span style="font-size:12px;color:var(--muted)">${esc(roleLabels[cloudProfile.role] || 'Member')} · Live workspace</span>
              </div>
              <button type="button" class="btn danger sm" data-action="sign-out">${icon('logout', 14)} Sign out</button>
            </div>
          ` : `
            <div class="row between" style="padding:10px 12px;background:var(--bg);border-radius:10px;border:1px solid var(--border);gap:10px;flex-wrap:wrap">
              <strong style="font-size:13px">Experience Mode <span style="font-weight:500;color:var(--muted);font-size:11px">(sample data)</span></strong>
              <div class="role-switcher">
                <button type="button" class="${!isEmployee ? 'active' : ''}" data-action="switch-role" data-role="employer">Admin</button>
                <button type="button" class="${isEmployee ? 'active' : ''}" data-action="switch-role" data-role="employee">Employee</button>
              </div>
            </div>
          `}

          <button type="button" class="btn ${state.route === homeRoute ? '' : 'secondary'} sm" style="justify-content:flex-start" data-route="${homeRoute}">
            ${icon('home', 15)} ${isEmployee ? 'My Home' : 'Admin Home'}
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
            <button type="button" class="btn secondary sm" data-route="profile">${icon('profile', 15)} Profile</button>
            <button type="button" class="btn secondary sm" data-route="settings">${icon('settings', 15)} Settings</button>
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
      'Global Search',
      'Jump directly to personnel, training modules, events, or workload tasks.',
      `
        <div class="field-block">
          <input id="global-search-input" class="field" value="${esc(state.globalSearch || '')}" placeholder="Type a name, training title, event, or task..." autofocus>
        </div>
        ${!q ? `
          <div class="empty-state" style="padding:22px 10px">
            ${icon('search', 24)}
            <span>Start typing to search across all Worksemble modules.</span>
          </div>
        ` : `
          <div class="stack" style="gap:12px">
            ${emps.length ? `
              <div>
                <div class="field-label">Members</div>
                ${emps.map(e => `
                  <button type="button" class="list-row" style="width:100%;border:0;background:transparent;text-align:left" data-action="open-person-profile" data-id="${e.id}">
                    <div class="row">${avatar(e, 30)}<div><strong>${esc(e.name)}</strong><div style="font-size:12px;color:var(--muted)">${esc(e.title)}</div></div></div>
                    <span class="badge blue">Profile</span>
                  </button>
                `).join('')}
              </div>
            ` : ''}

            ${trainings.length ? `
              <div>
                <div class="field-label">Training Modules</div>
                ${trainings.map(t => `
                  <button type="button" class="list-row" style="width:100%;border:0;background:transparent;text-align:left" data-action="start-training" data-id="${t.id}">
                    <div><strong>${esc(t.title)}</strong><div style="font-size:12px;color:var(--muted)">${esc(t.category)} · ${t.blocks.length} blocks</div></div>
                    <span class="badge yellow">Open</span>
                  </button>
                `).join('')}
              </div>
            ` : ''}

            ${events.length || tasks.length ? `
              <div>
                <div class="field-label">Schedule & Workload</div>
                ${events.map(ev => `
                  <button type="button" class="list-row" style="width:100%;border:0;background:transparent;text-align:left" data-action="open-event-detail" data-id="${ev.id}">
                    <div><strong>${esc(ev.title)}</strong><div style="font-size:12px;color:var(--muted)">Event · ${Store.formatShortDate(ev.date)}</div></div>
                    <span class="badge blue">Event</span>
                  </button>
                `).join('')}
                ${tasks.map(t => `
                  <button type="button" class="list-row" style="width:100%;border:0;background:transparent;text-align:left" data-route="workload">
                    <div><strong>${esc(t.title)}</strong><div style="font-size:12px;color:var(--muted)">Task · Due ${Store.formatShortDate(t.deadline)}</div></div>
                    <span class="badge red">Task</span>
                  </button>
                `).join('')}
              </div>
            ` : ''}

            ${!emps.length && !trainings.length && !events.length && !tasks.length ? `
              <div class="empty-state" style="padding:18px"><strong>No matching results for "${esc(q)}"</strong></div>
            ` : ''}
          </div>
        `}
      `,
      true
    );
  }

  function renderAddPersonModal(state) {
    return shell(
      'Add New Employee',
      'Adds an employee across Members, Growth, Training assignments, and Schedule.',
      `
        <form id="modal-add-person-form">
          <div class="field-block">
            <label class="field-label">Full Name</label>
            <input name="name" class="field" placeholder="e.g., Jordan Patel" required>
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">Job Position</label>
              <input name="title" class="field" placeholder="e.g., Operations Specialist" required>
            </div>
            <div class="field-block">
              <label class="field-label">Department</label>
              <select name="department" class="field">
                ${state.organization.departments.map(d => `<option>${esc(d)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">Team / Location</label>
              <select name="team" class="field">
                ${state.organization.teams.map(t => `<option>${esc(t)}</option>`).join('')}
              </select>
            </div>
            <div class="field-block">
              <label class="field-label">Organizational Role</label>
              <select name="roleLevel" class="field">
                <option>Employee</option>
                <option>Team Lead</option>
              </select>
            </div>
          </div>
          <div class="field-block">
            <label class="field-label">Work Email</label>
            <input name="email" type="email" class="field" placeholder="name@northline.demo" required>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">Cancel</button>
            <button type="submit" class="btn">${icon('plus', 14)} Add Employee</button>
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
              <span class="badge blue">${esc(emp.roleLevel)}</span>
              <span class="badge yellow">${esc(emp.team)}</span>
              <span class="badge">${esc(emp.status)}</span>
            </div>
            <div style="font-size:12.5px;color:var(--muted);margin-top:6px">${esc(emp.email)} · ${esc(emp.phone)} · ${esc(emp.location)}</div>
          </div>
        </div>

        ${!isEmployee ? `
          <div class="field-block">
            <label class="field-label">Skills (${displaySkills.length})</label>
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
            ` : '<p style="color:var(--muted);font-size:12.5px;margin:0">No skills added to this profile yet.</p>'}
          </div>
          <div class="grid-3" style="margin-bottom:16px">
            <div class="card compact">
              <div style="font-size:11px;color:var(--muted)">Training Readiness</div>
              <strong style="font-size:20px">${prog.pct}%</strong>
              <div style="font-size:11.5px;color:var(--muted)">${prog.completed}/${prog.total} modules</div>
            </div>
            <div class="card compact">
              <div style="font-size:11px;color:var(--muted)">Open Tasks</div>
              <strong style="font-size:20px">${empTasks.length}</strong>
              <div style="font-size:11.5px;color:var(--muted)">In Workload</div>
            </div>
            <div class="card compact">
              <div style="font-size:11px;color:var(--muted)">Scheduled Events</div>
              <strong style="font-size:20px">${empEvents.length}</strong>
              <div style="font-size:11.5px;color:var(--muted)">Assigned</div>
            </div>
          </div>
        ` : `
          <div class="callout" style="margin-bottom:14px">
            ${icon('lock', 16)}
            <span>Colleague directory view: individual training scores and HR notes are restricted to administrators.</span>
          </div>
        `}

        <div class="modal-foot">
          <button type="button" class="btn secondary" data-action="close-modal">Close</button>
          ${!isEmployee ? `
            ${state.cloudMode ? '' : `<button type="button" class="btn yellow" data-action="preview-as-employee" data-id="${emp.id}">Switch to Employee View</button>`}
            <button type="button" class="btn" data-action="open-growth-for-emp" data-id="${emp.id}">Open Growth Profile</button>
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
      `${tpl.industry} · ${tpl.type} · ${tpl.durationMin} min`,
      `
        <p style="margin-top:0;color:var(--ink-2)">${esc(tpl.summary)}</p>
        <div class="stack" style="gap:9px;margin-top:14px">
          ${tpl.blocks.map((b, i) => {
            let detail = b.body || '';
            if (b.type === 'quiz') detail = `${b.question}${(b.options || []).length ? ` — ${b.options.length} answer options` : ''}`;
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
          <button type="button" class="btn secondary" data-action="close-modal">Close</button>
          <button type="button" class="btn secondary" data-action="edit-template" data-id="${tpl.id}">${icon('edit', 14)} Edit Template</button>
          <button type="button" class="btn yellow" data-action="open-assign-template" data-id="${tpl.id}">Assign to Team</button>
          <button type="button" class="btn" data-action="duplicate-template" data-id="${tpl.id}">${icon('copy', 14)} Duplicate & Customize</button>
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
            <small style="color:var(--muted)">${esc(when)}</small>
            <span class="badge ${cls}">${status}</span>
          </div>
        </div>
      `;
    }).filter(Boolean);
    const done = trn.assignedTo.filter(eid => state.trainingProgress[eid]?.[trnId]?.completed).length;
    return shell(
      `${trn.title} — Completion Roster`,
      `${done} of ${trn.assignedTo.length} assigned employees completed · Due ${trn.dueDate ? Store.formatShortDate(trn.dueDate) : 'not set'}`,
      rows.length
        ? `<div class="stack" style="gap:2px">${rows.join('')}</div>`
        : `<div class="empty-state"><strong>No employees assigned yet</strong><span>Edit this module in the builder to assign it.</span></div>`,
      true
    );
  }

  function renderAssignTemplateModal(state, tplId) {
    const tpl = state.templates.find(t => t.id === tplId);
    if (!tpl) return '';
    return shell(
      `Assign Template: ${tpl.title}`,
      'Creates a published Training module from this template and notifies selected assignees.',
      `
        <form id="modal-assign-template-form">
          <input type="hidden" name="templateId" value="${esc(tpl.id)}">
          <div class="field-block">
            <label class="field-label">Published Module Title</label>
            <input name="title" class="field" value="${esc(tpl.title)}" required>
          </div>
          <div class="field-block">
            <label class="field-label">Target Department</label>
            <select name="department" class="field">
              <option>All Departments</option>
              ${state.organization.departments.map(d => `<option>${esc(d)}</option>`).join('')}
            </select>
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">Complete By (optional)</label>
              <input name="dueDate" type="date" class="field" value="${Store.shiftDate(7)}">
            </div>
            <div class="field-block">
              <label class="field-label">Category</label>
              <input class="field" value="${esc(tpl.type)}" disabled>
            </div>
          </div>
          <div class="field-block">
            <label class="field-label">Select Assignees</label>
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
            <button type="button" class="btn secondary" data-action="close-modal">Cancel</button>
            <button type="submit" class="btn">${icon('send', 14)} Publish & Assign</button>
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
      'Add Development Goal',
      emp ? `Assign a personal growth milestone for ${emp.name}` : '',
      `
        <form id="modal-add-goal-form">
          <input type="hidden" name="empId" value="${esc(empId)}">
          <div class="field-block">
            <label class="field-label">Goal Title</label>
            <input name="title" class="field" placeholder="e.g., Complete Service Recovery workshop" required>
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">Target Date</label>
              <input name="due" type="date" class="field" value="${Store.shiftDate(14)}" required>
            </div>
            <div class="field-block">
              <label class="field-label">Project (optional)</label>
              <select name="projectId" class="field">
                <option value="">No project</option>
                ${projects.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">Field</label>
              <select name="field" class="field">
                <option value="">No field</option>
                ${Catalog.PROFESSIONAL_FIELDS.map(fd => `<option value="${esc(fd)}">${esc(fd)}</option>`).join('')}
                <option value="Custom">Custom…</option>
              </select>
            </div>
            <div class="field-block">
              <label class="field-label">Custom field</label>
              <input name="customField" class="field" maxlength="60" placeholder="Only if you chose Custom">
            </div>
          </div>
          <div class="field-block">
            <label class="field-label">Skills to acquire</label>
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
            <button type="button" class="btn secondary" data-action="close-modal">Cancel</button>
            <button type="submit" class="btn">Save Goal</button>
          </div>
        </form>
      `
    );
  }

  function renderAddFeedbackModal(state, empId) {
    const emp = Store.getEmployee(empId);
    return shell(
      'Add Feedback & Evaluation Note',
      emp ? `Log coaching feedback for ${emp.name}` : '',
      `
        <form id="modal-add-feedback-form">
          <input type="hidden" name="empId" value="${esc(empId)}">
          <div class="field-block">
            <label class="field-label">Evaluation Note</label>
            <textarea name="note" class="field" placeholder="Share constructive feedback or milestone recognition..." required></textarea>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">Cancel</button>
            <button type="submit" class="btn">Save Note</button>
          </div>
        </form>
      `
    );
  }

  function renderNewChannelModal(state) {
    return shell(
      'New Chatroom Conversation',
      'Start a team channel or direct message thread.',
      `
        <form id="modal-new-channel-form">
          <div class="field-block">
            <label class="field-label">Conversation Type</label>
            <select name="kind" class="field">
              <option value="Team Channel">Team Channel</option>
              <option value="Group Chat">Group Chat</option>
              <option value="Direct Message">Direct Message</option>
            </select>
          </div>
          <div class="field-block">
            <label class="field-label">Channel Name, Group Name or Person</label>
            <input name="name" class="field" placeholder="e.g., weekend-shift-coordination" required>
          </div>
          <div class="field-block">
            <label class="field-label">Topic / Purpose</label>
            <input name="topic" class="field" placeholder="Brief description of this conversation">
          </div>
          <div class="field-block">
            <label class="field-label">Members (used for Group Chats)</label>
            <div style="max-height:140px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:8px">
              ${(state.employees || []).map(e => `
                <label class="checklist-item">
                  <input type="checkbox" name="memberIds" value="${e.id}">
                  <span>${esc(e.name)} (${esc(e.department)})</span>
                </label>
              `).join('') || '<span style="font-size:12px;color:var(--muted)">No members yet.</span>'}
            </div>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">Cancel</button>
            <button type="submit" class="btn">Create Conversation</button>
          </div>
        </form>
      `
    );
  }

  function renderAddAnnouncementModal(state, spaceId) {
    return shell(
      'Post Space Announcement',
      'Publishes to the selected Space and notifies team members.',
      `
        <form id="modal-add-announcement-form">
          <input type="hidden" name="spaceId" value="${esc(spaceId)}">
          <div class="field-block">
            <label class="field-label">Announcement Title</label>
            <input name="title" class="field" required placeholder="e.g., Updated Q1 Safety Guidelines">
          </div>
          <div class="field-block">
            <label class="field-label">Message</label>
            <textarea name="body" class="field" required placeholder="Write the announcement details..."></textarea>
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">Address to Groups</label>
              <div style="max-height:100px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:8px">
                ${(state.groups || []).map(g => `
                  <label class="checklist-item"><input type="checkbox" name="audienceGroupIds" value="${g.id}"><span>${esc(g.name)}</span></label>
                `).join('') || '<span style="font-size:12px;color:var(--muted)">No groups yet.</span>'}
              </div>
            </div>
            <div class="field-block">
              <label class="field-label">Address to Departments</label>
              <div style="max-height:100px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:8px">
                ${(state.organization.departments || []).map(d => `
                  <label class="checklist-item"><input type="checkbox" name="audienceDepartmentIds" value="${esc(d)}"><span>${esc(d)}</span></label>
                `).join('')}
              </div>
            </div>
          </div>
          <div class="field-block">
            <label class="field-label">Attach files (from this Space)</label>
            <div style="max-height:100px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:8px">
              ${(state.spaceDocs || []).filter(d => d.spaceId === spaceId).map(d => `
                <label class="checklist-item"><input type="checkbox" name="attachments" value="${esc(d.title)}"><span>${esc(d.title)} (${esc(d.format)})</span></label>
              `).join('') || '<span style="font-size:12px;color:var(--muted)">No files in this Space yet.</span>'}
            </div>
          </div>
          <label class="checklist-item">
            <input type="checkbox" name="pinned" value="1" checked>
            <span>Pin announcement to top of Space</span>
          </label>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">Cancel</button>
            <button type="submit" class="btn">${icon('megaphone', 14)} Publish Announcement</button>
          </div>
        </form>
      `
    );
  }

  function renderAddSpaceDocModal(state, spaceId, folderId) {
    return shell(
      'Add Shared Resource',
      'Add a folder document or knowledge link to this Space.',
      `
        <form id="modal-add-space-doc-form">
          <input type="hidden" name="spaceId" value="${esc(spaceId)}">
          <input type="hidden" name="folderId" value="${esc(folderId || '')}">
          <div class="field-block">
            <label class="field-label">Document Title</label>
            <input name="title" class="field" required placeholder="e.g., Shift Handoff Quick Guide">
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">Folder</label>
              <input name="folder" class="field" value="SOPs" required>
            </div>
            <div class="field-block">
              <label class="field-label">Format</label>
              <select name="format" class="field">
                <option>Document</option>
                <option>Policy PDF</option>
                <option>Spreadsheet</option>
                <option>Playbook</option>
              </select>
            </div>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">Cancel</button>
            <button type="submit" class="btn">Add Resource</button>
          </div>
        </form>
      `
    );
  }

  function renderAddSpaceNoteModal(state, spaceId) {
    return shell(
      'Add Collaborative Board Note',
      'Share an operational update or reference note in this Space.',
      `
        <form id="modal-add-space-note-form">
          <input type="hidden" name="spaceId" value="${esc(spaceId)}">
          <div class="field-block">
            <label class="field-label">Note Title</label>
            <input name="title" class="field" required placeholder="e.g., Equipment Inspection Schedule">
          </div>
          <div class="field-block">
            <label class="field-label">Note Content</label>
            <textarea name="body" class="field" required placeholder="Write note for team members..."></textarea>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">Cancel</button>
            <button type="submit" class="btn">Post Note</button>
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
      `Folder: ${doc.folder} · Format: ${doc.format} · Updated ${Store.formatDate(doc.updated)}`,
      `
        <div class="callout" style="margin-bottom:14px">
          ${icon('reporting', 18)}
          <div>
            <strong>${state.cloudMode ? 'Shared Resource Index Entry' : 'Demo Resource Preview'}</strong>
            <div style="margin-top:4px">${state.cloudMode
              ? 'This title, folder, and format are stored in Firestore so your team can find the resource. File hosting is not enabled on the free Spark plan, so the document contents themselves are not uploaded here.'
              : 'In production, this opens the centralized document viewer or linked cloud file inside Worksemble Space.'}</div>
          </div>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn" data-action="close-modal">Close</button>
        </div>
      `
    );
  }

  function renderCreateSpaceModal(state) {
    const depts = (state.organization && state.organization.departments) || [];
    const teams = (state.organization && state.organization.teams) || [];
    return shell(
      'Create Shared Space',
      'Spaces group announcements, shared resources, and collaborative board notes by audience.',
      `
        <form id="modal-create-space-form">
          <div class="field-block">
            <label class="field-label">Space Name</label>
            <input name="name" class="field" required maxlength="80" placeholder="e.g., Operations Hub">
          </div>
          <div class="field-block">
            <label class="field-label">Description</label>
            <textarea name="description" class="field" style="min-height:64px" placeholder="What team members will find in this Space..."></textarea>
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">Access</label>
              <select name="access" class="field">
                <option value="all">Everyone in the workspace</option>
                <option value="leads">Owners, admins, managers &amp; leads</option>
                <option value="department">One department</option>
                <option value="team">One team</option>
              </select>
            </div>
            <div class="field-block">
              <label class="field-label">Department / Team (for restricted access)</label>
              <select name="accessValue" class="field">
                ${depts.map(d => `<option value="${esc(d)}">Department: ${esc(d)}</option>`).join('')}
                ${teams.map(t => `<option value="${esc(t)}">Team: ${esc(t)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">Cancel</button>
            <button type="submit" class="btn">${icon('plus', 14)} Create Space</button>
          </div>
        </form>
      `
    );
  }

  function renderCreateEventModal(state) {
    return shell(
      'Create Organizational Event',
      'Visible immediately on Calendar and in participants’ Employee schedules.',
      `
        <form id="modal-create-event-form">
          <div class="field-block">
            <label class="field-label">Event Title</label>
            <input name="title" class="field" required placeholder="e.g., Monthly Quality Review">
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">Event Type</label>
              <select name="type" class="field">
                ${Schedule.EVENT_TYPES.map(t => `<option value="${t.key}">${esc(t.label)}</option>`).join('')}
              </select>
            </div>
            <div class="field-block">
              <label class="field-label">Recurrence</label>
              <select name="recurrence" class="field">
                <option>One-time</option>
                <option>Weekly</option>
                <option>Bi-weekly</option>
                <option>Monthly</option>
              </select>
            </div>
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">Date</label>
              <input name="date" type="date" class="field" value="${Store.shiftDate(1)}" required>
            </div>
            <div class="field-block">
              <label class="field-label">Location / Link</label>
              <input name="location" class="field" value="Downtown Hub / Stream" required>
            </div>
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">Start Time</label>
              <input name="start" type="time" class="field" value="10:00" required>
            </div>
            <div class="field-block">
              <label class="field-label">End Time</label>
              <input name="end" type="time" class="field" value="11:00" required>
            </div>
          </div>
          <div class="field-block">
            <label class="field-label">Description</label>
            <textarea name="description" class="field" style="min-height:68px" placeholder="Agenda or preparation notes..."></textarea>
          </div>
          <div class="field-block">
            <label class="field-label">Assign Participants</label>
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
              <label class="field-label">Or address a Group</label>
              <div style="max-height:110px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:8px">
                ${(state.groups || []).map(g => `
                  <label class="checklist-item">
                    <input type="checkbox" name="audienceGroupIds" value="${g.id}">
                    <span>${esc(g.name)} (${(g.memberEmployeeIds || []).length})</span>
                  </label>
                `).join('') || '<span style="font-size:12px;color:var(--muted)">No groups yet.</span>'}
              </div>
            </div>
            <div class="field-block">
              <label class="field-label">Or address a Department</label>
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
            <button type="button" class="btn secondary" data-action="close-modal">Cancel</button>
            <button type="submit" class="btn">${icon('plus', 14)} Save Event</button>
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
          <span class="badge">${esc(ev.recurrence || 'One-time')}</span>
          <span class="badge">${icon('pin', 12)} ${esc(ev.location)}</span>
        </div>
        <p style="margin:0 0 16px;color:var(--ink-2)">${esc(ev.description || 'No description provided.')}</p>
        <div class="field-label">Participants (${ev.participants.length})</div>
        <div class="filter-pills" style="margin-bottom:14px">
          ${ev.participants.map(pid => {
            const p = Store.getEmployee(pid);
            return p ? `<span class="badge blue">${esc(p.name)}</span>` : '';
          }).join('')}
        </div>
        ${(ev.audienceGroupIds || []).length || (ev.audienceDepartmentIds || []).length ? `
          <div class="field-label">Also addressed to</div>
          <div class="filter-pills" style="margin-bottom:14px">
            ${(ev.audienceGroupIds || []).map(gid => {
              const g = (state.groups || []).find(x => x.id === gid);
              return g ? `<span class="badge yellow">${esc(g.name)} group</span>` : '';
            }).join('')}
            ${(ev.audienceDepartmentIds || []).map(d => `<span class="badge blue">${esc(d)} dept.</span>`).join('')}
          </div>
        ` : ''}
        <div class="modal-foot">
          ${canDeleteEvent ? `<button type="button" class="btn danger" data-action="delete-event" data-id="${ev.id}">Delete Event</button>` : ''}
          <button type="button" class="btn" data-action="close-modal">Close</button>
        </div>
      `
    );
  }

  function renderCreateTaskModal(state) {
    return shell(
      'Assign Responsibility / Task',
      'Appears immediately on the Workload board and in the assignee’s Employee workspace.',
      `
        <form id="modal-create-task-form">
          <div class="field-block">
            <label class="field-label">Task Title</label>
            <input name="title" class="field" required placeholder="e.g., Prepare safety equipment audit">
          </div>
          <div class="field-block">
            <label class="field-label">Instructions / Details</label>
            <textarea name="description" class="field" style="min-height:70px" placeholder="Clear expectations and handoff instructions..."></textarea>
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">Assign To</label>
              <select name="assigneeId" class="field">
                ${state.employees.length
                  ? state.employees.map(e => `<option value="${e.id}">${esc(e.name)} (${esc(e.team)})</option>`).join('')
                  : '<option value="">No employees in this workspace yet</option>'}
              </select>
            </div>
            <div class="field-block">
              <label class="field-label">Priority</label>
              <select name="priority" class="field">
                <option value="high">High</option>
                <option value="medium" selected>Medium</option>
                <option value="normal">Normal</option>
              </select>
            </div>
          </div>
          <div class="field-block">
            <label class="field-label">Deadline</label>
            <input name="deadline" type="date" class="field" value="${Store.shiftDate(2)}" required>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">Cancel</button>
            <button type="submit" class="btn">${icon('plus', 14)} Assign Task</button>
          </div>
        </form>
      `
    );
  }

  function renderCreateDepartmentModal(state) {
    return shell(
      'Create Department',
      'Departments group members by function across your Team.',
      `
        <form id="modal-create-department-form">
          <div class="field-block">
            <label class="field-label">Department name</label>
            <input name="name" class="field" required maxlength="60" placeholder="e.g., Accounting">
          </div>
          <div class="field-block">
            <label class="field-label">Description</label>
            <textarea name="description" class="field" maxlength="300" style="min-height:64px" placeholder="What this department is responsible for..."></textarea>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">Cancel</button>
            <button type="submit" class="btn">${icon('plus', 14)} Create Department</button>
          </div>
        </form>
      `
    );
  }

  function renderManageDepartmentModal(state, name) {
    return shell(
      `Manage ${name || 'Department'} Members`,
      'Checked members belong to this department; unchecking moves them to another department.',
      `
        <form id="modal-manage-department-form">
          <input type="hidden" name="departmentName" value="${esc(name || '')}">
          <div class="stack" style="gap:8px;max-height:360px;overflow:auto">
            ${(state.employees || []).map(e => `
              <label class="checklist-item">
                <input type="checkbox" name="memberIds" value="${e.id}" ${e.department === name ? 'checked' : ''}>
                <span>
                  <strong>${esc(e.name)}</strong>
                  <div style="font-size:11.5px;color:var(--muted)">${esc(e.title || '')} · currently: ${esc(e.department || 'Unassigned')}</div>
                </span>
              </label>
            `).join('') || '<div class="empty-state"><strong>No members in this workspace yet</strong></div>'}
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">Cancel</button>
            <button type="submit" class="btn">${icon('check', 14)} Save Members</button>
          </div>
        </form>
      `
    );
  }

  function renderCreateGroupModal(state, groupId) {
    const group = groupId ? (state.groups || []).find(g => g.id === groupId) : null;
    const selected = new Set(group ? group.memberEmployeeIds || [] : []);
    return shell(
      group ? `Edit Group · ${group.name}` : 'Create Group',
      'Groups can include members from different departments, levels and regions.',
      `
        <form id="modal-create-group-form">
          <input type="hidden" name="groupId" value="${group ? group.id : ''}">
          <div class="field-block">
            <label class="field-label">Group name</label>
            <input name="name" class="field" required maxlength="60" value="${group ? esc(group.name) : ''}" placeholder="e.g., Leadership Circle">
          </div>
          <div class="field-block">
            <label class="field-label">Description</label>
            <textarea name="description" class="field" maxlength="300" style="min-height:60px" placeholder="What this group is for...">${group ? esc(group.description || '') : ''}</textarea>
          </div>
          <div class="field-block">
            <label class="field-label">Members</label>
            <div class="stack" style="gap:8px;max-height:300px;overflow:auto">
              ${(state.employees || []).map(e => `
                <label class="checklist-item">
                  <input type="checkbox" name="memberIds" value="${e.id}" ${selected.has(e.id) ? 'checked' : ''}>
                  <span>
                    <strong>${esc(e.name)}</strong>
                    <div style="font-size:11.5px;color:var(--muted)">${esc(e.title || '')} · ${esc(e.department || '')}</div>
                  </span>
                </label>
              `).join('') || '<div class="empty-state"><strong>No members yet</strong></div>'}
            </div>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">Cancel</button>
            <button type="submit" class="btn">${icon('check', 14)} ${group ? 'Save Group' : 'Create Group'}</button>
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
      project ? `Manage Project · ${project.name}` : 'Create Project',
      'Projects are workstreams inside your Team. Assign members and a role per member.',
      `
        <form id="modal-project-form">
          <input type="hidden" name="projectId" value="${project ? project.id : ''}">
          <div class="field-block">
            <label class="field-label">Project name</label>
            <input name="name" class="field" required maxlength="80" value="${project ? esc(project.name) : ''}" placeholder="e.g., Product assurance">
          </div>
          <div class="field-row">
            <div class="field-block">
              <label class="field-label">Status</label>
              <select name="status" class="field">
                ${['active', 'paused', 'completed'].map(s => `<option value="${s}" ${project && project.status === s ? 'selected' : ''}>${s.charAt(0).toUpperCase() + s.slice(1)}</option>`).join('')}
              </select>
            </div>
            <div class="field-block">
              <label class="field-label">Description</label>
              <input name="description" class="field" maxlength="500" value="${project ? esc(project.description) : ''}" placeholder="What this project delivers">
            </div>
          </div>
          <div class="field-block">
            <label class="field-label">Members &amp; project roles</label>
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
                  <select name="role_${e.id}" class="field" style="max-width:120px;min-height:34px;padding:4px 8px" aria-label="${esc(e.name)} — project role">
                    ${roleOptions.map(r => `<option value="${r}" ${((roles[e.id] || 'Viewer') === r) ? 'selected' : ''}>${r}</option>`).join('')}
                  </select>
                </div>
              `).join('') || '<div class="empty-state"><strong>No members yet</strong></div>'}
            </div>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">Cancel</button>
            <button type="submit" class="btn">${icon('check', 14)} ${project ? 'Save Project' : 'Create Project'}</button>
          </div>
        </form>
      `
    );
  }

  function renderCreateFolderModal(state, spaceId, parentId) {
    return shell(
      'New Folder',
      'Folders organize files inside a Space like a drive.',
      `
        <form id="modal-create-folder-form">
          <input type="hidden" name="spaceId" value="${esc(spaceId)}">
          <input type="hidden" name="parentId" value="${esc(parentId || '')}">
          <div class="field-block">
            <label class="field-label">Folder Name</label>
            <input name="name" class="field" required maxlength="80" placeholder="e.g., Contracts 2027">
          </div>
          <div class="modal-foot">
            <button type="button" class="btn secondary" data-action="close-modal">Cancel</button>
            <button type="submit" class="btn">${icon('plus', 14)} Create Folder</button>
          </div>
        </form>
      `
    );
  }

  return { render };
})();
