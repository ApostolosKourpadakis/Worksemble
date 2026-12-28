/* Worksemble Shared UI Components & Navigation Chrome */
import { tr, trv } from './i18n/i18n.ts';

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
    return `<span class="avatar ${esc(tone)}" style="width:${size}px;height:${size}px;font-size:${Math.max(10, Math.round(size * 0.34))}px">${esc(person.initials || tr('WS'))}</span>`;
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
      label: tr('Development'),
      items: [
        { id: 'training', label: tr('Training'), icon: 'training' },
        { id: 'growth', label: tr('Growth'), icon: 'growth' },
        { id: 'templates', label: tr('Templates'), icon: 'templates', employerOnly: true }
      ]
    },
    {
      id: 'team',
      label: tr('Team Organizer'),
      items: [
        { id: 'personnel', label: tr('Members'), icon: 'personnel' },
        { id: 'chatroom', label: tr('Chatroom'), icon: 'chatroom' },
        { id: 'space', label: tr('Space'), icon: 'space' }
      ]
    },
    {
      id: 'schedule',
      label: tr('Schedule'),
      items: [
        { id: 'calendar', label: tr('Calendar'), icon: 'calendar' },
        { id: 'events', label: tr('Events'), icon: 'events' },
        { id: 'workload', label: tr('Workload'), icon: 'workload' }
      ]
    },
    {
      id: 'monitor',
      label: tr('Monitor'),
      items: [
        { id: 'metrics', label: tr('Business Metrics'), icon: 'metrics', employerOnly: true },
        { id: 'reporting', label: tr('Reporting'), icon: 'reporting', employerOnly: true },
        { id: 'notifications', label: tr('Notification Center'), icon: 'notifications' }
      ]
    }
  ];

  const ROUTE_TITLES = {
    admin_home: { group: tr('Admin Workspace'), label: tr('Admin Home') },
    employee_hub: { group: tr('Employee Workspace'), label: tr('My Home') },
    growth: { group: tr('Development'), label: tr('Growth') },
    templates: { group: tr('Development'), label: tr('Templates') },
    training: { group: tr('Development'), label: tr('Training') },
    personnel: { group: tr('Team Organizer'), label: tr('Members') },
    chatroom: { group: tr('Team Organizer'), label: tr('Chatroom') },
    space: { group: tr('Team Organizer'), label: tr('Space') },
    calendar: { group: tr('Schedule'), label: tr('Calendar') },
    events: { group: tr('Schedule'), label: tr('Events') },
    workload: { group: tr('Schedule'), label: tr('Workload') },
    metrics: { group: tr('Monitor'), label: tr('Business Metrics') },
    reporting: { group: tr('Monitor'), label: tr('Reporting') },
    notifications: { group: tr('Monitor'), label: tr('Notification Center') },
    profile: { group: tr('Account'), label: tr('Profile') },
    settings: { group: tr('Account'), label: tr('Settings') }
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
            <span>${esc(trv(s))}</span>
          </label>
        `).join('')}
        <button type="button" class="skill-pill add" data-action="skill-add-open">${icon('plus', 13)}<span>${tr('Add skill')}</span></button>
        <span class="skill-pill-editor" hidden>
          <input type="text" class="field" maxlength="60" placeholder="${tr('Custom skill name')}" aria-label="${tr('Custom skill name')}" data-skill-input>
          <button type="button" class="btn sm" data-action="skill-add-confirm">${tr('Add')}</button>
          <button type="button" class="icon-btn" data-action="skill-add-cancel" aria-label="${tr('Cancel adding skill')}" title="${tr('Cancel')}">${icon('close', 14)}</button>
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
      <aside class="sidebar ${state.sidebarOpen ? 'open' : ''} ${collapsed ? 'is-collapsed' : ''}" aria-label="${tr('Primary Navigation')}">
        <div class="brand-area">
          <div class="brand-logo" aria-hidden="true">
            <div class="brand-triad">
              <span class="t-blue"></span>
              <span class="t-yellow"></span>
              <span class="t-red"></span>
            </div>
          </div>
          <div class="brand-text">
            <strong>${tr('Worksemble')}</strong>
            <small>${tr('Workforce Platform')}</small>
          </div>
        </div>

        <${isCloud ? 'button type="button" data-action="open-workspaces"' : 'div'} class="workspace-pill"${collapsed ? ` title="${esc(state.organization.name)}"` : ''}>
          <div class="workspace-badge">${esc(state.organization.name.slice(0, 2).toUpperCase())}</div>
          <div class="workspace-meta">
            <strong>${esc(state.organization.name)}</strong>
            <small>${isEmployee ? tr('Employee Workspace') : (isCloud ? tr('Admin Workspace · Live') : tr('Admin Workspace'))}</small>
          </div>
          ${isCloud ? icon('chevronDown', 14) : ''}
        </${isCloud ? 'button' : 'div'}>

        <nav class="nav-scroll">
          ${!isEmployee ? `
            <button type="button" class="nav-item ${state.route === 'admin_home' ? 'active' : ''}" data-route="admin_home" style="margin-bottom:8px"${tip(tr('Admin Home'))}>
              ${icon('home', 16)}
              <span>${tr('Admin Home')}</span>
            </button>
          ` : ''}
          ${isEmployee ? `
            <button type="button" class="nav-item ${state.route === 'employee_hub' ? 'active' : ''}" data-route="employee_hub" style="margin-bottom:8px"${tip(tr('My Home'))}>
              ${icon('home', 16)}
              <span>${tr('My Home')}</span>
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
            <button type="button" class="nav-item ${state.route === 'profile' ? 'active' : ''}" data-route="profile"${tip(tr('Profile'))}>
              ${icon('profile', 16)}
              <span>${tr('Profile')}</span>
            </button>
            <button type="button" class="nav-item ${state.route === 'settings' ? 'active' : ''}" data-route="settings"${tip(tr('Settings'))}>
              ${icon('settings', 16)}
              <span>${tr('Settings')}</span>
            </button>
          </div>
        </nav>

        ${isCloud ? `
          <div class="sidebar-demo-note live">
            <strong>${tr('Live Workspace')}</strong>
            ${isEmployee
              ? tr('Connected to Firebase. Your training, growth, schedule, tasks, and team spaces read and write live workspace data.')
              : tr('Connected to Firebase. Every module reads and writes your organization\'s live Firestore data.')}
          </div>
        ` : `
          <div class="sidebar-demo-note">
            <strong>${tr('Interactive Demo · Sample Data')}</strong>
            ${tr('Fictional sample data stored locally in your browser. Role switch updates permissions live.')}
          </div>
        `}

        <div class="sidebar-resize-handle" role="separator" aria-orientation="vertical" aria-label="${tr('Resize navigation sidebar')}" aria-valuemin="${SIDEBAR_MIN}" aria-valuemax="${SIDEBAR_MAX}" aria-valuenow="${prefs.width}" tabindex="0" title="${tr('Drag to resize · Double-click to reset width')}"></div>
      </aside>
    `;
  }

  function renderTopbar(state) {
    const meta = ROUTE_TITLES[state.route] || { group: tr('Worksemble'), label: tr('Workspace') };
    const unread = unreadNotificationsCount(state);
    const isCloud = !!state.cloudMode;
    const currentUser = isCloud ? state.adminProfile : (state.role === 'employer' ? state.adminProfile : Store.getActiveEmployee());
    const cloudProfile = (state.cloud && state.cloud.profile) || {};
    const cloudRoleLabel = CloudPagesRoleLabel(cloudProfile.role);

    return `
      <header class="topbar">
        <div class="topbar-left">
          <button type="button" class="icon-btn tablet-menu-btn" data-action="open-sidebar" aria-label="${tr('Open navigation menu')}">
            ${icon('menu', 18)}
          </button>
          <button type="button" class="icon-btn desktop-collapse-btn" data-action="toggle-sidebar-collapse" aria-label="${sidebarPrefsState().collapsed ? tr('Expand sidebar') : tr('Collapse sidebar')}" title="${sidebarPrefsState().collapsed ? tr('Expand sidebar') : tr('Collapse sidebar')}" aria-expanded="${!sidebarPrefsState().collapsed}">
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
            <span class="live-pill" title="${tr('This workspace is connected to Firebase')}">
              ${icon('shield', 14)}
              <span>${tr('Live workspace')}</span>
            </span>
          ` : `
            <button type="button" class="global-search-trigger" data-action="open-search" aria-label="${tr('Global search')}">
              ${icon('search', 15)}
              <span>${tr('Search people, training, tasks...')}</span>
              <span class="kbd">${tr('Ctrl K')}</span>
            </button>
          `}
        </div>

        <div class="topbar-right">
          ${isCloud ? `
            <span class="account-chip" title="${tr('Signed in account')}">
              ${icon('shield', 13)}
              <span>${esc(cloudRoleLabel)}</span>
            </span>
            <button type="button" class="icon-btn" data-action="sign-out" title="${tr('Sign out')}" aria-label="${tr('Sign out')}">
              ${icon('logout', 17)}
            </button>
          ` : `
            <div class="role-switcher" role="group" aria-label="${tr('User Experience Role Switcher')}">
              <button type="button" class="${state.role === 'employer' ? 'active' : ''}" data-action="switch-role" data-role="employer">
                ${icon('building', 14)}
                <span>${tr('Admin')}</span>
              </button>
              <button type="button" class="${state.role === 'employee' ? 'active' : ''}" data-action="switch-role" data-role="employee">
                ${icon('profile', 14)}
                <span>${tr('Employee')}</span>
              </button>
            </div>
          `}

          <button type="button" class="icon-btn" data-action="toggle-theme" title="${tr('Toggle Light/Dark Mode')}" aria-label="${tr('Toggle Light or Dark theme')}">
            ${icon(state.theme === 'dark' ? 'sun' : 'moon', 17)}
          </button>

          <button type="button" class="icon-btn" data-route="notifications" title="${tr('Notification Center')}" aria-label="${tr('Notification Center')}">
            ${icon('notifications', 17)}
            ${unread > 0 ? `<span class="notif-dot"></span>` : ''}
          </button>

          <button type="button" style="border:0;background:transparent;padding:0;display:flex;align-items:center;gap:8px" data-route="profile" title="${tr('Open Profile')}">
            ${avatar(currentUser, 36)}
          </button>
        </div>
      </header>
    `;
  }

  function CloudPagesRoleLabel(role) {
    const labels = { owner: tr('Owner'), admin: tr('Admin'), manager: tr('Manager'), employee: tr('Employee') };
    return labels[role] || tr('Member');
  }

  function renderMobileBottomNav(state) {
    const isEmployee = state.role === 'employee';
    const isCloud = !!state.cloudMode;
    const unread = unreadNotificationsCount(state);
    const items = isCloud
      ? (isEmployee
          ? [
              { id: 'employee_hub', label: tr('Home'), icon: 'home' },
              { id: 'training', label: tr('Training'), icon: 'training' },
              { id: 'calendar', label: tr('Schedule'), icon: 'calendar' },
              { id: 'chatroom', label: tr('Chat'), icon: 'chatroom' }
            ]
          : [
              { id: 'admin_home', label: tr('Home'), icon: 'home' },
              { id: 'training', label: tr('Training'), icon: 'training' },
              { id: 'personnel', label: tr('Team'), icon: 'personnel' },
              { id: 'calendar', label: tr('Schedule'), icon: 'calendar' }
            ])
      : (isEmployee
          ? [
              { id: 'employee_hub', label: tr('Home'), icon: 'home' },
              { id: 'training', label: tr('Training'), icon: 'training' },
              { id: 'calendar', label: tr('Schedule'), icon: 'calendar' },
              { id: 'chatroom', label: tr('Chat'), icon: 'chatroom' }
            ]
          : [
              { id: 'training', label: tr('Develop'), icon: 'training' },
              { id: 'personnel', label: tr('Team'), icon: 'personnel' },
              { id: 'calendar', label: tr('Schedule'), icon: 'calendar' },
              { id: 'metrics', label: tr('Monitor'), icon: 'metrics' }
            ]);

    return `
      <nav class="mobile-bottom-nav" aria-label="${tr('Mobile Bottom Navigation')}">
        ${items.map(it => `
          <button type="button" class="mobile-nav-btn ${state.route === it.id ? 'active' : ''}" data-route="${it.id}">
            ${icon(it.icon, 19)}
            <span>${esc(it.label)}</span>
          </button>
        `).join('')}
        <button type="button" class="mobile-nav-btn ${state.mobileMoreOpen ? 'active' : ''}" data-action="open-mobile-more">
          ${icon('more', 19)}
          <span>${tr('More')}</span>
          ${unread > 0 ? `<span class="mobile-nav-dot"></span>` : ''}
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
