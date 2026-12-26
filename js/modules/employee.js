/* Worksemble Employee Focused Workspace ("My Home") */
window.Worksemble = window.Worksemble || {};

window.Worksemble.Employee = (() => {
  const { Store, UI } = window.Worksemble;
  const { esc, icon, avatar, pageHeader, kpiCard } = UI;

  function renderEmployeeHub(state) {
    const emp = Store.getActiveEmployee();
    const hasEmpRecord = state.employees.some(e => e.id === emp.id);
    if (!hasEmpRecord) {
      return `
        ${pageHeader(
          'Employee Workspace / My Home',
          'My Home',
          'Your account is signed in, but it is not linked to an employee record yet.'
        )}
        <div class="card empty-state">
          ${icon('personnel', 26)}
          <strong>Your employee profile is not linked yet</strong>
          <span>Ask a workspace owner or admin to add or link your employee record in Members. Once linked, your assigned training, tasks, schedule, and updates will appear here.</span>
          <div class="row wrap" style="justify-content:center;margin-top:6px">
            <button type="button" class="btn secondary" data-action="refresh-workspace">${icon('rotate', 15)} Refresh data</button>
            <button type="button" class="btn secondary" data-route="profile">${icon('profile', 15)} View Profile</button>
          </div>
        </div>
      `;
    }
    const prog = Store.getEmployeeTrainingProgress(emp.id);
    const assignedTrainings = state.trainings.filter(
      t => t.status === 'published' && (t.assignedTo.includes(emp.id) || t.assignedTo.includes('all'))
    );
    const progressMap = state.trainingProgress[emp.id] || {};
    const nextTraining = assignedTrainings.find(t => !(progressMap[t.id] && progressMap[t.id].completed));

    const myTasks = state.tasks.filter(t => t.assigneeId === emp.id);
    const openTasks = myTasks.filter(t => t.status !== 'done');

    const todayIso = Store.shiftDate(0);
    const upcomingEvents = state.events
      .filter(ev => ev.participants.includes(emp.id) && ev.date >= todayIso)
      .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));

    const recentAnnouncements = state.announcements.slice(0, 2);

    return `
      ${pageHeader(
        'Employee Workspace / My Home',
        `Welcome back, ${emp.name.split(' ')[0]}`,
        `${emp.title} · ${emp.department} (${emp.team})`,
        state.cloudMode
          ? `<button type="button" class="btn secondary" data-action="refresh-workspace">${icon('rotate', 15)} Refresh data</button>`
          : `<div class="row">
              <label for="employee-demo-picker" style="font-size:12px;color:var(--muted);font-weight:600">Preview as:</label>
              <select id="employee-demo-picker" class="field" style="min-height:36px;padding:6px 10px;width:auto">
                ${state.employees.map(e => `<option value="${e.id}" ${e.id === emp.id ? 'selected' : ''}>${esc(e.name)} (${esc(e.department)})</option>`).join('')}
              </select>
            </div>`
      )}

      <div class="ws-hero" style="margin-bottom:18px">
        <div>
          <span class="badge yellow">${nextTraining ? 'Continue Learning' : 'All Assigned Training Complete'}</span>
          <h2>${nextTraining ? esc(nextTraining.title) : 'Great work — your core training is up to date!'}</h2>
          <p>${nextTraining
            ? `${esc(nextTraining.category)} · ${nextTraining.blocks.length} interactive steps · Estimated ${nextTraining.durationMin} min.`
            : 'Review completed modules anytime or check your personal development goals in Growth.'}</p>
        </div>
        ${nextTraining
          ? `<button type="button" class="btn yellow" data-action="start-training" data-id="${nextTraining.id}">${icon('training', 16)} Continue Training</button>`
          : `<button type="button" class="btn yellow" data-route="growth">${icon('growth', 16)} View My Growth</button>`}
      </div>

      <div class="grid-4" style="margin-bottom:16px">
        ${kpiCard('My Training Progress', `${prog.pct}%`, `${prog.completed} of ${prog.total} modules done`, 'training', 'blue')}
        ${kpiCard('Open Responsibilities', openTasks.length, `${myTasks.length} total assigned`, 'workload', openTasks.length ? 'yellow' : 'blue')}
        ${kpiCard('Upcoming Events', upcomingEvents.length, upcomingEvents[0] ? `Next: ${Store.formatShortDate(upcomingEvents[0].date)}` : 'No upcoming events', 'calendar', 'blue')}
        ${kpiCard('Unread Updates', UI.unreadNotificationsCount(state), 'In Notification Center', 'notifications', UI.unreadNotificationsCount(state) ? 'red' : 'blue')}
      </div>

      <div class="split-main">
        <div class="stack">
          <div class="card">
            <div class="card-head">
              <div>
                <h3>My Assigned Responsibilities</h3>
                <p>Update task status directly — changes sync to your team's Workload board</p>
              </div>
              <button type="button" class="btn ghost sm" data-route="workload">Open Board</button>
            </div>
            ${myTasks.map(t => {
              const isDone = t.status === 'done';
              const nextStatus = t.status === 'todo' ? 'in_progress' : t.status === 'in_progress' ? 'done' : 'todo';
              return `
                <div class="list-row">
                  <div class="row">
                    <button type="button" class="icon-btn" style="width:32px;height:32px;${isDone ? 'background:var(--success-soft);color:var(--success);border-color:var(--success)' : ''}" data-action="advance-task" data-id="${t.id}" data-next="${isDone ? 'todo' : 'done'}" title="Toggle completion">
                      ${isDone ? icon('check', 15) : ''}
                    </button>
                    <div class="row-meta">
                      <strong style="${isDone ? 'text-decoration:line-through;color:var(--muted)' : ''}">${esc(t.title)}</strong>
                      <small>Due ${Store.formatShortDate(t.deadline)} · Priority: ${esc(t.priority)}</small>
                    </div>
                  </div>
                  <button type="button" class="badge ${t.status === 'done' ? 'success' : t.status === 'in_progress' ? 'blue' : 'yellow'}" style="border:0" data-action="advance-task" data-id="${t.id}" data-next="${nextStatus}">
                    ${t.status === 'done' ? 'Done' : t.status === 'in_progress' ? 'In Progress' : 'To Do'}
                  </button>
                </div>
              `;
            }).join('') || '<div class="empty-state"><strong>No assigned tasks right now</strong></div>'}
          </div>

          <div class="card">
            <div class="card-head">
              <div>
                <h3>My Training Modules</h3>
                <p>Structured short lessons & knowledge checks</p>
              </div>
              <button type="button" class="btn ghost sm" data-route="training">All Modules</button>
            </div>
            ${assignedTrainings.map(t => {
              const done = !!(progressMap[t.id] && progressMap[t.id].completed);
              return `
                <div class="list-row">
                  <div class="row-meta grow">
                    <strong>${esc(t.title)}</strong>
                    <small>${esc(t.category)} · ${t.durationMin} min · ${t.blocks.length} steps</small>
                  </div>
                  <div class="row">
                    <span class="badge ${done ? 'success' : 'yellow'}">${done ? 'Completed' : 'Pending'}</span>
                    <button type="button" class="btn sm ${done ? 'secondary' : ''}" data-action="start-training" data-id="${t.id}">
                      ${done ? 'Review' : 'Start'}
                    </button>
                  </div>
                </div>
              `;
            }).join('') || '<div class="empty-state"><strong>No modules assigned yet</strong></div>'}
          </div>
        </div>

        <div class="stack">
          <div class="card">
            <div class="card-head">
              <div>
                <h3>My Upcoming Schedule</h3>
                <p>Meetings, workshops & deadlines</p>
              </div>
              <button type="button" class="btn ghost sm" data-route="calendar">Calendar</button>
            </div>
            ${upcomingEvents.slice(0, 4).map(ev => `
              <div class="list-row">
                <div class="row-meta grow">
                  <strong>${esc(ev.title)}</strong>
                  <small>${Store.formatShortDate(ev.date)} · ${esc(ev.start)}–${esc(ev.end)} · ${esc(ev.location)}</small>
                </div>
                <button type="button" class="btn sm secondary" data-action="open-event-detail" data-id="${ev.id}">Details</button>
              </div>
            `).join('') || '<div class="empty-state"><strong>No upcoming events</strong></div>'}
          </div>

          <div class="card">
            <div class="card-head">
              <div>
                <h3>Shared Space Updates</h3>
                <p>Latest company & team announcements</p>
              </div>
              <button type="button" class="btn ghost sm" data-route="space">Open Space</button>
            </div>
            ${recentAnnouncements.map(a => `
              <div style="padding:11px;border-radius:10px;background:var(--bg);border:1px solid var(--border);margin-bottom:9px">
                <strong style="display:block;font-size:13px;margin-bottom:3px">${esc(a.title)}</strong>
                <p style="margin:0;font-size:12px;color:var(--muted)">${esc(a.body)}</p>
              </div>
            `).join('')}
            <div class="row" style="margin-top:8px">
              <button type="button" class="btn secondary sm full" data-route="chatroom">${icon('chatroom', 14)} Open Team Chatroom</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  return { renderEmployeeHub };
})();
