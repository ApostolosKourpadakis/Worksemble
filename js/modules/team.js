/* Worksemble Team Organizer Module: Personnel, Chatroom, Space */
import { tr, trv } from '../i18n/i18n.ts';
import { accountBadge, accountButton, teamCodeButton } from '../cloud/joining-view.ts';

import { say } from './mentions.ts';

window.Worksemble = window.Worksemble || {};

window.Worksemble.Team = (() => {
  const { Store, UI } = window.Worksemble;
  const { esc, icon, avatar, pageHeader, kpiCard } = UI;

  /* =========================================================
     1. PERSONNEL SUBMODULE
     ========================================================= */
  function cloudMembershipRole(state) {
    return (state.cloudMode && state.cloud && state.cloud.membership && state.cloud.membership.role) || null;
  }

  function departmentRecords(state) {
    const employees = state.employees || [];
    const docs = Array.isArray(state.departments) ? state.departments : [];
    const names = (state.organization && state.organization.departments) || [];
    const byName = new Map(docs.map(d => [d.name, d]));
    const allNames = [...new Set([...names, ...docs.map(d => d.name)].filter(Boolean))];
    return allNames.map((name, i) => {
      const doc = byName.get(name);
      return {
        id: doc ? doc.id : `derived_${i}`,
        name,
        description: doc ? doc.description : '',
        persisted: !!doc,
        members: employees.filter(e => e.department === name)
      };
    });
  }

  function renderDepartments(state, canManage) {
    const departments = departmentRecords(state);
    return `
      <div class="grid-2">
        ${departments.map(dept => `
          <div class="card">
            <div class="row between wrap" style="margin-bottom:10px">
              <div>
                <h3 style="margin:0">${esc(dept.name)}</h3>
                <p style="margin:4px 0 0;color:var(--muted);font-size:12.5px">${esc(dept.description || tr('No description yet.'))}</p>
              </div>
              <span class="badge blue">${dept.members.length === 1 ? tr('{0} member', dept.members.length) : tr('{0} members', dept.members.length)}</span>
            </div>
            <div class="row wrap" style="gap:6px;margin-bottom:12px">
              ${dept.members.slice(0, 6).map(m => `<span class="badge">${esc(m.name)}</span>`).join('')
                || `<span style="font-size:12.5px;color:var(--muted)">${tr('No members yet.')}</span>`}
              ${dept.members.length > 6 ? `<span class="badge">+${dept.members.length - 6}</span>` : ''}
            </div>
            ${canManage ? `
              <div class="row wrap">
                <button type="button" class="btn sm secondary" data-action="manage-department" data-name="${esc(dept.name)}">${icon('personnel', 14)} ${tr('Manage members')}</button>
                <button type="button" class="btn sm secondary" data-action="edit-department" data-name="${esc(dept.name)}">${icon('edit', 14)} ${tr('Rename')}</button>
                ${dept.persisted && dept.members.length === 0 ? `<button type="button" class="btn sm danger" data-action="delete-department" data-id="${dept.id}" data-name="${esc(dept.name)}">${icon('trash', 14)} ${tr('Delete')}</button>` : ''}
              </div>
            ` : ''}
          </div>
        `).join('') || `
          <div class="card empty-state" style="grid-column:1/-1">
            <strong>${tr('No departments yet')}</strong>
            <span>${tr('Create your first department to organize members by function.')}</span>
          </div>
        `}
      </div>
    `;
  }

  function renderGroups(state, canManage) {
    const groups = Array.isArray(state.groups) ? state.groups : [];
    return `
      <div class="grid-2">
        ${groups.map(group => {
          const members = (group.memberEmployeeIds || [])
            .map(id => state.employees.find(e => e.id === id))
            .filter(Boolean);
          return `
            <div class="card">
              <div class="row between wrap" style="margin-bottom:10px">
                <div>
                  <h3 style="margin:0">${esc(group.name)}</h3>
                  <p style="margin:4px 0 0;color:var(--muted);font-size:12.5px">${esc(group.description || tr('No description yet.'))}</p>
                </div>
                <span class="badge yellow">${members.length === 1 ? tr('{0} member', members.length) : tr('{0} members', members.length)}</span>
              </div>
              <div class="row wrap" style="gap:6px;margin-bottom:12px">
                ${members.slice(0, 8).map(m => `<span class="badge">${esc(m.name)}</span>`).join('')
                  || `<span style="font-size:12.5px;color:var(--muted)">${tr('No members yet.')}</span>`}
                ${members.length > 8 ? `<span class="badge">+${members.length - 8}</span>` : ''}
              </div>
              ${canManage ? `
                <div class="row wrap">
                  <button type="button" class="btn sm secondary" data-action="manage-group" data-id="${group.id}">${icon('edit', 14)} ${tr('Manage')}</button>
                  <button type="button" class="btn sm danger" data-action="delete-group" data-id="${group.id}" data-name="${esc(group.name)}">${icon('trash', 14)} ${tr('Delete')}</button>
                </div>
              ` : ''}
            </div>
          `;
        }).join('') || `
          <div class="card empty-state" style="grid-column:1/-1">
            <strong>${tr('No groups yet')}</strong>
            <span>${tr('Groups bring together members from different departments, levels and regions.')}</span>
          </div>
        `}
      </div>
    `;
  }

  function renderProjects(state, canManage) {
    const projects = Array.isArray(state.projects) ? state.projects : [];
    const statusTone = { active: 'success', paused: 'yellow', completed: 'blue' };
    return `
      <div class="grid-2">
        ${projects.map(project => {
          const members = (project.memberEmployeeIds || [])
            .map(id => ({ emp: state.employees.find(e => e.id === id), role: (project.memberRoles || {})[id] || 'Viewer' }))
            .filter(x => x.emp);
          return `
            <div class="card">
              <div class="row between wrap" style="margin-bottom:10px">
                <div>
                  <h3 style="margin:0">${esc(project.name)}</h3>
                  <p style="margin:4px 0 0;color:var(--muted);font-size:12.5px">${esc(project.description || tr('No description yet.'))}</p>
                </div>
                <span class="badge ${statusTone[project.status] || 'blue'}">${esc(trv(project.status))}</span>
              </div>
              <div class="row wrap" style="gap:6px;margin-bottom:12px">
                ${members.slice(0, 8).map(m => `<span class="badge">${esc(m.emp.name)} · ${esc(trv(m.role))}</span>`).join('')
                  || `<span style="font-size:12.5px;color:var(--muted)">${tr('No members yet.')}</span>`}
                ${members.length > 8 ? `<span class="badge">+${members.length - 8}</span>` : ''}
              </div>
              ${canManage ? `
                <div class="row wrap">
                  <button type="button" class="btn sm secondary" data-action="manage-project" data-id="${project.id}">${icon('edit', 14)} ${tr('Manage')}</button>
                  <button type="button" class="btn sm danger" data-action="delete-project" data-id="${project.id}" data-name="${esc(project.name)}">${icon('trash', 14)} ${tr('Delete')}</button>
                </div>
              ` : ''}
            </div>
          `;
        }).join('') || `
          <div class="card empty-state" style="grid-column:1/-1">
            <strong>${tr('No projects yet')}</strong>
            <span>${tr('Projects are workstreams inside your Team, each with its own members and roles.')}</span>
          </div>
        `}
      </div>
    `;
  }

  function renderPersonnel(state) {
    const isEmployee = state.role === 'employee';
    const cloudRole = cloudMembershipRole(state);
    const canAddEmployee = !isEmployee && (!state.cloudMode || ['owner', 'admin'].includes(cloudRole));
    const canManageDepartments = !isEmployee && (!state.cloudMode || ['owner', 'admin'].includes(cloudRole));
    const canManageGroups = canManageDepartments;
    const tab = ['departments', 'groups', 'projects'].includes(state.ui.membersTab) ? state.ui.membersTab : 'members';
    const q = (state.ui.personnelQuery || '').toLowerCase();
    const deptFilter = state.ui.personnelDept || 'All';

    const list = state.employees.filter(e => {
      const matchesDept = deptFilter === 'All' || e.department === deptFilter;
      const matchesQuery = [e.name, e.title, e.department, e.team, e.location].join(' ').toLowerCase().includes(q);
      return matchesDept && matchesQuery;
    });

    const headerAction = tab === 'departments'
      ? (canManageDepartments ? `<button type="button" class="btn" data-action="open-create-department">${icon('plus', 15)} ${tr('New Department')}</button>` : '')
      : tab === 'groups'
        ? (canManageGroups ? `<button type="button" class="btn" data-action="open-create-group">${icon('plus', 15)} ${tr('New Group')}</button>` : '')
        : tab === 'projects'
          ? (canManageGroups ? `<button type="button" class="btn" data-action="open-create-project">${icon('plus', 15)} ${tr('New Project')}</button>` : '')
          : (canAddEmployee ? `${teamCodeButton(state)}<button type="button" class="btn" data-action="open-add-person">${icon('plus', 15)} ${tr('Add Employee')}</button>` : '');

    return `
      ${pageHeader(
        tr('Team Organizer / Members'),
        tr('Members Directory & Organization'),
        isEmployee
          ? tr('Browse teammates across departments, teams, and locations.')
          : tr('Manage members, departments, roles, and consolidated cross-module profiles.'),
        headerAction
      )}

      <div class="tabs" style="margin-bottom:16px">
        <button type="button" class="tab-btn ${tab === 'members' ? 'active' : ''}" data-action="select-members-tab" data-tab="members">${icon('personnel', 14)} ${tr('Members')}</button>
        <button type="button" class="tab-btn ${tab === 'departments' ? 'active' : ''}" data-action="select-members-tab" data-tab="departments">${icon('space', 14)} ${tr('Departments')}</button>
        <button type="button" class="tab-btn ${tab === 'groups' ? 'active' : ''}" data-action="select-members-tab" data-tab="groups">${icon('personnel', 14)} ${tr('Groups')}</button>
        <button type="button" class="tab-btn ${tab === 'projects' ? 'active' : ''}" data-action="select-members-tab" data-tab="projects">${icon('reporting', 14)} ${tr('Projects')}</button>
      </div>

      ${tab === 'members' ? `
      <div class="grid-4" style="margin-bottom:16px">
        ${kpiCard(tr('Total Members'), state.employees.length, tr('Across all departments'), 'personnel', 'blue')}
        ${kpiCard(tr('Departments'), state.organization.departments.length, tr('Active org units'), 'space', 'yellow')}
        ${kpiCard(tr('Team Leads'), state.employees.filter(e => e.roleLevel === 'Team Lead').length, tr('Unit coordinators'), 'award', 'blue')}
        ${kpiCard(tr('In Onboarding'), state.employees.filter(e => e.status === 'Onboarding').length, tr('Active first-month hires'), 'training', 'red')}
      </div>

      <div class="card">
        <div class="row between wrap" style="margin-bottom:16px">
          <div class="filter-pills">
            <button type="button" class="pill-btn ${deptFilter === 'All' ? 'active' : ''}" data-action="filter-personnel-dept" data-dept="All">${tr('All')}</button>
            ${state.organization.departments.map(d => `
              <button type="button" class="pill-btn ${deptFilter === d ? 'active' : ''}" data-action="filter-personnel-dept" data-dept="${esc(d)}">${esc(d)}</button>
            `).join('')}
          </div>
          <input id="personnel-search" class="field" style="max-width:260px" value="${esc(state.ui.personnelQuery || '')}" placeholder="${tr('Search name, role, or team...')}" aria-label="${tr('Search personnel')}">
        </div>

        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>${tr('Employee')}</th>
                <th>${tr('Position')}</th>
                <th>${tr('Department & Team')}</th>
                <th>${tr('Location')}</th>
                ${!isEmployee ? `<th>${tr('Training Progress')}</th>` : ''}
                <th>${tr('Permission')}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${list.map(emp => {
                const prog = Store.getEmployeeTrainingProgress(emp.id);
                const lvl = Store.computeMemberLevel(emp.id);
                const empSkills = Store.getMemberSkills(emp.id);
                return `
                  <tr>
                    <td>
                      <div class="row">
                        ${avatar(emp, 36)}
                        <div class="row-meta">
                          <strong>${esc(emp.name)}</strong>
                          <small>${esc(emp.email)}</small>
                          ${isEmployee ? '' : `<div class="row wrap" style="gap:6px;margin-top:5px">${accountBadge(state, emp.id)}${accountButton(state, emp.id)}</div>`}
                          ${empSkills.length ? `<div class="row wrap" style="gap:4px;margin-top:5px">${empSkills.slice(0, 3).map(sk => `<span class="badge blue">${esc(sk.name)}</span>`).join('')}${empSkills.length > 3 ? `<span class="badge">+${empSkills.length - 3}</span>` : ''}</div>` : ''}
                        </div>
                      </div>
                    </td>
                    <td>${esc(trv(emp.title))}</td>
                    <td>
                      <div>${esc(trv(emp.department))}</div>
                      <small style="color:var(--muted)">${esc(emp.team)}</small>
                    </td>
                    <td>${esc(emp.location)}</td>
                    ${!isEmployee ? `
                      <td>
                        <div class="row" style="min-width:120px">
                          <div class="progress ${prog.pct === 100 ? 'success' : ''}" style="flex:1"><span style="width:${prog.pct}%"></span></div>
                          <span style="font-size:12px;font-weight:700">${prog.pct}%</span>
                        </div>
                      </td>
                    ` : ''}
                    <td>
                      <div class="row wrap" style="gap:4px">
                        <span class="badge ${emp.roleLevel === 'Team Lead' ? 'yellow' : 'blue'}">${esc(trv(emp.roleLevel))}</span>
                        <span class="badge success" title="${tr('{0} points · {1} trainings · {2} tasks · {3} skills · {4} goals · {5} certifications', lvl.points, lvl.trainingsCompleted, lvl.tasksCompleted, lvl.skillsAcquired, lvl.goalsCompleted, lvl.certifications)}">${tr('Lv {0}', lvl.level)}</span>
                      </div>
                    </td>
                    <td style="text-align:right">
                      <div class="row" style="justify-content:flex-end;gap:6px">
                        <button type="button" class="btn sm secondary" data-action="open-person-profile" data-id="${emp.id}">${tr('Profile')}</button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join('') || `<tr><td colspan="7"><div class="empty-state"><strong>${tr('No matching members found')}</strong></div></td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
      ` : tab === 'departments' ? renderDepartments(state, canManageDepartments) : tab === 'groups' ? renderGroups(state, canManageGroups) : renderProjects(state, canManageGroups)}
    `;
  }

  /* =========================================================
     2. CHATROOM SUBMODULE
     ========================================================= */
  function renderChatroom(state) {
    const cloudRole = cloudMembershipRole(state);
    const canCreateConversation = !state.cloudMode || ['owner', 'admin', 'manager'].includes(cloudRole);
    const newConversationBtn = canCreateConversation
      ? `<button type="button" class="btn" data-action="open-new-channel">${icon('plus', 15)} ${tr('New Conversation')}</button>`
      : '';

    if (!state.channels.length) {
      return `
        ${pageHeader(
          tr('Team Organizer / Chatroom'),
          tr('Team Chatroom & Direct Messaging'),
          tr('Team channels and direct conversations your account has access to.'),
          newConversationBtn
        )}
        <div class="card empty-state">
          ${icon('chatroom', 26)}
          <strong>${tr('No conversations available yet')}</strong>
          <span>${canCreateConversation
            ? tr('Create a team channel or direct message thread to start collaborating.')
            : tr('A workspace owner, admin, or manager has not added you to a conversation yet.')}</span>
          ${canCreateConversation ? `<button type="button" class="btn" data-action="open-new-channel">${icon('plus', 15)} ${tr('New Conversation')}</button>` : ''}
        </div>
      `;
    }

    const channel = state.channels.find(c => c.id === state.ui.selectedChannelId) || state.channels[0];
    const msgs = state.messages.filter(m => m.channelId === channel.id);
    const isEmployee = state.role === 'employee';
    const isAdminRole = !isEmployee && (!state.cloudMode || ['owner', 'admin'].includes(cloudRole));
    const canPinMessages = !isEmployee;
    const currentUid = (state.cloud && state.cloud.membership && state.cloud.membership.uid) || null;
    const currentSender = state.role === 'employer' ? state.adminProfile.name : Store.getActiveEmployee().name;
    const search = (state.ui.chatSearch || '').trim().toLowerCase();
    const visibleMsgs = search
      ? msgs.filter(m => `${m.senderName} ${m.text}`.toLowerCase().includes(search))
      : msgs;
    const pinnedIds = channel.pinnedMessageIds || [];

    return `
      ${pageHeader(
        tr('Team Organizer / Chatroom'),
        tr('Team Chatroom & Direct Messaging'),
        tr('Real-time team channels and direct conversations with file sharing and message history.'),
        newConversationBtn
      )}

      <div class="chat-shell">
        <aside class="chat-sidebar">
          <div style="padding:13px 14px;border-bottom:1px solid var(--border);font-weight:750;font-size:13px">
            ${tr('Channels & Direct Messages')}
          </div>
          <div class="chat-list">
            <div style="font-size:10.5px;font-weight:700;text-transform:uppercase;color:var(--muted);padding:8px 10px">${tr('Team Channels')}</div>
            ${state.channels.filter(c => c.kind === 'Team Channel').map(ch => `
              <button type="button" class="chat-room-btn ${ch.id === channel.id ? 'active' : ''}" data-action="select-channel" data-id="${ch.id}">
                <span class="badge blue" style="padding:4px 7px">#</span>
                <div class="row-meta grow">
                  <strong>${esc(ch.name)}</strong>
                  <small style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(ch.topic)}</small>
                </div>
              </button>
            `).join('')}

            <div style="font-size:10.5px;font-weight:700;text-transform:uppercase;color:var(--muted);padding:12px 10px 8px">${tr('Group Chats')}</div>
            ${state.channels.filter(c => c.kind === 'Group Chat').map(ch => `
              <button type="button" class="chat-room-btn ${ch.id === channel.id ? 'active' : ''}" data-action="select-channel" data-id="${ch.id}">
                <span class="badge yellow" style="padding:4px 7px">@</span>
                <div class="row-meta grow">
                  <strong>${esc(ch.name)}</strong>
                  <small style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(ch.topic)}</small>
                </div>
              </button>
            `).join('') || `<div style="font-size:11.5px;color:var(--muted);padding:2px 10px 6px">${tr('No group chats yet.')}</div>`}

            <div style="font-size:10.5px;font-weight:700;text-transform:uppercase;color:var(--muted);padding:12px 10px 8px">${tr('Direct Messages')}</div>
            ${state.channels.filter(c => c.kind === 'Direct Message').map(ch => `
              <button type="button" class="chat-room-btn ${ch.id === channel.id ? 'active' : ''}" data-action="select-channel" data-id="${ch.id}">
                <span class="avatar yellow" style="width:28px;height:28px;font-size:10px">${esc(ch.name.slice(0, 2).toUpperCase())}</span>
                <div class="row-meta grow">
                  <strong>${esc(ch.name)}</strong>
                  <small>${esc(ch.topic)}</small>
                </div>
              </button>
            `).join('')}
          </div>
        </aside>

        <section class="chat-main">
          <div class="chat-head">
            <div>
              <strong style="font-size:15px">${channel.kind === 'Team Channel' ? '#' : channel.kind === 'Group Chat' ? '@' : ''}${esc(channel.name)}</strong>
              <div style="font-size:12px;color:var(--muted)">${esc(channel.topic)}</div>
            </div>
            <div class="row wrap" style="gap:8px">
              <input class="field" style="max-width:200px;min-height:34px" value="${esc(state.ui.chatSearch || '')}" data-chat-search placeholder="${tr('Search messages…')}" aria-label="${tr('Search messages')}">
              <span class="badge">${esc(channel.kind)}</span>
            </div>
          </div>

          <div class="chat-messages">
            ${visibleMsgs.map(m => {
              const isMine = m.senderUid ? m.senderUid === currentUid : m.senderName === currentSender;
              const parent = m.replyTo ? msgs.find(x => x.id === m.replyTo) : null;
              const isPinned = pinnedIds.includes(m.id);
              const mayDelete = isAdminRole || isMine;
              return `
                <div class="chat-bubble ${isMine ? 'mine' : ''}" style="${isPinned ? 'border:1px solid var(--yellow)' : ''}">
                  <div class="meta">
                    <strong>${esc(m.senderName)} (${esc(m.senderRole)})</strong>
                    <span>${esc(m.time)}${isPinned ? ` · ${tr('pinned')}` : ''}</span>
                  </div>
                  ${parent ? `<div style="font-size:11.5px;color:var(--muted);border-left:2px solid var(--border);padding-left:7px;margin-bottom:5px">↪ ${esc(parent.senderName)}: ${esc(parent.text.slice(0, 90))}</div>` : ''}
                  <div>${say(m.text)}</div>
                  ${m.attachment ? `<div class="badge yellow" style="margin-top:7px">${icon('link', 12)} ${esc(m.attachment)}</div>` : ''}
                  <div class="row wrap" style="gap:4px;margin-top:6px">
                    <button type="button" class="btn ghost sm" data-action="chat-reply" data-id="${m.id}">${icon('chatroom', 11)} ${tr('Reply')}</button>
                    ${canPinMessages ? `<button type="button" class="btn ghost sm" data-action="pin-message" data-id="${m.id}" data-pinned="${isPinned ? '1' : '0'}">${icon('pin', 11)} ${isPinned ? tr('Unpin') : tr('Pin')}</button>` : ''}
                    ${mayDelete ? `<button type="button" class="btn ghost sm" data-action="delete-message" data-id="${m.id}" data-channel="${channel.id}">${icon('trash', 11)} ${tr('Delete')}</button>` : ''}
                  </div>
                </div>
              `;
            }).join('') || `<div class="empty-state"><strong>${search ? tr('No messages match your search') : tr('Start the conversation')}</strong><span>${search ? tr('Try a different keyword.') : tr('Send the first message in this room.')}</span></div>`}
          </div>

          ${state.ui.chatReplyTo ? (() => {
            const target = msgs.find(x => x.id === state.ui.chatReplyTo);
            return `
              <div class="row between wrap" style="padding:8px 16px;border-top:1px solid var(--border);font-size:12px;color:var(--muted)">
                <span>${tr('Replying to')} <strong>${esc(target ? target.senderName : tr('message'))}</strong>${target ? `: ${esc(target.text.slice(0, 80))}` : ''}</span>
                <button type="button" class="btn ghost sm" data-action="chat-cancel-reply">${tr('Cancel')}</button>
              </div>
            `;
          })() : ''}
          <form id="chat-send-form" class="chat-compose">
            <input type="hidden" name="channelId" value="${esc(channel.id)}">
            <button type="button" class="icon-btn" data-action="toggle-chat-attachment" title="${state.cloudMode ? tr('Attach a file-name reference (files are not uploaded on the Spark plan)') : tr('Attach demo file')}">
              ${icon('link', 16)}
            </button>
            <input class="field" name="text" data-mentions placeholder="${tr('Message {0}...', channel.kind === 'Team Channel' ? '#' + esc(channel.name) : esc(channel.name))}" required autocomplete="off">
            <button type="submit" class="btn">${icon('send', 14)} ${tr('Send')}</button>
          </form>
          ${state.ui.chatDraftAttachment ? `
            <div style="padding:0 16px 10px;font-size:12px;color:var(--blue)">
              ${tr('Attached:')} <strong>${esc(state.ui.chatDraftAttachment)}</strong>
              <button type="button" class="btn ghost sm" data-action="clear-chat-attachment">${tr('Remove')}</button>
            </div>
          ` : ''}
        </section>
      </div>
    `;
  }

  /* =========================================================
     3. SPACE SUBMODULE (Distinct Collaborative Workspace)
     ========================================================= */
  function renderSpace(state) {
    const isEmployee = state.role === 'employee';
    const cloudRole = cloudMembershipRole(state);
    const canManageSpaces = !isEmployee && (!state.cloudMode || ['owner', 'admin', 'manager'].includes(cloudRole));
    const newSpaceBtn = canManageSpaces
      ? `<button type="button" class="btn ${state.spaces.length ? 'secondary' : ''}" data-action="open-create-space">${icon('plus', 15)} ${tr('New Space')}</button>`
      : '';

    if (!state.spaces.length) {
      return `
        ${pageHeader(
          tr('Team Organizer / Space'),
          tr('Shared Spaces & Knowledge Resources'),
          tr('Centralized announcements, shared folders, operational documents, and collaborative boards — separate from live chat.'),
          newSpaceBtn
        )}
        <div class="card empty-state">
          ${icon('space', 26)}
          <strong>${tr('No shared spaces yet')}</strong>
          <span>${canManageSpaces
            ? tr('Create a Space for company announcements, shared resources, and team board notes.')
            : tr('No Space has been shared with your department or team yet.')}</span>
          ${canManageSpaces ? `<button type="button" class="btn" data-action="open-create-space">${icon('plus', 15)} ${tr('New Space')}</button>` : ''}
        </div>
      `;
    }

    const activeSpaceId = state.ui.selectedSpaceId || state.spaces[0].id;
    const space = state.spaces.find(s => s.id === activeSpaceId) || state.spaces[0];

    const announcements = state.announcements.filter(a => a.spaceId === space.id);
    const docs = state.spaceDocs.filter(d => d.spaceId === space.id);
    const notes = state.spaceNotes.filter(n => n.spaceId === space.id);
    const spaceFolders = (state.spaceFolders || []).filter(f => f.spaceId === space.id);
    const activeFolder = spaceFolders.find(f => f.id === (state.ui.spaceFolderId || null)) || null;
    const currentFolderId = activeFolder ? activeFolder.id : null;
    const childFolders = spaceFolders.filter(f => (f.parentId || null) === currentFolderId);
    const folderDocs = docs.filter(d => (d.folderId || null) === currentFolderId);
    const trail = [];
    let cursor = activeFolder;
    while (cursor) {
      trail.unshift(cursor);
      cursor = spaceFolders.find(f => f.id === cursor.parentId);
    }

    return `
      ${pageHeader(
        tr('Team Organizer / Space'),
        tr('Shared Spaces & Knowledge Resources'),
        tr('Centralized announcements, shared folders, operational documents, and collaborative boards — separate from live chat.'),
        !isEmployee
          ? `${newSpaceBtn}
             <button type="button" class="btn secondary" data-action="open-add-space-doc" data-space="${space.id}" data-folder="${currentFolderId || ''}">${icon('plus', 15)} ${tr('Add Resource')}</button>
             <button type="button" class="btn" data-action="open-add-announcement" data-space="${space.id}">${icon('megaphone', 15)} ${tr('Post Announcement')}</button>`
          : `<button type="button" class="btn" data-action="open-add-space-note" data-space="${space.id}">${icon('plus', 15)} ${tr('Add Board Note')}</button>`
      )}

      <div class="row between wrap" style="margin-bottom:16px">
        <div class="tabs">
          ${state.spaces.map(sp => `
            <button type="button" class="tab-btn ${sp.id === space.id ? 'active' : ''}" data-action="select-space" data-id="${sp.id}">
              ${icon('space', 14)} ${esc(sp.name)}
            </button>
          `).join('')}
        </div>
        <span class="badge blue">${icon('lock', 12)} ${tr('Access: {0}', esc(trv(space.access)))}</span>
      </div>

      <div class="callout" style="margin-bottom:16px">
        ${icon('space', 18)}
        <div>
          <strong>${esc(space.name)}</strong> — ${esc(space.description)}
        </div>
      </div>

      <div class="split-main">
        <div class="stack">
          <div class="card">
            <div class="card-head">
              <div>
                <h3>${tr('Company & Space Announcements')}</h3>
                <p>${tr('Official updates pinned for team alignment')}</p>
              </div>
              <span class="badge yellow">${tr('{0} updates', announcements.length)}</span>
            </div>
            ${announcements.map(ann => `
              <div style="padding:14px;border:1px solid var(--border);border-radius:12px;margin-bottom:10px;background:${ann.pinned ? 'var(--yellow-soft)' : 'var(--bg)'}">
                <div class="row between" style="margin-bottom:6px">
                  <strong style="font-size:14.5px">${esc(ann.title)}</strong>
                  ${ann.pinned ? `<span class="badge yellow">${tr('Pinned')}</span>` : `<span class="badge">${Store.formatShortDate(ann.date)}</span>`}
                </div>
                <p style="margin:0 0 8px;font-size:13px;color:var(--ink-2)">${say(ann.body)}</p>
                ${(ann.attachments || []).length ? `<div class="row wrap" style="gap:5px;margin-bottom:6px">${ann.attachments.map(a => `<span class="badge yellow">${icon('link', 11)} ${esc(a)}</span>`).join('')}</div>` : ''}
                ${(ann.audienceGroupIds || []).length || (ann.audienceDepartmentIds || []).length ? `<div class="row wrap" style="gap:5px;margin-bottom:6px">${(ann.audienceGroupIds || []).map(gid => {
                  const g = (state.groups || []).find(x => x.id === gid);
                  return g ? `<span class="badge">${tr('{0} group', esc(g.name))}</span>` : '';
                }).join('')}${(ann.audienceDepartmentIds || []).map(d => `<span class="badge blue">${tr('{0} dept.', esc(d))}</span>`).join('')}</div>` : ''}
                <div style="font-size:11.5px;color:var(--muted)">${tr('Posted by {0} · {1}', esc(ann.author), Store.formatShortDate(ann.date))}</div>
              </div>
            `).join('') || `<div class="empty-state"><strong>${tr('No announcements in this space')}</strong></div>`}
          </div>

          <div class="card">
            <div class="card-head">
              <div>
                <h3>${tr('Collaborative Info Board')}</h3>
                <p>${tr('Shared team notes and operational updates')}</p>
              </div>
              <button type="button" class="btn sm secondary" data-action="open-add-space-note" data-space="${space.id}">${icon('plus', 13)} ${tr('Add Note')}</button>
            </div>
            <div class="grid-2">
              ${notes.map(nt => `
                <div style="padding:13px;border:1px solid var(--border);border-radius:11px;background:var(--surface)">
                  <strong style="display:block;margin-bottom:5px;font-size:13.5px">${esc(nt.title)}</strong>
                  <p style="margin:0 0 8px;font-size:12.5px;color:var(--ink-2)">${say(nt.body)}</p>
                  <small style="color:var(--muted)">${esc(nt.author)} · ${Store.formatShortDate(nt.date)}</small>
                </div>
              `).join('') || `<div class="empty-state"><strong>${tr('No board notes yet')}</strong></div>`}
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <div>
              <h3>${tr('Shared Folders &amp; Documents')}</h3>
              <p>${tr('Drive-like structure for {0}', esc(space.name))}</p>
            </div>
            ${!isEmployee ? `<button type="button" class="btn sm secondary" data-action="open-create-folder" data-space="${space.id}" data-parent="${currentFolderId || ''}">${icon('plus', 13)} ${tr('New Folder')}</button>` : ''}
          </div>

          <div class="row wrap" style="gap:4px;margin-bottom:12px;font-size:12.5px">
            <button type="button" class="btn ghost sm" data-action="open-folder" data-id="">${icon('space', 13)} ${tr('Root')}</button>
            ${trail.map(f => `
              <span style="color:var(--muted)">/</span>
              <button type="button" class="btn ghost sm" data-action="open-folder" data-id="${f.id}">${esc(f.name)}</button>
            `).join('')}
          </div>

          ${childFolders.length ? `
            <div class="grid-2" style="margin-bottom:12px">
              ${childFolders.map(f => {
                const count = docs.filter(d => d.folderId === f.id).length
                  + spaceFolders.filter(x => x.parentId === f.id).length;
                return `
                  <div class="list-row">
                    <div class="row">
                      <span class="kpi-icon yellow">${icon('space', 15)}</span>
                      <div class="row-meta">
                        <strong>${esc(f.name)}</strong>
                        <small>${count === 1 ? tr('{0} item', count) : tr('{0} items', count)}</small>
                      </div>
                    </div>
                    <div class="row" style="gap:4px">
                      <button type="button" class="btn sm secondary" data-action="open-folder" data-id="${f.id}">${tr('Open')}</button>
                      ${!isEmployee ? `<button type="button" class="btn sm danger" data-action="delete-folder" data-id="${f.id}" data-space="${space.id}" data-name="${esc(f.name)}">${icon('trash', 13)}</button>` : ''}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : ''}

          ${folderDocs.map(doc => `
            <div class="list-row">
              <div class="row">
                <span class="kpi-icon">${icon('reporting', 16)}</span>
                <div class="row-meta">
                  <strong>${esc(doc.title)}</strong>
                  <small>${tr('{0} · Updated {1}', esc(trv(doc.format)), Store.formatShortDate(doc.updated))}</small>
                </div>
              </div>
              <button type="button" class="btn sm secondary" data-action="preview-space-doc" data-id="${doc.id}">${tr('Open')}</button>
            </div>
          `).join('') || (childFolders.length ? '' : `<div class="empty-state"><strong>${tr('This folder is empty')}</strong></div>`)}
        </div>
      </div>
    `;
  }

  return {
    renderPersonnel,
    renderChatroom,
    renderSpace
  };
})();
