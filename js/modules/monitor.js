/* Worksemble Monitor Module: Business Metrics, Reporting, Notification Center */
window.Worksemble = window.Worksemble || {};

window.Worksemble.Monitor = (() => {
  const { Store, UI } = window.Worksemble;
  const { esc, icon, avatar, pageHeader, kpiCard } = UI;

  /* =========================================================
     1. BUSINESS METRICS SUBMODULE
     ========================================================= */
  function renderMetrics(state) {
    const cfg = state.kpiConfig;
    const isCloud = !!state.cloudMode;
    const cloudRole = (state.cloudMode && state.cloud && state.cloud.membership && state.cloud.membership.role) || null;
    const canConfigureKpis = !isCloud || ['owner', 'admin'].includes(cloudRole);
    const totalEmployees = state.employees.length;
    const avgTrainingRate = Math.round(
      state.employees.reduce((s, e) => s + Store.getEmployeeTrainingProgress(e.id).pct, 0) / Math.max(1, totalEmployees)
    );
    const doneTasks = state.tasks.filter(t => t.status === 'done').length;
    const taskRate = state.tasks.length ? Math.round((doneTasks / state.tasks.length) * 100) : 0;
    const allGoals = Object.values(state.growthRecords || {}).flatMap(r => (r && r.goals) || []);
    const doneGoals = allGoals.filter(g => g.status === 'Completed').length;
    const goalRate = allGoals.length ? Math.round((doneGoals / allGoals.length) * 100) : 0;
    const activeStaff = state.employees.filter(e => String(e.status).toLowerCase() === 'active').length;
    const activeStaffRate = totalEmployees ? Math.round((activeStaff / totalEmployees) * 100) : 0;

    // Live snapshot bars (cloud): every bar is a real figure computed from current Firestore data.
    const liveSnapshot = [
      { label: 'Training', val: avgTrainingRate },
      { label: 'Tasks', val: taskRate },
      { label: 'Goals', val: goalRate },
      { label: 'Active Staff', val: activeStaffRate }
    ];

    // Demo weekly trend (only shown in local sample mode)
    const weeklyTrend = [
      { label: 'Wk 1', val: 48 },
      { label: 'Wk 2', val: 56 },
      { label: 'Wk 3', val: 62 },
      { label: 'Wk 4', val: 71 },
      { label: 'Wk 5', val: 78 },
      { label: 'Current', val: Math.max(25, avgTrainingRate) }
    ];

    return `
      ${pageHeader(
        'Monitor / Business Metrics',
        'Organizational Performance & KPIs',
        'Configurable operational indicators across training completion, task execution, and department readiness.',
        `<button type="button" class="btn secondary" data-route="reporting">${icon('reporting', 15)} Open Reporting</button>`
      )}

      ${isCloud ? `
        <div class="callout" style="margin-bottom:16px">
          ${icon('shield', 18)}
          <div>
            <strong>Live workspace data:</strong> every figure on this page is computed from your current Firestore records (employees, training progress, tasks, and Growth goals). Multi-week history is not stored yet, so the chart shows a live completion snapshot instead of an invented trend.
          </div>
        </div>
      ` : `
        <div class="callout yellow" style="margin-bottom:16px">
          ${icon('metrics', 18)}
          <div>
            <strong>Demo Analytics Environment:</strong> Live counts reflect your current interactive workspace changes; multi-week historical bars use fictional baseline demo data.
          </div>
        </div>
      `}

      <div class="card compact" style="margin-bottom:16px">
        <div class="row between wrap">
          <strong style="font-size:13px">Configure Visible KPI Widgets:</strong>
          <div class="filter-pills">
            ${[
              ['showTrainingRate', 'Training Completion'],
              ['showTaskRate', 'Task Completion'],
              ['showActiveStaff', 'Active Members'],
              ['showUpcomingEvents', 'Scheduled Events']
            ].map(([key, lbl]) => canConfigureKpis
              ? `<button type="button" class="pill-btn ${cfg[key] ? 'active' : ''}" data-action="toggle-kpi" data-key="${key}">
                  ${cfg[key] ? '✓ ' : ''}${lbl}
                </button>`
              : `<span class="badge ${cfg[key] ? 'blue' : ''}">${cfg[key] ? '✓ ' : ''}${lbl}</span>`
            ).join('')}
          </div>
        </div>
        ${isCloud && !canConfigureKpis ? '<div style="font-size:12px;color:var(--muted);margin-top:8px">Only workspace owners and admins can change which KPI widgets are shown.</div>' : ''}
      </div>

      <div class="grid-4" style="margin-bottom:16px">
        ${cfg.showTrainingRate ? kpiCard('Training Completion Rate', `${avgTrainingRate}%`, 'Across published modules', 'training', 'blue') : ''}
        ${cfg.showTaskRate ? kpiCard('Task Completion Rate', `${taskRate}%`, `${doneTasks}/${state.tasks.length} tasks done`, 'workload', 'yellow') : ''}
        ${cfg.showActiveStaff ? kpiCard('Active Workforce', activeStaff, `of ${totalEmployees} in ${state.organization.departments.length} departments`, 'personnel', 'blue') : ''}
        ${cfg.showUpcomingEvents ? kpiCard('Scheduled Events', state.events.length, 'Meetings, workshops & deadlines', 'events', 'red') : ''}
      </div>

      <div class="split-main">
        <div class="card">
          <div class="card-head">
            <div>
              <h3>${isCloud ? 'Live Completion Snapshot' : 'Weekly Training Completion Trend'}</h3>
              <p>${isCloud
                ? 'Current completion percentages: assigned trainings, tasks, development goals, and active staff'
                : 'Percentage of assigned modules completed across the organization'}</p>
            </div>
            <span class="badge ${isCloud ? 'success' : 'blue'}">${isCloud ? 'Live Snapshot' : '6-Week View (Demo)'}</span>
          </div>
          <div class="bar-chart">
            ${(isCloud ? liveSnapshot : weeklyTrend).map(w => `
              <div class="bar-col">
                <span style="font-size:11.5px;font-weight:700">${w.val}%</span>
                <div class="bar-fill" style="height:${w.val}%"></div>
                <span class="bar-label">${esc(w.label)}</span>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <div>
              <h3>Department Readiness Breakdown</h3>
              <p>Average training completion by organizational unit</p>
            </div>
          </div>
          ${state.organization.departments.map(dept => {
            const members = state.employees.filter(e => e.department === dept);
            const avg = members.length
              ? Math.round(members.reduce((s, e) => s + Store.getEmployeeTrainingProgress(e.id).pct, 0) / members.length)
              : 0;
            return `
              <div style="margin-bottom:12px">
                <div class="row between" style="font-size:12.5px;margin-bottom:4px">
                  <span><strong>${esc(dept)}</strong> (${members.length})</span>
                  <strong>${avg}%</strong>
                </div>
                <div class="progress ${avg >= 80 ? 'success' : avg < 50 ? 'red' : ''}"><span style="width:${avg}%"></span></div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  /* =========================================================
     2. REPORTING SUBMODULE
     ========================================================= */
  function getReportRows(state) {
    const type = state.ui.reportType || 'training';
    const dept = state.ui.reportDept || 'all';
    const range = state.ui.reportRange || '30d';
    const today = new Date(Store.shiftDate(0) + 'T12:00:00');
    let days = 30;
    if (range === '7d') days = 7;
    else if (range === 'qtd') {
      const qStartMonth = Math.floor(today.getMonth() / 3) * 3;
      const qStart = new Date(today.getFullYear(), qStartMonth, 1, 12);
      days = Math.max(1, Math.round((today - qStart) / 86400000) + 1);
    }
    const rangeStart = Store.shiftDate(-(days - 1));
    const inRange = iso => !!iso && iso >= rangeStart;
    const rangeLabel = range === '7d' ? 'Last 7 Days' : range === 'qtd' ? 'Quarter to Date' : 'Last 30 Days';
    const emps = state.employees.filter(e => dept === 'all' || e.department === dept);

    if (type === 'training') {
      return {
        rangeLabel,
        rangeStart,
        headers: ['Employee', 'Department', 'Assigned', 'Completed', 'Completed in Range', 'Completion %', 'Status'],
        rows: emps.map(e => {
          const p = Store.getEmployeeTrainingProgress(e.id);
          const map = state.trainingProgress[e.id] || {};
          const recent = Object.values(map).filter(rec => rec && rec.completed && inRange(rec.completedAt)).length;
          return [e.name, e.department, p.total, p.completed, recent, `${p.pct}%`, p.pct === 100 ? 'Complete' : p.pct >= 50 ? 'On Track' : 'Needs Follow-up'];
        })
      };
    }

    if (type === 'workload') {
      return {
        rangeLabel,
        rangeStart,
        headers: ['Employee', 'Team', 'To Do', 'In Progress', 'Completed', 'Done in Range', 'Total Tasks'],
        rows: emps.map(e => {
          const list = state.tasks.filter(t => t.assigneeId === e.id);
          const todo = list.filter(t => t.status === 'todo').length;
          const prog = list.filter(t => t.status === 'in_progress').length;
          const done = list.filter(t => t.status === 'done').length;
          const doneRecent = list.filter(t => t.status === 'done' && inRange(t.completedAt || t.deadline)).length;
          return [e.name, e.team, todo, prog, done, doneRecent, list.length];
        })
      };
    }

    // Employee Development / Team Activity
    return {
      rangeLabel,
      rangeStart,
      headers: ['Employee', 'Position', 'Department', 'Dev Goals', 'Goals Completed in Range', 'Milestones', 'Training Readiness'],
      rows: emps.map(e => {
        const rec = state.growthRecords[e.id] || { goals: [], milestones: [] };
        const p = Store.getEmployeeTrainingProgress(e.id);
        const goalsDone = (rec.goals || []).filter(g => g.status === 'Completed' && inRange(g.completedAt || g.due)).length;
        const activities = state.activityLog.filter(a => a.empId === e.id && inRange(a.date)).length;
        return [e.name, e.title, e.department, rec.goals.length, goalsDone, rec.milestones.length, `${p.pct}%`];
      })
    };
  }

  function renderReporting(state) {
    const reportType = state.ui.reportType || 'training';
    const range = state.ui.reportRange || '30d';
    const dept = state.ui.reportDept || 'all';
    const data = getReportRows(state);

    return `
      ${pageHeader(
        'Monitor / Reporting',
        'Organizational Reports & Exports',
        'Filter training, development, and workload performance data across date ranges and departments.',
        `<button type="button" class="btn secondary" data-action="print-report">Print / PDF</button>
         <button type="button" class="btn" data-action="export-report-csv">${icon('download', 15)} Export CSV</button>`
      )}

      <div class="card" style="margin-bottom:16px">
        <div class="grid-3">
          <div>
            <label class="field-label" for="rep-type">Report Category</label>
            <select id="rep-type" class="field" data-report-filter="reportType">
              <option value="training" ${reportType === 'training' ? 'selected' : ''}>Training Completion Report</option>
              <option value="development" ${reportType === 'development' ? 'selected' : ''}>Employee Development Report</option>
              <option value="workload" ${reportType === 'workload' ? 'selected' : ''}>Workload & Tasks Report</option>
            </select>
          </div>
          <div>
            <label class="field-label" for="rep-range">Date Range</label>
            <select id="rep-range" class="field" data-report-filter="reportRange">
              <option value="7d" ${range === '7d' ? 'selected' : ''}>Last 7 Days</option>
              <option value="30d" ${range === '30d' ? 'selected' : ''}>Last 30 Days</option>
              <option value="qtd" ${range === 'qtd' ? 'selected' : ''}>Quarter to Date</option>
            </select>
          </div>
          <div>
            <label class="field-label" for="rep-dept">Department</label>
            <select id="rep-dept" class="field" data-report-filter="reportDept">
              <option value="all" ${dept === 'all' ? 'selected' : ''}>All Departments</option>
              ${state.organization.departments.map(d => `<option value="${esc(d)}" ${dept === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}
            </select>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <h3>Generated Report Preview</h3>
            <p>Showing ${data.rows.length} records · Filter: ${esc(dept)} · Range: ${esc(data.rangeLabel)} (since ${Store.formatShortDate(data.rangeStart)})</p>
          </div>
          <span class="badge blue">Live Workspace Data</span>
        </div>

        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>${data.headers.map(h => `<th>${esc(h)}</th>`).join('')}</tr>
            </thead>
            <tbody>
              ${data.rows.map(r => `
                <tr>${r.map((cell, i) => `<td>${i === 0 ? `<strong>${esc(cell)}</strong>` : esc(cell)}</td>`).join('')}</tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  /* =========================================================
     3. NOTIFICATION CENTER SUBMODULE
     ========================================================= */
  function renderNotifications(state) {
    const isEmployee = state.role === 'employee';
    const filter = state.ui.notifFilter || 'all';
    const visible = state.notifications.filter(n => {
      if (isEmployee && n.audience === 'employer') return false;
      if (isEmployee && n.audience === 'employee' && n.recipientEmployeeId && n.recipientEmployeeId !== (state.activeEmployeeId || '')) return false;
      if (filter === 'unread' && n.read) return false;
      if (filter !== 'all' && filter !== 'unread' && n.category !== filter) return false;
      return true;
    });

    const categories = ['Training', 'Schedule', 'Tasks', 'Team & Space', 'Approvals'];

    return `
      ${pageHeader(
        'Monitor / Notification Center',
        'Notification Center',
        'Stay on top of training assignments, upcoming events, task deadlines, and workspace announcements.',
        `<button type="button" class="btn secondary" data-action="mark-all-read">${icon('check', 15)} Mark All Read</button>`
      )}

      <div class="row between wrap" style="margin-bottom:16px">
        <div class="filter-pills">
          <button type="button" class="pill-btn ${filter === 'all' ? 'active' : ''}" data-action="filter-notifs" data-filter="all">All</button>
          <button type="button" class="pill-btn ${filter === 'unread' ? 'active' : ''}" data-action="filter-notifs" data-filter="unread">Unread</button>
          ${categories.map(c => `
            <button type="button" class="pill-btn ${filter === c ? 'active' : ''}" data-action="filter-notifs" data-filter="${c}">${c}</button>
          `).join('')}
        </div>
      </div>

      <div class="card">
        ${visible.map(n => `
          <div class="list-row" style="padding:14px 12px;border-radius:10px;background:${n.read ? 'transparent' : 'var(--blue-soft)'};margin-bottom:4px">
            <div class="row">
              <span class="kpi-icon ${n.category === 'Tasks' ? 'red' : n.category === 'Schedule' ? 'yellow' : 'blue'}">
                ${icon(n.category === 'Training' ? 'training' : n.category === 'Schedule' ? 'calendar' : n.category === 'Tasks' ? 'workload' : 'notifications', 16)}
              </span>
              <div class="row-meta">
                <div class="row" style="gap:7px">
                  <strong>${esc(n.title)}</strong>
                  ${!n.read ? '<span class="badge red">Unread</span>' : ''}
                  <span class="badge">${esc(n.category)}</span>
                </div>
                <small>${esc(n.detail)} · ${esc(n.time)}</small>
              </div>
            </div>
            <div class="row">
              ${!n.read ? `<button type="button" class="btn sm secondary" data-action="mark-notif-read" data-id="${n.id}">Mark Read</button>` : ''}
              <button type="button" class="btn sm" data-action="open-notif-target" data-id="${n.id}" data-route="${esc(n.route)}">Open</button>
            </div>
          </div>
        `).join('') || '<div class="empty-state"><strong>All caught up</strong><span>No notifications match this filter.</span></div>'}
      </div>
    `;
  }

  return {
    getReportRows,
    renderMetrics,
    renderReporting,
    renderNotifications
  };
})();
