/* Worksemble Schedule Module: Calendar (Month/Week/Day), Events, Workload */
window.Worksemble = window.Worksemble || {};

window.Worksemble.Schedule = (() => {
  const { Store, UI } = window.Worksemble;
  const { esc, icon, avatar, pageHeader, kpiCard } = UI;

  const EVENT_TYPES = [
    { key: 'group_meeting', label: 'Group Meeting' },
    { key: 'department_meeting', label: 'Department Meeting' },
    { key: 'training', label: 'Training Session' },
    { key: 'deadline', label: 'Deadline' },
    { key: 'workshop', label: 'Workshop' },
    { key: 'feedback', label: 'Feedback' },
    { key: 'in_person', label: 'In-person Event' },
    { key: 'custom', label: 'Custom' }
  ];

  const EVENT_META = {
    group_meeting: { label: 'Group Meeting', badge: 'blue', chip: 'meeting' },
    department_meeting: { label: 'Department Meeting', badge: 'blue', chip: 'meeting' },
    training: { label: 'Training Session', badge: 'yellow', chip: 'training' },
    deadline: { label: 'Deadline', badge: 'red', chip: 'deadline' },
    workshop: { label: 'Workshop', badge: 'yellow', chip: 'training' },
    feedback: { label: 'Feedback', badge: '', chip: 'meeting' },
    in_person: { label: 'In-person Event', badge: '', chip: 'company' },
    custom: { label: 'Custom', badge: '', chip: 'company' },
    // Legacy keys kept so events created before the documented type list still render.
    meeting: { label: 'Team Meeting', badge: 'blue', chip: 'meeting' },
    company: { label: 'Company Event', badge: '', chip: 'company' }
  };

  // An employee "has" an event when they are a participant, in an addressed
  // group, or in an addressed department.
  function eventIncludesEmployee(state, ev, empId) {
    if (!ev || !empId) return false;
    if ((ev.participants || []).includes(empId)) return true;
    const emp = (state.employees || []).find(e => e.id === empId);
    const dept = emp ? emp.department : '';
    if (dept && (ev.audienceDepartmentIds || []).includes(dept)) return true;
    const groups = state.groups || [];
    return (ev.audienceGroupIds || []).some(gid => {
      const group = groups.find(g => g.id === gid);
      return group && (group.memberEmployeeIds || []).includes(empId);
    });
  }

  function getFilteredEvents(state) {
    const isEmployee = state.role === 'employee';
    const emp = Store.getActiveEmployee();
    const filter = state.ui.calendarFilter || 'all';
    const onlyMine = isEmployee && state.ui.calendarOnlyMine !== false && !!emp;

    return state.events.filter(ev => {
      if (filter !== 'all' && ev.type !== filter) return false;
      if (onlyMine && !eventIncludesEmployee(state, ev, emp.id)) return false;
      return true;
    }).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  }

  function shiftCursor(iso, deltaDays) {
    const d = new Date(iso + 'T12:00:00');
    d.setDate(d.getDate() + deltaDays);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  function shiftMonth(iso, deltaMonths) {
    const d = new Date(iso + 'T12:00:00');
    d.setMonth(d.getMonth() + deltaMonths);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  /* =========================================================
     1. CALENDAR SUBMODULE
     ========================================================= */
  function renderCalendar(state) {
    const isEmployee = state.role === 'employee';
    const view = state.ui.calendarView || 'month';
    const cursor = state.ui.calendarCursor || Store.shiftDate(0);
    const todayIso = Store.shiftDate(0);
    const events = getFilteredEvents(state);

    const cursorDate = new Date(cursor + 'T12:00:00');
    const periodLabel = view === 'month'
      ? cursorDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
      : view === 'day'
        ? cursorDate.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })
        : (() => {
            const dow = (cursorDate.getDay() + 6) % 7;
            const start = shiftCursor(cursor, -dow);
            const end = shiftCursor(start, 6);
            return `${Store.formatShortDate(start)} – ${Store.formatShortDate(end)}`;
          })();

    return `
      ${pageHeader(
        'Schedule / Calendar',
        isEmployee ? 'My Schedule & Calendar' : 'Organization Calendar',
        'Navigate between Month, Week, and Day views. Event types are color-coded across meetings, trainings, deadlines, and company activities.',
        !isEmployee
          ? `<button type="button" class="btn" data-action="open-create-event">${icon('plus', 15)} New Event</button>`
          : ''
      )}

      <div class="card" style="margin-bottom:16px">
        <div class="row between wrap" style="margin-bottom:14px">
          <div class="row">
            <button type="button" class="icon-btn" data-action="cal-nav" data-dir="-1" aria-label="Previous period">${icon('chevronLeft', 16)}</button>
            <strong style="min-width:165px;text-align:center;font-size:15px">${esc(periodLabel)}</strong>
            <button type="button" class="icon-btn" data-action="cal-nav" data-dir="1" aria-label="Next period">${icon('chevronRight', 16)}</button>
            <button type="button" class="btn sm secondary" data-action="cal-today">Today</button>
          </div>

          <div class="row wrap">
            <div class="tabs">
              ${['month', 'week', 'day'].map(v => `
                <button type="button" class="tab-btn ${view === v ? 'active' : ''}" data-action="cal-view" data-view="${v}" style="text-transform:capitalize">${v}</button>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="row between wrap" style="margin-bottom:14px">
          <div class="filter-pills">
            <button type="button" class="pill-btn ${(state.ui.calendarFilter || 'all') === 'all' ? 'active' : ''}" data-action="cal-filter" data-type="all">All Types</button>
            ${EVENT_TYPES.map(t => `
              <button type="button" class="pill-btn ${state.ui.calendarFilter === t.key ? 'active' : ''}" data-action="cal-filter" data-type="${t.key}">${esc(t.label)}</button>
            `).join('')}
          </div>
          ${isEmployee ? `
            <button type="button" class="pill-btn ${state.ui.calendarOnlyMine !== false ? 'active' : ''}" data-action="cal-toggle-mine">
              ${state.ui.calendarOnlyMine !== false ? 'Showing: My Events' : 'Showing: All Org Events'}
            </button>
          ` : ''}
        </div>

        ${view === 'month' ? renderMonthGrid(cursorDate, todayIso, events) : ''}
        ${view === 'week' ? renderWeekGrid(cursor, todayIso, events) : ''}
        ${view === 'day' ? renderDayAgenda(cursor, events) : ''}
      </div>
    `;
  }

  function renderMonthGrid(cursorDate, todayIso, events) {
    const year = cursorDate.getFullYear();
    const month = cursorDate.getMonth();
    const first = new Date(year, month, 1, 12);
    const startOffset = (first.getDay() + 6) % 7; // Monday start
    const startDate = new Date(year, month, 1 - startOffset, 12);

    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;
    const cells = [];
    for (let i = 0; i < totalCells; i++) {
      const d = new Date(startDate);
      d.setDate(startDate.getDate() + i);
      const iso = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      cells.push({
        iso,
        dayNum: d.getDate(),
        outside: d.getMonth() !== month,
        isToday: iso === todayIso,
        dayEvents: events.filter(e => e.date === iso)
      });
    }

    const monthIsoPrefix = `${year}-${String(month + 1).padStart(2, '0')}`;
    const monthAgenda = events.filter(e => e.date.startsWith(monthIsoPrefix));

    return `
      <div class="cal-month-grid">
        ${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<div class="cal-dow">${d}</div>`).join('')}
        ${cells.map(c => `
          <div class="cal-cell ${c.outside ? 'outside' : ''} ${c.isToday ? 'today' : ''}">
            <span class="cal-day-num">${c.dayNum}</span>
            ${c.dayEvents.slice(0, 3).map(ev => `
              <button type="button" class="cal-event-chip ${EVENT_META[ev.type]?.chip || ''}" data-action="open-event-detail" data-id="${ev.id}" title="${esc(ev.title)}">
                ${esc(ev.start)} ${esc(ev.title)}
              </button>
            `).join('')}
            ${c.dayEvents.length > 3 ? `<span style="font-size:10.5px;color:var(--muted)">+${c.dayEvents.length - 3} more</span>` : ''}
          </div>
        `).join('')}
      </div>

      <div class="cal-month-mobile-hint" style="display:none"></div>
      <div class="stack" style="margin-top:12px">
        <div style="font-size:12px;font-weight:700;color:var(--muted);text-transform:uppercase">Month Agenda (${monthAgenda.length} events)</div>
        ${monthAgenda.map(ev => renderEventRow(ev)).join('') || '<div class="empty-state"><strong>No events scheduled this month</strong></div>'}
      </div>
    `;
  }

  function renderWeekGrid(cursor, todayIso, events) {
    const d = new Date(cursor + 'T12:00:00');
    const dow = (d.getDay() + 6) % 7;
    const weekStart = shiftCursor(cursor, -dow);
    const days = Array.from({ length: 7 }, (_, i) => shiftCursor(weekStart, i));

    return `
      <div class="cal-week-grid">
        ${days.map(iso => {
          const dt = new Date(iso + 'T12:00:00');
          const dayEvents = events.filter(e => e.date === iso);
          return `
            <div class="cal-week-col ${iso === todayIso ? 'today' : ''}">
              <div style="text-align:center;padding-bottom:10px;border-bottom:1px solid var(--border);margin-bottom:10px">
                <div style="font-size:11px;color:var(--muted);text-transform:uppercase">${dt.toLocaleDateString('en-US', { weekday: 'short' })}</div>
                <strong style="font-size:17px">${dt.getDate()}</strong>
              </div>
              <div class="stack" style="gap:6px">
                ${dayEvents.map(ev => `
                  <button type="button" class="cal-event-chip ${EVENT_META[ev.type]?.chip || ''}" style="white-space:normal;padding:7px 8px" data-action="open-event-detail" data-id="${ev.id}">
                    <div style="font-size:10px;opacity:0.8">${esc(ev.start)}–${esc(ev.end)}</div>
                    <div>${esc(ev.title)}</div>
                  </button>
                `).join('') || '<div style="text-align:center;color:var(--muted);font-size:12px;padding-top:18px">—</div>'}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderDayAgenda(cursor, events) {
    const dayEvents = events.filter(e => e.date === cursor);
    return `
      <div class="stack">
        ${dayEvents.map(ev => renderEventRow(ev)).join('') || `
          <div class="empty-state">
            ${icon('calendar', 26)}
            <strong>No events on ${Store.formatDate(cursor)}</strong>
            <span>Switch to Week/Month view or create a new event.</span>
          </div>
        `}
      </div>
    `;
  }

  function renderEventRow(ev) {
    const meta = EVENT_META[ev.type] || EVENT_META.group_meeting;
    return `
      <div class="list-row" style="padding:12px 14px;border:1px solid var(--border);border-radius:11px;background:var(--surface)">
        <div class="row">
          <span class="badge ${meta.badge}">${esc(meta.label)}</span>
          <div class="row-meta">
            <strong>${esc(ev.title)}</strong>
            <small>${Store.formatShortDate(ev.date)} · ${esc(ev.start)}–${esc(ev.end)} · ${esc(ev.location)} · ${ev.participants.length} participants</small>
          </div>
        </div>
        <button type="button" class="btn sm secondary" data-action="open-event-detail" data-id="${ev.id}">Details</button>
      </div>
    `;
  }

  /* =========================================================
     2. EVENTS SUBMODULE
     ========================================================= */
  function renderEvents(state) {
    const isEmployee = state.role === 'employee';
    const cloudRole = (state.cloudMode && state.cloud && state.cloud.membership && state.cloud.membership.role) || null;
    const canDeleteEvents = !state.cloudMode || ['owner', 'admin'].includes(cloudRole);
    const emp = Store.getActiveEmployee();
    const events = isEmployee
      ? state.events.filter(e => eventIncludesEmployee(state, e, emp.id))
      : state.events;

    return `
      ${pageHeader(
        'Schedule / Events',
        isEmployee ? 'Upcoming Events & Sessions' : 'Organizational Events Manager',
        'Coordinate team meetings, training workshops, recurring syncs, and company-wide announcements.',
        !isEmployee
          ? `<button type="button" class="btn" data-action="open-create-event">${icon('plus', 15)} Create Event</button>`
          : `<button type="button" class="btn secondary" data-route="calendar">${icon('calendar', 15)} Open Calendar</button>`
      )}

      <div class="grid-3" style="margin-bottom:16px">
        ${kpiCard('Total Events', events.length, 'Scheduled in workspace', 'events', 'blue')}
        ${kpiCard('Training Sessions', events.filter(e => e.type === 'training').length, 'Linked to learning', 'training', 'yellow')}
        ${kpiCard('Recurring Activities', events.filter(e => e.recurrence && e.recurrence !== 'One-time').length, 'Weekly / Quarterly', 'rotate', 'blue')}
      </div>

      <div class="grid-2">
        ${events.slice().sort((a, b) => a.date.localeCompare(b.date)).map(ev => {
          const meta = EVENT_META[ev.type] || EVENT_META.group_meeting;
          return `
            <div class="card">
              <div class="row between" style="margin-bottom:10px">
                <span class="badge ${meta.badge}">${esc(meta.label)}</span>
                <span class="badge">${esc(ev.recurrence || 'One-time')}</span>
              </div>
              <h3 style="margin:0 0 6px;font-size:16px">${esc(ev.title)}</h3>
              <p style="margin:0 0 12px;color:var(--muted);font-size:13px">${esc(ev.description)}</p>
              <div class="row wrap" style="gap:12px;font-size:12px;color:var(--ink-2);margin-bottom:12px">
                <span>${icon('calendar', 13)} ${Store.formatDate(ev.date)}</span>
                <span>${icon('clock', 13)} ${esc(ev.start)}–${esc(ev.end)}</span>
                <span>${icon('pin', 13)} ${esc(ev.location)}</span>
              </div>
              <div class="row between">
                <span style="font-size:12px;color:var(--muted)">${ev.participants.length} assigned participants</span>
                <div class="row">
                  <button type="button" class="btn sm secondary" data-action="open-event-detail" data-id="${ev.id}">View</button>
                  ${canDeleteEvents ? `<button type="button" class="btn sm danger" data-action="delete-event" data-id="${ev.id}">Delete</button>` : ''}
                </div>
              </div>
            </div>
          `;
        }).join('') || `<div class="card empty-state" style="grid-column:1/-1"><strong>No events scheduled</strong></div>`}
      </div>
    `;
  }

  /* =========================================================
     3. WORKLOAD SUBMODULE
     ========================================================= */
  function renderWorkload(state) {
    const isEmployee = state.role === 'employee';
    const emp = Store.getActiveEmployee();
    const visibleTasks = isEmployee
      ? state.tasks.filter(t => emp && t.assigneeId === emp.id)
      : state.tasks;

    const lanes = [
      { id: 'todo', label: 'To Do', badge: 'yellow' },
      { id: 'in_progress', label: 'In Progress', badge: 'blue' },
      { id: 'done', label: 'Completed', badge: 'success' }
    ];

    const prioBadge = p => p === 'high' ? 'red' : p === 'medium' ? 'yellow' : 'blue';

    return `
      ${pageHeader(
        'Schedule / Workload',
        isEmployee ? 'My Assigned Workload' : 'Workload & Task Distribution',
        isEmployee
          ? 'Track your assigned operational responsibilities, priorities, and deadlines.'
          : 'Monitor how responsibilities are distributed across employees and teams, and assign new tasks.',
        !isEmployee
          ? `<button type="button" class="btn" data-action="open-create-task">${icon('plus', 15)} Assign Task</button>`
          : ''
      )}

      ${!isEmployee ? `
        <div class="card" style="margin-bottom:16px">
          <div class="card-head">
            <div>
              <h3>Workload Distribution by Employee</h3>
              <p>Operational task distribution indicator (excludes payroll or legal hour compliance calculations)</p>
            </div>
            <span class="badge blue">${state.tasks.length} total tasks</span>
          </div>
          <div class="grid-3">
            ${state.employees.map(e => {
              const empTasks = state.tasks.filter(t => t.assigneeId === e.id);
              const done = empTasks.filter(t => t.status === 'done').length;
              const open = empTasks.length - done;
              const pct = empTasks.length ? Math.round((done / empTasks.length) * 100) : 100;
              return `
                <div style="padding:12px;border:1px solid var(--border);border-radius:11px;background:var(--bg)">
                  <div class="row between" style="margin-bottom:8px">
                    <div class="row">
                      ${avatar(e, 30)}
                      <div class="row-meta">
                        <strong style="font-size:13px">${esc(e.name)}</strong>
                        <small>${esc(e.team)}</small>
                      </div>
                    </div>
                    <span class="badge ${open >= 2 ? 'yellow' : 'blue'}">${open} open</span>
                  </div>
                  <div class="progress ${pct === 100 ? 'success' : ''}"><span style="width:${pct}%"></span></div>
                  <div style="font-size:11.5px;color:var(--muted);margin-top:6px">${done} of ${empTasks.length} tasks completed</div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      ` : ''}

      <div class="kanban-grid">
        ${lanes.map(lane => {
          const laneTasks = visibleTasks.filter(t => t.status === lane.id);
          return `
            <section class="kanban-col">
              <div class="row between" style="margin-bottom:12px">
                <strong style="font-size:13.5px">${esc(lane.label)}</strong>
                <span class="badge ${lane.badge}">${laneTasks.length}</span>
              </div>
              ${laneTasks.map(t => {
                const assignee = Store.getEmployee(t.assigneeId);
                const nextStatus = t.status === 'todo' ? 'in_progress' : t.status === 'in_progress' ? 'done' : 'todo';
                const nextLabel = t.status === 'todo' ? 'Start' : t.status === 'in_progress' ? 'Mark Done' : 'Reopen';
                return `
                  <div class="kanban-tile">
                    <div class="row between" style="margin-bottom:8px">
                      <span class="badge ${prioBadge(t.priority)}" style="text-transform:capitalize">${esc(t.priority)} Priority</span>
                      <span style="font-size:11.5px;color:var(--muted)">Due ${Store.formatShortDate(t.deadline)}</span>
                    </div>
                    <strong style="display:block;font-size:14px;margin-bottom:4px">${esc(t.title)}</strong>
                    <p style="margin:0 0 11px;font-size:12.5px;color:var(--muted)">${esc(t.description)}</p>
                    <div class="row between">
                      <div class="row" style="gap:7px">
                        ${assignee ? avatar(assignee, 26) : ''}
                        <span style="font-size:12px;color:var(--ink-2)">${assignee ? esc(assignee.name.split(' ')[0]) : 'Unassigned'}</span>
                      </div>
                      <button type="button" class="btn sm secondary" data-action="advance-task" data-id="${t.id}" data-next="${nextStatus}">
                        ${nextLabel}
                      </button>
                    </div>
                  </div>
                `;
              }).join('') || '<div class="empty-state" style="padding:24px 10px"><span>No tasks in this lane</span></div>'}
            </section>
          `;
        }).join('')}
      </div>
    `;
  }

  return {
    EVENT_META,
    EVENT_TYPES,
    shiftCursor,
    shiftMonth,
    renderCalendar,
    renderEvents,
    renderWorkload
  };
})();
