/* Worksemble Employee Focused Workspace ("My Home") */
import { tr, trv } from '../i18n/i18n.ts';
import { whereText } from './event-view.ts';
import { say } from './mentions.ts';
import { lookMark } from './look-view.ts';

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
          tr('Employee Workspace / My Home'),
          tr('My Home'),
          tr('Your account is signed in, but it is not linked to an employee record yet.')
        )}
        <div class="card empty-state">
          ${icon('personnel', 26)}
          <strong>${tr('Your employee profile is not linked yet')}</strong>
          <span>${tr('Ask a workspace owner or admin to add or link your employee record in Members. Once linked, your assigned training, tasks, schedule, and updates will appear here.')}</span>
          <div class="row wrap" style="justify-content:center;margin-top:6px">
            <button type="button" class="btn secondary" data-action="refresh-workspace">${icon('rotate', 15)} ${tr('Refresh data')}</button>
            <button type="button" class="btn secondary" data-route="profile">${icon('profile', 15)} ${tr('View Profile')}</button>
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
        tr('Employee Workspace / My Home'),
        tr('Welcome back, {0}', emp.name.split(' ')[0]),
        `${emp.title} · ${emp.department} (${emp.team})`,
        state.cloudMode
          ? `<button type="button" class="btn secondary" data-action="refresh-workspace">${icon('rotate', 15)} ${tr('Refresh data')}</button>`
          : `<div class="row">
              <label for="employee-demo-picker" style="font-size:12px;color:var(--muted);font-weight:600">${tr('Preview as:')}</label>
              <select id="employee-demo-picker" class="field" style="min-height:36px;padding:6px 10px;width:auto">
                ${state.employees.map(e => `<option value="${e.id}" ${e.id === emp.id ? 'selected' : ''}>${esc(e.name)} (${esc(e.department)})</option>`).join('')}
              </select>
            </div>`
      )}

      <div class="ws-hero" style="margin-bottom:18px">
        <div>
          <span class="badge yellow">${nextTraining ? tr('Continue Learning') : tr('All Assigned Training Complete')}</span>
          <h2>${nextTraining ? esc(nextTraining.title) : tr('Great work — your core training is up to date!')}</h2>
          <p>${nextTraining
            ? tr('{0} · {1} interactive steps · Estimated {2} min.', esc(trv(nextTraining.category)), nextTraining.blocks.length, nextTraining.durationMin)
            : tr('Review completed modules anytime or check your personal development goals in Growth.')}</p>
        </div>
        ${nextTraining
          ? `<button type="button" class="btn yellow" data-action="start-training" data-id="${nextTraining.id}">${icon('training', 16)} ${tr('Continue Training')}</button>`
          : `<button type="button" class="btn yellow" data-route="growth">${icon('growth', 16)} ${tr('View My Growth')}</button>`}
      </div>

      <div class="grid-4" style="margin-bottom:16px">
        ${kpiCard(tr('My Training Progress'), `${prog.pct}%`, tr('{0} of {1} modules done', prog.completed, prog.total), 'training', 'blue')}
        ${kpiCard(tr('Open Responsibilities'), openTasks.length, tr('{0} total assigned', myTasks.length), 'workload', openTasks.length ? 'yellow' : 'blue')}
        ${kpiCard(tr('Upcoming Events'), upcomingEvents.length, upcomingEvents[0] ? tr('Next: {0}', Store.formatShortDate(upcomingEvents[0].date)) : tr('No upcoming events'), 'calendar', 'blue')}
        ${kpiCard(tr('Unread Updates'), UI.unreadNotificationsCount(state), tr('In Notification Center'), 'notifications', UI.unreadNotificationsCount(state) ? 'red' : 'blue')}
      </div>

      <div class="split-main">
        <div class="stack">
          <div class="card">
            <div class="card-head">
              <div>
                <h3>${tr('My Assigned Responsibilities')}</h3>
                <p>${tr('Update task status directly — changes sync to your team\'s Workload board')}</p>
              </div>
              <button type="button" class="btn ghost sm" data-route="workload">${tr('Open Board')}</button>
            </div>
            ${myTasks.map(t => {
              const isDone = t.status === 'done';
              const nextStatus = t.status === 'todo' ? 'in_progress' : t.status === 'in_progress' ? 'done' : 'todo';
              return `
                <div class="list-row">
                  <div class="row">
                    <button type="button" class="icon-btn" style="width:32px;height:32px;${isDone ? 'background:var(--success-soft);color:var(--success);border-color:var(--success)' : ''}" data-action="advance-task" data-id="${t.id}" data-next="${isDone ? 'todo' : 'done'}" title="${tr('Toggle completion')}">
                      ${isDone ? icon('check', 15) : ''}
                    </button>
                    <div class="row-meta">
                      <strong style="${isDone ? 'text-decoration:line-through;color:var(--muted)' : ''}">${esc(t.title)}</strong>
                      <small>${tr('Due {0} · Priority: {1}', Store.formatShortDate(t.deadline), esc(trv(t.priority)))}</small>
                    </div>
                  </div>
                  <button type="button" class="badge ${t.status === 'done' ? 'success' : t.status === 'in_progress' ? 'blue' : 'yellow'}" style="border:0" data-action="advance-task" data-id="${t.id}" data-next="${nextStatus}">
                    ${t.status === 'done' ? tr('Done') : t.status === 'in_progress' ? tr('In Progress') : tr('To Do')}
                  </button>
                </div>
              `;
            }).join('') || `<div class="empty-state"><strong>${tr('No assigned tasks right now')}</strong></div>`}
          </div>

          <div class="card">
            <div class="card-head">
              <div>
                <h3>${tr('My Training Modules')}</h3>
                <p>${tr('Structured short lessons & knowledge checks')}</p>
              </div>
              <button type="button" class="btn ghost sm" data-route="training">${tr('All Modules')}</button>
            </div>
            ${assignedTrainings.map(t => {
              const done = !!(progressMap[t.id] && progressMap[t.id].completed);
              return `
                <div class="list-row">
                  ${lookMark(t, 36)}
                  <div class="row-meta grow">
                    <strong>${esc(t.title)}</strong>
                    <small>${tr('{0} · {1} min · {2} steps', esc(trv(t.category)), t.durationMin, t.blocks.length)}</small>
                  </div>
                  <div class="row">
                    <span class="badge ${done ? 'success' : 'yellow'}">${done ? tr('Completed') : tr('Pending')}</span>
                    <button type="button" class="btn sm ${done ? 'secondary' : ''}" data-action="start-training" data-id="${t.id}">
                      ${done ? tr('Review') : tr('Start')}
                    </button>
                  </div>
                </div>
              `;
            }).join('') || `<div class="empty-state"><strong>${tr('No modules assigned yet')}</strong></div>`}
          </div>
        </div>

        <div class="stack">
          <div class="card">
            <div class="card-head">
              <div>
                <h3>${tr('My Upcoming Schedule')}</h3>
                <p>${tr('Meetings, workshops & deadlines')}</p>
              </div>
              <button type="button" class="btn ghost sm" data-route="calendar">${tr('Calendar')}</button>
            </div>
            ${upcomingEvents.slice(0, 4).map(ev => `
              <div class="list-row">
                <div class="row-meta grow">
                  <strong>${esc(ev.title)}</strong>
                  <small>${Store.formatShortDate(ev.date)} · ${esc(ev.start)}–${esc(ev.end)} · ${esc(whereText(ev))}</small>
                </div>
                <button type="button" class="btn sm secondary" data-action="open-event-detail" data-id="${ev.id}">${tr('Details')}</button>
              </div>
            `).join('') || `<div class="empty-state"><strong>${tr('No upcoming events')}</strong></div>`}
          </div>

          <div class="card">
            <div class="card-head">
              <div>
                <h3>${tr('Shared Space Updates')}</h3>
                <p>${tr('Latest company & team announcements')}</p>
              </div>
              <button type="button" class="btn ghost sm" data-route="space">${tr('Open Space')}</button>
            </div>
            ${recentAnnouncements.map(a => `
              <div style="padding:11px;border-radius:10px;background:var(--bg);border:1px solid var(--border);margin-bottom:9px">
                <strong style="display:block;font-size:13px;margin-bottom:3px">${esc(a.title)}</strong>
                <p style="margin:0;font-size:12px;color:var(--muted)">${say(a.body)}</p>
              </div>
            `).join('')}
            <div class="row" style="margin-top:8px">
              <button type="button" class="btn secondary sm full" data-route="chatroom">${icon('chatroom', 14)} ${tr('Open Team Chatroom')}</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  return { renderEmployeeHub };
})();
