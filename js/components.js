/* Worksemble Shared UI Components & Navigation Chrome */
window.Worksemble = window.Worksemble || {};

window.Worksemble.UI = (() => {
  const { Icons, Store } = window.Worksemble;

  function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[ch]));
  }

  function icon(name, size = 17, cls = '') {
    return Icons.svg(name, size, cls);
  }

  function avatar(person, size = 36) {
    if (!person) return '';
    const tone = person.avatarTone || 'blue';
    if (person.photoURL) {
      return `<span class="avatar photo" style="width:${size}px;height:${size}px"><img src="${esc(person.photoURL)}" alt=""></span>`;
    }
    return `<span class="avatar ${esc(tone)}" style="width:${size}px;height:${size}px;font-size:${Math.max(10, Math.round(size * 0.34))}px">${esc(person.initials || 'WS')}</span>`;
  }

  // Marks the label of every required control with `.required` so CSS can draw
  // the mandatory asterisk uniformly across auth screens, pages and modals.
  function markRequired(container) {
    if (!container || !container.querySelectorAll) return;
    container.querySelectorAll('input[required], select[required], textarea[required]').forEach(control => {
      let label = control.id ? container.querySelector(`label[for="${control.id}"]`) : null;
      if (!label) {
        const scope = control.closest('.field-block, .auth-field');
        label = scope ? scope.querySelector('.field-label') : null;
      }
      if (label) label.classList.add('required');
    });
  }

  function pageHeader(eyebrow, title, subtitle, actionsHtml = '') {
    return `
      <div class="page-header">
        <div>
          <div class="page-eyebrow">${esc(eyebrow)}</div>
          <h1>${esc(title)}</h1>
          ${subtitle ? `<p>${esc(subtitle)}</p>` : ''}
        </div>
        ${actionsHtml ? `<div class="page-actions">${actionsHtml}</div>` : ''}
      </div>
    `;
  }

  function kpiCard(label, value, sub, ic, tone = 'blue') {
    return `
      <div class="kpi-card">
        <div class="kpi-top">
          <span>${esc(label)}</span>
          <span class="kpi-icon ${esc(tone)}">${icon(ic, 17)}</span>
        </div>
        <div class="kpi-value">${esc(value)}</div>
        <div class="kpi-sub">${esc(sub)}</div>
      </div>
    `;
  }

  // Exact Information Architecture from Section 4 & 7
  const NAV_GROUPS = [
    {
      id: 'development',
      label: 'Development',
      items: [
        { id: 'training', label: 'Training', icon: 'training' },
        { id: 'growth', label: 'Growth', icon: 'growth' },
        { id: 'templates', label: 'Templates', icon: 'templates', employerOnly: true }
      ]
    },
    {
      id: 'team',
      label: 'Team Organizer',
      items: [
        { id: 'personnel', label: 'Members', icon: 'personnel' },
        { id: 'chatroom', label: 'Chatroom', icon: 'chatroom' },
        { id: 'space', label: 'Space', icon: 'space' }
      ]
    },
    {
      id: 'schedule',
      label: 'Schedule',
      items: [
        { id: 'calendar', label: 'Calendar', icon: 'calendar' },
        { id: 'events', label: 'Events', icon: 'events' },
        { id: 'workload', label: 'Workload', icon: 'workload' }
      ]
    },
    {
      id: 'monitor',
      label: 'Monitor',
      items: [
        { id: 'metrics', label: 'Business Metrics', icon: 'metrics', employerOnly: true },
        { id: 'reporting', label: 'Reporting', icon: 'reporting', employerOnly: true },
        { id: 'notifications', label: 'Notification Center', icon: 'notifications' }
      ]
    }
  ];

  const ROUTE_TITLES = {
    admin_home: { group: 'Admin Workspace', label: 'Admin Home' },
    employee_hub: { group: 'Employee Workspace', label: 'My Home' },
    growth: { group: 'Development', label: 'Growth' },
    templates: { group: 'Development', label: 'Templates' },
    training: { group: 'Development', label: 'Training' },
    personnel: { group: 'Team Organizer', label: 'Members' },
    chatroom: { group: 'Team Organizer', label: 'Chatroom' },
    space: { group: 'Team Organizer', label: 'Space' },
    calendar: { group: 'Schedule', label: 'Calendar' },
    events: { group: 'Schedule', label: 'Events' },
    workload: { group: 'Schedule', label: 'Workload' },
    metrics: { group: 'Monitor', label: 'Business Metrics' },
    reporting: { group: 'Monitor', label: 'Reporting' },
    notifications: { group: 'Monitor', label: 'Notification Center' },
    profile: { group: 'Account', label: 'Profile' },
    settings: { group: 'Account', label: 'Settings' }
  };

  function unreadNotificationsCount(state) {
    const isEmployee = state.role === 'employee';
    const activeEmpId = state.activeEmployeeId || '';
    return state.notifications.filter(n => {
      if (n.read) return false;
      if (isEmployee && n.audience === 'employer') return false;
      if (isEmployee && n.audience === 'employee' && n.recipientEmployeeId && n.recipientEmployeeId !== activeEmpId) return false;
      return true;
    }).length;
  }

  function skillPills(skills, selected) {
    const names = new Set((selected || []).map(s => (typeof s === 'string' ? s : s && s.name)).filter(Boolean));
    const list = Array.from(new Set([...(skills || []), ...names]));
    return `
      <div class="skill-pills" data-skill-picker>
        ${list.map(s => `
          <label class="skill-pill">
            <input type="checkbox" name="skills" value="${esc(s)}" ${names.has(s) ? 'checked' : ''}>
            <span>${esc(s)}</span>
          </label>
        `).join('')}
        <button type="button" class="skill-pill add" data-action="skill-add-open">${icon('plus', 13)}<span>Add skill</span></button>
        <span class="skill-pill-editor" hidden>
          <input type="text" class="field" maxlength="60" placeholder="Custom skill name" aria-label="Custom skill name" data-skill-input>
          <button type="button" class="btn sm" data-action="skill-add-confirm">Add</button>
          <button type="button" class="icon-btn" data-action="skill-add-cancel" aria-label="Cancel adding skill" title="Cancel">${icon('close', 14)}</button>
        </span>
      </div>
    `;
  }

  // Desktop sidebar preferences (width + icon-rail collapse), persisted locally per browser.
  const SIDEBAR_PREF_KEY = 'worksemble-sidebar-prefs';
  const SIDEBAR_MIN = 190;
  const SIDEBAR_MAX = 420;
  const SIDEBAR_DEFAULT = 264;

  function clampSidebarWidth(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return SIDEBAR_DEFAULT;
    return Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.round(num)));
  }

  let sidebarPrefs = (() => {
    try {
      const raw = JSON.parse(localStorage.getItem(SIDEBAR_PREF_KEY) || '{}') || {};
      return { width: clampSidebarWidth(raw.width), collapsed: raw.collapsed === true };
    } catch (e) {
      return { width: SIDEBAR_DEFAULT, collapsed: false };
    }
  })();

  function persistSidebarPrefs() {
    try { localStorage.setItem(SIDEBAR_PREF_KEY, JSON.stringify(sidebarPrefs)); } catch (e) { /* storage unavailable */ }
  }

  function sidebarPrefsState() {
    return { width: sidebarPrefs.width, collapsed: sidebarPrefs.collapsed };
  }

  function setSidebarWidth(width) {
    sidebarPrefs.width = clampSidebarWidth(width);
    persistSidebarPrefs();
    return sidebarPrefs.width;
  }

  function resetSidebarWidth() {
    return setSidebarWidth(SIDEBAR_DEFAULT);
  }

  function setSidebarCollapsed(collapsed) {
    sidebarPrefs.collapsed = !!collapsed;
    persistSidebarPrefs();
    return sidebarPrefs.collapsed;
  }

  function toggleSidebarCollapsed() {
    return setSidebarCollapsed(!sidebarPrefs.collapsed);
  }

  function renderSidebar(state) {
    const isEmployee = state.role === 'employee';
    const isCloud = !!state.cloudMode;
    const unread = unreadNotificationsCount(state);
    const prefs = sidebarPrefsState();
    const collapsed = prefs.collapsed;
    const tip = label => collapsed ? ` title="${esc(label)}" aria-label="${esc(label)}"` : '';

    return `
      <div class="sidebar-backdrop ${state.sidebarOpen ? 'open' : ''}" data-action="close-sidebar"></div>
      <aside class="sidebar ${state.sidebarOpen ? 'open' : ''} ${collapsed ? 'is-collapsed' : ''}" aria-label="Primary Navigation">
        <div class="brand-area">
          <div class="brand-logo" aria-hidden="true">
            <div class="brand-triad">
              <span class="t-blue"></span>
              <span class="t-yellow"></span>
              <span class="t-red"></span>
            </div>
          </div>
          <div class="brand-text">
            <strong>Worksemble</strong>
            <small>Workforce Platform</small>
          </div>
        </div>

        <div class="workspace-pill"${collapsed ? ` title="${esc(state.organization.name)}"` : ''}>
          <div class="workspace-badge">${esc(state.organization.name.slice(0, 2).toUpperCase())}</div>
          <div class="workspace-meta">
            <strong>${esc(state.organization.name)}</strong>
            <small>${isEmployee ? 'Employee Workspace' : (isCloud ? 'Admin Workspace · Live' : 'Admin Workspace')}</small>
          </div>
        </div>

        <nav class="nav-scroll">
          ${!isEmployee ? `
            <button type="button" class="nav-item ${state.route === 'admin_home' ? 'active' : ''}" data-route="admin_home" style="margin-bottom:8px"${tip('Admin Home')}>
              ${icon('home', 16)}
              <span>Admin Home</span>
            </button>
          ` : ''}
          ${isEmployee ? `
            <button type="button" class="nav-item ${state.route === 'employee_hub' ? 'active' : ''}" data-route="employee_hub" style="margin-bottom:8px"${tip('My Home')}>
              ${icon('home', 16)}
              <span>My Home</span>
            </button>
          ` : ''}

          ${NAV_GROUPS.map(group => {
            const visibleItems = group.items.filter(item => !isEmployee || !item.employerOnly);
            if (!visibleItems.length) return '';
            const isCollapsed = !!state.collapsedGroups[group.id];
            return `
              <div class="nav-group ${isCollapsed ? 'collapsed' : ''}">
                <button type="button" class="nav-group-toggle" data-action="toggle-group" data-group="${group.id}" aria-expanded="${!isCollapsed}"${tip(group.label)}>
                  <span class="group-left">${esc(group.label)}</span>
                  <span class="chev">${icon('chevronDown', 14)}</span>
                </button>
                <div class="nav-group-items">
                  ${visibleItems.map(item => `
                    <button type="button" class="nav-item ${state.route === item.id ? 'active' : ''}" data-route="${item.id}"${tip(item.label)}>
                      ${icon(item.icon, 16)}
                      <span>${esc(item.label)}</span>
                      ${item.id === 'notifications' && unread > 0 ? `<span class="nav-badge">${unread}</span>` : ''}
                    </button>
                  `).join('')}
                </div>
              </div>
            `;
          }).join('')}

          <div class="sidebar-divider"></div>

          <div class="sidebar-account">
            <button type="button" class="nav-item ${state.route === 'profile' ? 'active' : ''}" data-route="profile"${tip('Profile')}>
              ${icon('profile', 16)}
              <span>Profile</span>
            </button>
            <button type="button" class="nav-item ${state.route === 'settings' ? 'active' : ''}" data-route="settings"${tip('Settings')}>
              ${icon('settings', 16)}
              <span>Settings</span>
            </button>
          </div>
        </nav>

        ${isCloud ? `
          <div class="sidebar-demo-note live">
            <strong>Live Workspace</strong>
            ${isEmployee
              ? 'Connected to Firebase. Your training, growth, schedule, tasks, and team spaces read and write live workspace data.'
              : "Connected to Firebase. Every module reads and writes your organization's live Firestore data."}
          </div>
        ` : `
          <div class="sidebar-demo-note">
            <strong>Interactive Demo · Sample Data</strong>
            Fictional sample data stored locally in your browser. Role switch updates permissions live.
          </div>
        `}

        <div class="sidebar-resize-handle" role="separator" aria-orientation="vertical" aria-label="Resize navigation sidebar" aria-valuemin="${SIDEBAR_MIN}" aria-valuemax="${SIDEBAR_MAX}" aria-valuenow="${prefs.width}" tabindex="0" title="Drag to resize · Double-click to reset width"></div>
      </aside>
    `;
  }

  function renderTopbar(state) {
    const meta = ROUTE_TITLES[state.route] || { group: 'Worksemble', label: 'Workspace' };
    const unread = unreadNotificationsCount(state);
    const isCloud = !!state.cloudMode;
    const currentUser = isCloud ? state.adminProfile : (state.role === 'employer' ? state.adminProfile : Store.getActiveEmployee());
    const cloudProfile = (state.cloud && state.cloud.profile) || {};
    const cloudRoleLabel = CloudPagesRoleLabel(cloudProfile.role);

    return `
      <header class="topbar">
        <div class="topbar-left">
          <button type="button" class="icon-btn tablet-menu-btn" data-action="open-sidebar" aria-label="Open navigation menu">
            ${icon('menu', 18)}
          </button>
          <button type="button" class="icon-btn desktop-collapse-btn" data-action="toggle-sidebar-collapse" aria-label="${sidebarPrefsState().collapsed ? 'Expand sidebar' : 'Collapse sidebar'}" title="${sidebarPrefsState().collapsed ? 'Expand sidebar' : 'Collapse sidebar'}" aria-expanded="${!sidebarPrefsState().collapsed}">
            ${icon(sidebarPrefsState().collapsed ? 'chevronRight' : 'chevronLeft', 17)}
          </button>
          <div class="breadcrumb">
            <span>${esc(state.organization.name)}</span>
            <span>/</span>
            <span>${esc(meta.group)}</span>
            <span>/</span>
            <strong>${esc(meta.label)}</strong>
          </div>
          ${isCloud ? `
            <span class="live-pill" title="This workspace is connected to Firebase">
              ${icon('shield', 14)}
              <span>Live workspace</span>
            </span>
          ` : `
            <button type="button" class="global-search-trigger" data-action="open-search" aria-label="Global search">
              ${icon('search', 15)}
              <span>Search people, training, tasks...</span>
              <span class="kbd">Ctrl K</span>
            </button>
          `}
        </div>

        <div class="topbar-right">
          ${isCloud ? `
            <span class="account-chip" title="Signed in account">
              ${icon('shield', 13)}
              <span>${esc(cloudRoleLabel)}</span>
            </span>
            <button type="button" class="icon-btn" data-action="sign-out" title="Sign out" aria-label="Sign out">
              ${icon('logout', 17)}
            </button>
          ` : `
            <div class="role-switcher" role="group" aria-label="User Experience Role Switcher">
              <button type="button" class="${state.role === 'employer' ? 'active' : ''}" data-action="switch-role" data-role="employer">
                ${icon('building', 14)}
                <span>Admin</span>
              </button>
              <button type="button" class="${state.role === 'employee' ? 'active' : ''}" data-action="switch-role" data-role="employee">
                ${icon('profile', 14)}
                <span>Employee</span>
              </button>
            </div>
          `}

          <button type="button" class="icon-btn" data-action="toggle-theme" title="Toggle Light/Dark Mode" aria-label="Toggle Light or Dark theme">
            ${icon(state.theme === 'dark' ? 'sun' : 'moon', 17)}
          </button>

          <button type="button" class="icon-btn" data-route="notifications" title="Notification Center" aria-label="Notification Center">
            ${icon('notifications', 17)}
            ${unread > 0 ? '<span class="notif-dot"></span>' : ''}
          </button>

          <button type="button" style="border:0;background:transparent;padding:0;display:flex;align-items:center;gap:8px" data-route="profile" title="Open Profile">
            ${avatar(currentUser, 36)}
          </button>
        </div>
      </header>
    `;
  }

  function CloudPagesRoleLabel(role) {
    const labels = { owner: 'Owner', admin: 'Admin', manager: 'Manager', employee: 'Employee' };
    return labels[role] || 'Member';
  }

  function renderMobileBottomNav(state) {
    const isEmployee = state.role === 'employee';
    const isCloud = !!state.cloudMode;
    const unread = unreadNotificationsCount(state);
    const items = isCloud
      ? (isEmployee
          ? [
              { id: 'employee_hub', label: 'Home', icon: 'home' },
              { id: 'training', label: 'Training', icon: 'training' },
              { id: 'calendar', label: 'Schedule', icon: 'calendar' },
              { id: 'chatroom', label: 'Chat', icon: 'chatroom' }
            ]
          : [
              { id: 'admin_home', label: 'Home', icon: 'home' },
              { id: 'training', label: 'Training', icon: 'training' },
              { id: 'personnel', label: 'Team', icon: 'personnel' },
              { id: 'calendar', label: 'Schedule', icon: 'calendar' }
            ])
      : (isEmployee
          ? [
              { id: 'employee_hub', label: 'Home', icon: 'home' },
              { id: 'training', label: 'Training', icon: 'training' },
              { id: 'calendar', label: 'Schedule', icon: 'calendar' },
              { id: 'chatroom', label: 'Chat', icon: 'chatroom' }
            ]
          : [
              { id: 'training', label: 'Develop', icon: 'training' },
              { id: 'personnel', label: 'Team', icon: 'personnel' },
              { id: 'calendar', label: 'Schedule', icon: 'calendar' },
              { id: 'metrics', label: 'Monitor', icon: 'metrics' }
            ]);

    return `
      <nav class="mobile-bottom-nav" aria-label="Mobile Bottom Navigation">
        ${items.map(it => `
          <button type="button" class="mobile-nav-btn ${state.route === it.id ? 'active' : ''}" data-route="${it.id}">
            ${icon(it.icon, 19)}
            <span>${esc(it.label)}</span>
          </button>
        `).join('')}
        <button type="button" class="mobile-nav-btn ${state.mobileMoreOpen ? 'active' : ''}" data-action="open-mobile-more">
          ${icon('more', 19)}
          <span>More</span>
          ${unread > 0 ? '<span class="mobile-nav-dot"></span>' : ''}
        </button>
      </nav>
    `;
  }

  return {
    esc,
    icon,
    avatar,
    pageHeader,
    kpiCard,
    NAV_GROUPS,
    ROUTE_TITLES,
    unreadNotificationsCount,
    markRequired,
    skillPills,
    sidebarPrefsState,
    setSidebarWidth,
    resetSidebarWidth,
    setSidebarCollapsed,
    toggleSidebarCollapsed,
    renderSidebar,
    renderTopbar,
    renderMobileBottomNav
  };
})();
