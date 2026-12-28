/* Worksemble Custom Form Widgets
 * Replaces native <select> dropdowns and date/time inputs with platform-styled
 * combobox, calendar, and time-picker popovers. The native control stays in the
 * form as the accessible value holder so FormData, validation, change handlers
 * and existing selectors keep working unchanged.
 */
import { tr, locale } from './i18n/i18n.ts';

(function () {
  const W = window.Worksemble = window.Worksemble || {};

  const MONTHS = [tr('January'), tr('February'), tr('March'), tr('April'), tr('May'), tr('June'), tr('July'), tr('August'), tr('September'), tr('October'), tr('November'), tr('December')];
  const MONTHS_SHORT = [tr('Jan'), tr('Feb'), tr('Mar'), tr('Apr'), tr('May'), tr('Jun'), tr('Jul'), tr('Aug'), tr('Sep'), tr('Oct'), tr('Nov'), tr('Dec')];
  const WEEKDAYS = [tr('Su'), tr('Mo'), tr('Tu'), tr('We'), tr('Th'), tr('Fr'), tr('Sa')];
  const WEEKDAYS_LONG = [tr('Sunday'), tr('Monday'), tr('Tuesday'), tr('Wednesday'), tr('Thursday'), tr('Friday'), tr('Saturday')];
  const LAYOUT_PROPS = new Set([
    'width', 'max-width', 'min-width',
    'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'flex', 'flex-grow', 'flex-shrink', 'flex-basis', 'align-self',
    'vertical-align', 'grid-column', 'grid-row'
  ]);

  let uid = 0;
  let active = null;

  function nextId(prefix) {
    uid += 1;
    return `${prefix}_${uid}`;
  }

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[ch]));
  }

  function icon(name, size = 15) {
    return (W.Icons && W.Icons.svg) ? W.Icons.svg(name, size) : '';
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function dispatchNative(nativeEl) {
    try {
      nativeEl.dispatchEvent(new Event('input', { bubbles: true }));
    } catch (err) { /* ignore */ }
    try {
      nativeEl.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (err) { /* ignore */ }
  }

  function focusQuietly(el) {
    if (!el || !el.isConnected) return;
    try { el.focus({ preventScroll: true }); } catch (err) { try { el.focus(); } catch (e2) { /* ignore */ } }
  }

  /* ------------------------------------------------------------------ */
  /* Date / time helpers                                                 */
  /* ------------------------------------------------------------------ */

  function parseIsoDate(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const dt = new Date(y, mo - 1, d, 12);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
    return { y, m: mo, d };
  }

  function isoFromParts(y, m, d) {
    return `${String(y).padStart(4, '0')}-${pad2(m)}-${pad2(d)}`;
  }

  function isoFromDateObj(date) {
    return isoFromParts(date.getFullYear(), date.getMonth() + 1, date.getDate());
  }

  function localTodayIso() {
    return isoFromDateObj(new Date());
  }

  function daysInMonth(y, m0) {
    return new Date(y, m0 + 1, 0, 12).getDate();
  }

  function addDaysIso(iso, delta) {
    const p = parseIsoDate(iso);
    if (!p) return iso;
    return isoFromDateObj(new Date(p.y, p.m - 1, p.d + delta, 12));
  }

  function shiftDateIso(iso, months, years, dayOverride) {
    const p = parseIsoDate(iso);
    if (!p) return iso;
    const d0 = new Date(p.y, p.m - 1 + months + (years || 0) * 12, 1, 12);
    const y = d0.getFullYear();
    const m0 = d0.getMonth();
    const day = Math.min(dayOverride || p.d, daysInMonth(y, m0));
    return isoFromParts(y, m0 + 1, day);
  }

  function formatDisplayDate(iso) {
    const p = parseIsoDate(iso);
    if (!p) return '';
    return new Date(p.y, p.m - 1, p.d, 12).toLocaleDateString(locale(), { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function formatLongDate(iso) {
    const p = parseIsoDate(iso);
    if (!p) return '';
    return new Date(p.y, p.m - 1, p.d, 12).toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  }

  function parseTimeValue(value) {
    const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(String(value || '').trim());
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return { h24: h, m: min };
  }

  function timeValue(h24, m) {
    return `${pad2(h24)}:${pad2(m)}`;
  }

  function formatDisplayTime(value) {
    const t = parseTimeValue(value);
    if (!t) return '';
    const h12 = t.h24 % 12 || 12;
    return `${pad2(h12)}:${pad2(t.m)} ${t.h24 < 12 ? tr('AM') : tr('PM')}`;
  }

  function timeParts(h24, m) {
    return {
      h12: h24 % 12 || 12,
      minute: m,
      period: h24 < 12 ? 'am' : 'pm'
    };
  }

  function toH24(h12, period) {
    return (Number(h12) % 12) + (period === 'pm' ? 12 : 0);
  }

  /* ------------------------------------------------------------------ */
  /* Popover lifecycle                                                   */
  /* ------------------------------------------------------------------ */

  function closeActive(opts = {}) {
    if (!active) return;
    const a = active;
    active = null;
    if (a.popover && a.popover.parentNode) a.popover.parentNode.removeChild(a.popover);
    if (a.trigger) {
      a.trigger.setAttribute('aria-expanded', 'false');
      a.trigger.removeAttribute('aria-controls');
      a.trigger.removeAttribute('aria-activedescendant');
    }
    if (opts.restoreFocus) focusQuietly(a.trigger);
  }

  function placePopover(a) {
    const anchor = a.anchor;
    const pop = a.popover;
    if (!anchor || !anchor.isConnected || !pop || !pop.isConnected) {
      if (active === a) closeActive();
      return;
    }
    const r = anchor.getBoundingClientRect();
    const vw = window.innerWidth || document.documentElement.clientWidth || 1024;
    const vh = window.innerHeight || document.documentElement.clientHeight || 768;
    const margin = 8;
    const gap = 6;
    if (r.bottom < 0 || r.top > vh) {
      closeActive();
      return;
    }

    pop.style.maxHeight = '';
    pop.style.width = '';
    if (a.kind === 'select') {
      const width = Math.min(Math.max(r.width, 168), Math.max(160, vw - margin * 2));
      pop.style.width = `${width}px`;
      let left = a.align === 'right' ? r.right - width : r.left;
      if (left < margin) left = margin;
      if (left + width > vw - margin) left = Math.max(margin, vw - margin - width);
      pop.style.left = `${left}px`;
      pop.style.top = '0px';
      // Measure after width is set so wrapping labels get their real height.
      const naturalH = Math.min(pop.scrollHeight + 2, 300);
      const below = vh - r.bottom - gap - margin;
      const above = r.top - gap - margin;
      const openBelow = naturalH <= below || below >= above;
      const avail = Math.max(96, openBelow ? below : above);
      const height = Math.min(naturalH, avail);
      pop.style.maxHeight = `${height}px`;
      pop.style.top = `${openBelow ? r.bottom + gap : Math.max(margin, r.top - gap - height)}px`;
    } else {
      const naturalH = pop.scrollHeight;
      const pw = pop.offsetWidth;
      const below = vh - r.bottom - gap - margin;
      const above = r.top - gap - margin;
      const openBelow = naturalH <= below || below >= above;
      const avail = Math.max(120, openBelow ? below : above);
      const height = Math.min(naturalH, avail);
      let left = r.left + r.width / 2 - pw / 2;
      if (left < margin) left = margin;
      if (left + pw > vw - margin) left = Math.max(margin, vw - margin - pw);
      pop.style.left = `${left}px`;
      pop.style.top = `${openBelow ? r.bottom + gap : Math.max(margin, r.top - gap - height)}px`;
      pop.style.maxHeight = `${height}px`;
    }
  }

  function activatePopover(a) {
    closeActive();
    active = a;
    document.body.appendChild(a.popover);
    a.trigger.setAttribute('aria-controls', a.popover.id);
    a.trigger.setAttribute('aria-expanded', 'true');
    placePopover(a);
  }

  /* ------------------------------------------------------------------ */
  /* Shared control setup                                                */
  /* ------------------------------------------------------------------ */

  function labelScope(nativeEl) {
    return nativeEl.closest('.modal, #app') || document;
  }

  function findLabel(root, nativeEl) {
    if (nativeEl.id) {
      const labels = root.querySelectorAll('label[for]');
      for (const label of labels) {
        if (label.getAttribute('for') === nativeEl.id) return label;
      }
      const docLabel = document.querySelector(`label[for="${String(nativeEl.id).replace(/"/g, '\\"')}"]`);
      if (docLabel) return docLabel;
    }
    const wrapping = nativeEl.closest ? nativeEl.closest('label') : null;
    if (wrapping) return wrapping;
    const scope = nativeEl.closest ? nativeEl.closest('.field-block, .auth-field') : null;
    return scope ? scope.querySelector('.field-label') : null;
  }

  function parseInlineStyle(styleText) {
    const layout = {};
    let hasInlineWidthAuto = false;
    String(styleText || '').split(';').forEach(part => {
      const idx = part.indexOf(':');
      if (idx < 0) return;
      const prop = part.slice(0, idx).trim().toLowerCase();
      const val = part.slice(idx + 1).trim();
      if (!prop || !val) return;
      if (prop === 'width' && /^auto$/i.test(val)) hasInlineWidthAuto = true;
      if (LAYOUT_PROPS.has(prop)) layout[prop] = val;
    });
    return { layout, hasInlineWidthAuto };
  }

  function setupControl(nativeEl, kind) {
    const computed = window.getComputedStyle ? window.getComputedStyle(nativeEl) : null;
    const inlineStyle = nativeEl.getAttribute('style') || '';
    const { layout, hasInlineWidthAuto } = parseInlineStyle(inlineStyle);

    const wrapper = document.createElement('div');
    wrapper.className = `ws-field ws-${kind}${hasInlineWidthAuto ? ' ws-inline' : ''}`;
    wrapper.setAttribute(`data-ws-${kind}`, '');
    Object.keys(layout).forEach(prop => {
      // width:100% is already handled by the wrapper class; auto goes to .ws-inline.
      if (prop === 'width' && /^(auto|100%)$/i.test(layout[prop])) return;
      wrapper.style.setProperty(prop, layout[prop]);
    });

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.setAttribute('role', kind === 'select' ? 'combobox' : 'button');
    trigger.setAttribute('data-ws-trigger', kind);
    const nativeClasses = Array.from(nativeEl.classList || []).filter(c => c !== 'ws-native');
    trigger.className = Array.from(new Set([...nativeClasses, 'field', 'ws-control', `ws-${kind}-trigger`])).join(' ');

    if (computed) {
      ['minHeight', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'fontSize', 'lineHeight', 'fontWeight'].forEach(prop => {
        const val = computed[prop];
        if (val) trigger.style[prop] = val;
      });
    }

    // Accessible name: explicit aria-label wins, then a visible <label>, then name.
    const label = findLabel(labelScope(nativeEl), nativeEl);
    const nativeAriaLabel = nativeEl.getAttribute('aria-label');
    if (nativeAriaLabel) {
      trigger.setAttribute('aria-label', nativeAriaLabel);
    } else if (label && label.textContent.trim()) {
      if (!label.id) label.id = nextId('ws-label');
      trigger.setAttribute('aria-labelledby', label.id);
    } else if (nativeEl.name) {
      trigger.setAttribute('aria-label', nativeEl.name);
    }
    if (nativeEl.required || nativeEl.getAttribute('aria-required') === 'true') {
      trigger.setAttribute('aria-required', 'true');
    }
    trigger.setAttribute('aria-haspopup', kind === 'select' ? 'listbox' : 'dialog');
    trigger.setAttribute('aria-expanded', 'false');

    const textSpan = document.createElement('span');
    textSpan.className = 'ws-control-text';
    trigger.appendChild(textSpan);

    const iconSpan = document.createElement('span');
    iconSpan.className = `ws-control-icon${kind === 'select' ? ' ws-chevron' : ''}`;
    iconSpan.setAttribute('aria-hidden', 'true');
    iconSpan.innerHTML = icon(kind === 'select' ? 'chevronDown' : kind === 'date' ? 'calendar' : 'clock', 15);
    trigger.appendChild(iconSpan);

    // Hide the native control from pointer/tab interaction while keeping it in the form.
    nativeEl.classList.add('ws-native');
    nativeEl.setAttribute('tabindex', '-1');
    nativeEl.setAttribute('aria-hidden', 'true');
    nativeEl.dataset.wsEnhanced = kind;

    const parent = nativeEl.parentNode;
    parent.insertBefore(wrapper, nativeEl);
    wrapper.appendChild(nativeEl);
    wrapper.appendChild(trigger);

    nativeEl.addEventListener('input', () => syncControl(nativeEl));
    nativeEl.addEventListener('change', () => syncControl(nativeEl));

    syncControl(nativeEl);
    return wrapper;
  }

  function syncControl(nativeEl) {
    if (!nativeEl) return;
    const kind = nativeEl.dataset.wsEnhanced;
    const wrapper = nativeEl.closest ? nativeEl.closest(`[data-ws-${kind}]`) : null;
    if (!wrapper) return;
    const trigger = wrapper.querySelector(`[data-ws-trigger="${kind}"]`);
    if (!trigger) return;
    const textSpan = trigger.querySelector('.ws-control-text');
    const isInvalid = nativeEl.classList.contains('invalid') || nativeEl.getAttribute('aria-invalid') === 'true';

    trigger.disabled = !!nativeEl.disabled;
    trigger.classList.toggle('invalid', isInvalid);
    if (isInvalid) trigger.setAttribute('aria-invalid', 'true');
    else trigger.removeAttribute('aria-invalid');
    if (nativeEl.required || nativeEl.getAttribute('aria-required') === 'true') {
      trigger.setAttribute('aria-required', 'true');
    } else {
      trigger.removeAttribute('aria-required');
    }
    trigger.classList.remove('is-placeholder');

    if (kind === 'select') {
      const opt = nativeEl.options[nativeEl.selectedIndex];
      const label = opt ? String(opt.textContent || '').trim() : '';
      if (textSpan) textSpan.textContent = label;
      if (opt && opt.disabled) trigger.classList.add('is-placeholder');
      trigger.title = label;
    } else if (kind === 'date') {
      const text = formatDisplayDate(nativeEl.value);
      if (textSpan) textSpan.textContent = text || (nativeEl.dataset.wsPlaceholder || tr('Select date'));
      if (!text) trigger.classList.add('is-placeholder');
      trigger.title = text || '';
    } else if (kind === 'time') {
      const text = formatDisplayTime(nativeEl.value);
      if (textSpan) textSpan.textContent = text || (nativeEl.dataset.wsPlaceholder || tr('Select time'));
      if (!text) trigger.classList.add('is-placeholder');
      trigger.title = text || '';
    }
  }

  /* ------------------------------------------------------------------ */
  /* Custom list select                                                  */
  /* ------------------------------------------------------------------ */

  function syncSelectActive(a, index, scroll = true) {
    if (!a || !a.items.length) return;
    const len = a.items.length;
    let idx = index;
    if (idx < 0) idx = len - 1;
    if (idx >= len) idx = 0;
    a.activeIndex = idx;
    const opts = a.popover.querySelectorAll('.ws-option');
    opts.forEach((el, j) => el.classList.toggle('is-active', j === idx));
    const activeEl = opts[idx];
    if (activeEl) {
      a.trigger.setAttribute('aria-activedescendant', activeEl.id);
      if (scroll) {
        const top = activeEl.offsetTop;
        const bottom = top + activeEl.offsetHeight;
        if (top < a.popover.scrollTop) a.popover.scrollTop = top - 4;
        else if (bottom > a.popover.scrollTop + a.popover.clientHeight) {
          a.popover.scrollTop = bottom - a.popover.clientHeight + 4;
        }
      }
    }
  }

  function openSelect(wrapper, opts = {}) {
    const nativeEl = wrapper.querySelector('select[data-ws-enhanced="select"]');
    const trigger = wrapper.querySelector('[data-ws-trigger="select"]');
    if (!nativeEl || !trigger || nativeEl.disabled) return;
    syncControl(nativeEl);

    const allOptions = Array.from(nativeEl.options);
    const items = [];
    allOptions.forEach((opt, index) => {
      if (!opt.disabled) items.push({ option: opt, index });
    });
    if (!items.length) return;

    const selectedItemIdx = items.findIndex(x => x.index === nativeEl.selectedIndex);
    const pop = document.createElement('div');
    pop.className = 'ws-popover ws-select-menu';
    pop.id = nextId('ws-listbox');
    pop.setAttribute('role', 'listbox');
    pop.setAttribute('data-ws-popover', 'select');
    const labelledby = trigger.getAttribute('aria-labelledby');
    const ariaLabel = trigger.getAttribute('aria-label');
    if (labelledby) pop.setAttribute('aria-labelledby', labelledby);
    else if (ariaLabel) pop.setAttribute('aria-label', ariaLabel);

    pop.innerHTML = items.map((item, j) => {
      const selected = j === selectedItemIdx;
      return `
        <button type="button" class="ws-option${selected ? ' is-selected' : ''}" role="option"
          id="${pop.id}-opt-${j}" data-ws-opt="${j}" aria-selected="${selected ? 'true' : 'false'}">
          <span class="ws-option-label">${esc(item.option.textContent.trim())}</span>
          <span class="ws-option-check" aria-hidden="true">${selected ? icon('check', 14) : ''}</span>
        </button>
      `;
    }).join('');

    let initial = selectedItemIdx;
    if (initial < 0) initial = (opts.dir === 'up') ? items.length - 1 : 0;

    const a = {
      kind: 'select',
      anchor: trigger,
      trigger,
      native: nativeEl,
      popover: pop,
      items,
      selectedItemIdx,
      activeIndex: initial,
      typeBuffer: '',
      typeTimer: null
    };

    activatePopover(a);
    syncControl(nativeEl);
    syncSelectActive(a, initial, true);
    focusQuietly(trigger);
  }

  function chooseSelect(a, itemIdx) {
    if (!a || !a.items[itemIdx]) return;
    const item = a.items[itemIdx];
    const nativeEl = a.native;
    const trigger = a.trigger;
    const changed = nativeEl.selectedIndex !== item.index;
    closeActive();
    if (changed) {
      nativeEl.selectedIndex = item.index;
      syncControl(nativeEl);
      dispatchNative(nativeEl);
    }
    if (trigger.isConnected) focusQuietly(trigger);
  }

  function selectTypeahead(a, key) {
    clearTimeout(a.typeTimer);
    a.typeBuffer += key.toLowerCase();
    a.typeTimer = setTimeout(() => { a.typeBuffer = ''; }, 600);
    const len = a.items.length;
    const findFrom = (needle, start) => {
      for (let step = 0; step < len; step++) {
        const idx = ((start + step) % len + len) % len;
        const text = a.items[idx].option.textContent.trim().toLowerCase();
        if (text.startsWith(needle)) return idx;
      }
      return -1;
    };
    let needle = a.typeBuffer;
    let found = findFrom(needle, a.activeIndex + 1);
    if (found < 0 && needle.length > 1) {
      a.typeBuffer = key.toLowerCase();
      needle = a.typeBuffer;
      found = findFrom(needle, a.activeIndex + 1);
    }
    if (found >= 0) syncSelectActive(a, found, true);
  }

  function onSelectKey(e, a) {
    if (e.target !== a.trigger && !a.popover.contains(e.target)) {
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopImmediatePropagation();
        closeActive({ restoreFocus: true });
      }
      return;
    }
    const len = a.items.length;
    const key = e.key;
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      e.preventDefault(); e.stopImmediatePropagation();
      const dir = key === 'ArrowDown' ? 1 : -1;
      let idx = a.activeIndex;
      if (idx < 0) idx = dir > 0 ? 0 : len - 1;
      else idx = (idx + dir + len) % len;
      syncSelectActive(a, idx, true);
      return;
    }
    if (key === 'PageDown' || key === 'PageUp') {
      e.preventDefault(); e.stopImmediatePropagation();
      const dir = key === 'PageDown' ? 10 : -10;
      let idx = Math.max(0, Math.min(len - 1, (a.activeIndex < 0 ? 0 : a.activeIndex) + dir));
      syncSelectActive(a, idx, true);
      return;
    }
    if (key === 'Home' || key === 'End') {
      e.preventDefault(); e.stopImmediatePropagation();
      syncSelectActive(a, key === 'Home' ? 0 : len - 1, true);
      return;
    }
    if (key === 'Enter' || key === ' ' || key === 'Spacebar') {
      e.preventDefault(); e.stopImmediatePropagation();
      if (a.activeIndex >= 0) chooseSelect(a, a.activeIndex);
      return;
    }
    if (key === 'Escape') {
      e.preventDefault(); e.stopImmediatePropagation();
      closeActive({ restoreFocus: true });
      return;
    }
    if (key === 'Tab') {
      closeActive();
      return;
    }
    if (key.length === 1 && /[a-zA-Z0-9]/.test(key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault(); e.stopImmediatePropagation();
      selectTypeahead(a, key);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Custom date picker                                                  */
  /* ------------------------------------------------------------------ */

  function isDateDisabled(a, iso) {
    if (!iso) return false;
    if (a.minIso && iso < a.minIso) return true;
    if (a.maxIso && iso > a.maxIso) return true;
    return false;
  }

  function firstEnabledInMonth(a, y, m0) {
    const dim = daysInMonth(y, m0);
    for (let d = 1; d <= dim; d++) {
      const iso = isoFromParts(y, m0 + 1, d);
      if (!isDateDisabled(a, iso)) return iso;
    }
    return null;
  }

  function viewFocusIso(a) {
    const p = a.focusIso ? parseIsoDate(a.focusIso) : null;
    if (p && p.y === a.viewYear && p.m - 1 === a.viewMonth && !isDateDisabled(a, a.focusIso)) return a.focusIso;
    const sel = a.selectedIso ? parseIsoDate(a.selectedIso) : null;
    if (sel && sel.y === a.viewYear && sel.m - 1 === a.viewMonth && !isDateDisabled(a, a.selectedIso)) return a.selectedIso;
    const today = parseIsoDate(a.todayIso);
    if (today && today.y === a.viewYear && today.m - 1 === a.viewMonth && !isDateDisabled(a, a.todayIso)) return a.todayIso;
    return firstEnabledInMonth(a, a.viewYear, a.viewMonth);
  }

  function calHeader(a) {
    const inDays = a.jump === null;
    const inMonths = a.jump === 'months';
    const inYears = a.jump === 'years';
    let prevLabel, nextLabel, titleHtml;
    if (inDays) {
      prevLabel = tr('Previous month');
      nextLabel = tr('Next month');
      titleHtml = `<button type="button" class="ws-cal-title" data-ws-cal="title" aria-label="${tr('Choose month and year')}" aria-expanded="false">${MONTHS[a.viewMonth]} ${a.viewYear}${icon('chevronDown', 13)}</button>`;
    } else if (inMonths) {
      prevLabel = tr('Previous year');
      nextLabel = tr('Next year');
      titleHtml = `<button type="button" class="ws-cal-title" data-ws-cal="title" aria-label="${tr('Choose year')}" aria-expanded="true">${a.viewYear}${icon('chevronDown', 13)}</button>`;
    } else {
      prevLabel = tr('Previous year range');
      nextLabel = tr('Next year range');
      titleHtml = `<span class="ws-cal-title" aria-live="polite">${a.rangeStart} – ${a.rangeStart + 11}</span>`;
    }
    return `
      <div class="ws-cal-head">
        <button type="button" class="ws-cal-nav" data-ws-cal="prev" aria-label="${prevLabel}">${icon('chevronLeft', 16)}</button>
        ${titleHtml}
        <button type="button" class="ws-cal-nav" data-ws-cal="next" aria-label="${nextLabel}">${icon('chevronRight', 16)}</button>
      </div>
    `;
  }

  function calDaysGrid(a) {
    const y = a.viewYear;
    const m0 = a.viewMonth;
    const firstDow = new Date(y, m0, 1, 12).getDay();
    const cells = [];
    const focusIso = a.focusIso;
    for (let i = 0; i < 42; i++) {
      const dt = new Date(y, m0, 1 - firstDow + i, 12);
      const iso = isoFromDateObj(dt);
      const outside = dt.getMonth() !== m0 || dt.getFullYear() !== y;
      const disabled = isDateDisabled(a, iso);
      const selected = a.selectedIso === iso;
      const today = a.todayIso === iso;
      const tabindex = iso === focusIso ? '0' : '-1';
      const cls = ['ws-cal-day'];
      if (outside) cls.push('is-outside');
      if (selected) cls.push('is-selected');
      if (today) cls.push('is-today');
      cells.push(`
        <button type="button" class="${cls.join(' ')}" data-ws-day="${iso}"
          tabindex="${tabindex}" ${disabled ? 'disabled' : ''}
          aria-label="${formatLongDate(iso)}" aria-selected="${selected ? 'true' : 'false'}"
          ${today ? 'aria-current="date"' : ''}>${dt.getDate()}</button>
      `);
    }
    return `
      <div class="ws-cal-weekdays" aria-hidden="true">${WEEKDAYS.map(d => `<span>${d}</span>`).join('')}</div>
      <div class="ws-cal-grid" role="grid" aria-label="${MONTHS[m0]} ${y}">${cells.join('')}</div>
    `;
  }

  function calMonthsGrid(a) {
    const current = parseIsoDate(a.todayIso);
    return `
      <div class="ws-cal-grid ws-cal-jump" role="grid" aria-label="${tr('Months of {0}', a.viewYear)}">
        ${MONTHS.map((name, m0) => {
          const selected = m0 === a.viewMonth;
          const isCurrent = current && current.y === a.viewYear && current.m - 1 === m0;
          return `<button type="button" class="ws-cal-jump-btn${selected ? ' is-selected' : ''}${isCurrent ? ' is-today' : ''}"
            data-ws-cal="month" data-value="${m0}" tabindex="${selected ? '0' : '-1'}"
            aria-selected="${selected ? 'true' : 'false'}" aria-label="${name} ${a.viewYear}">${MONTHS_SHORT[m0]}</button>`;
        }).join('')}
      </div>
    `;
  }

  function calYearsGrid(a) {
    const current = parseIsoDate(a.todayIso);
    const start = a.rangeStart;
    const years = [];
    for (let y = start; y < start + 12; y++) {
      const selected = y === a.viewYear;
      const isCurrent = current && current.y === y;
      years.push(`<button type="button" class="ws-cal-jump-btn${selected ? ' is-selected' : ''}${isCurrent ? ' is-today' : ''}"
        data-ws-cal="year" data-value="${y}" tabindex="${selected ? '0' : '-1'}"
        aria-selected="${selected ? 'true' : 'false'}" aria-label="${y}">${y}</button>`);
    }
    return `<div class="ws-cal-grid ws-cal-jump ws-cal-years" role="grid" aria-label="${tr('Years {0} to {1}', start, start + 11)}">${years.join('')}</div>`;
  }

  function renderCalMarkup(a) {
    const body = a.jump === 'years' ? calYearsGrid(a) : a.jump === 'months' ? calMonthsGrid(a) : calDaysGrid(a);
    const todayDisabled = isDateDisabled(a, a.todayIso);
    return `
      ${calHeader(a)}
      <div class="ws-cal-body">${body}</div>
      <div class="ws-cal-foot">
        <button type="button" class="ws-cal-foot-btn" data-ws-cal="clear">${tr('Clear')}</button>
        <button type="button" class="ws-cal-foot-btn primary" data-ws-cal="today" ${todayDisabled ? 'disabled' : ''}>${tr('Today')}</button>
      </div>
    `;
  }

  function renderDatePopover(a, focusSelector) {
    if (!a || active !== a) return;
    a.popover.innerHTML = renderCalMarkup(a);
    placePopover(a);
    if (focusSelector) {
      const target = a.popover.querySelector(focusSelector);
      if (target) focusQuietly(target);
    }
  }

  function openDate(wrapper) {
    const nativeEl = wrapper.querySelector('input[data-ws-enhanced="date"]');
    const trigger = wrapper.querySelector('[data-ws-trigger="date"]');
    if (!nativeEl || !trigger || nativeEl.disabled) return;
    syncControl(nativeEl);

    const todayIso = localTodayIso();
    const minParsed = parseIsoDate(nativeEl.getAttribute('min'));
    const maxParsed = parseIsoDate(nativeEl.getAttribute('max'));
    const minIso = minParsed ? isoFromParts(minParsed.y, minParsed.m, minParsed.d) : null;
    const maxIso = maxParsed ? isoFromParts(maxParsed.y, maxParsed.m, maxParsed.d) : null;
    const selectedParsed = parseIsoDate(nativeEl.value);
    const selectedIso = selectedParsed ? isoFromParts(selectedParsed.y, selectedParsed.m, selectedParsed.d) : null;

    let initialIso = selectedIso || todayIso;
    if (minIso && initialIso < minIso) initialIso = minIso;
    if (maxIso && initialIso > maxIso) initialIso = maxIso;
    const initial = parseIsoDate(initialIso) || parseIsoDate(todayIso);

    const pop = document.createElement('div');
    pop.className = 'ws-popover ws-cal';
    pop.id = nextId('ws-cal');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-modal', 'false');
    pop.setAttribute('aria-label', tr('Choose date'));
    pop.setAttribute('data-ws-popover', 'date');

    const a = {
      kind: 'date',
      anchor: trigger,
      trigger,
      native: nativeEl,
      popover: pop,
      selectedIso,
      todayIso,
      minIso,
      maxIso,
      viewYear: initial.y,
      viewMonth: initial.m - 1,
      jump: null,
      rangeStart: Math.floor(initial.y / 12) * 12,
      focusIso: null,
      monthTabSet: false
    };
    a.focusIso = viewFocusIso(a);

    pop.innerHTML = renderCalMarkup(a);
    const labelledby = trigger.getAttribute('aria-labelledby');
    const ariaLabel = trigger.getAttribute('aria-label');
    if (labelledby) pop.setAttribute('aria-labelledby', labelledby);
    else if (ariaLabel) pop.setAttribute('aria-label', ariaLabel);

    closeActive();
    active = a;
    document.body.appendChild(pop);
    trigger.setAttribute('aria-controls', pop.id);
    trigger.setAttribute('aria-expanded', 'true');
    placePopover(a);

    const focusEl = pop.querySelector('.ws-cal-day[tabindex="0"]') || pop.querySelector('.ws-cal-jump-btn[tabindex="0"]') || pop.querySelector('.ws-cal-nav');
    focusQuietly(focusEl);
  }

  function chooseDate(a, iso) {
    if (!a) return;
    if (iso && isDateDisabled(a, iso)) return;
    const nativeEl = a.native;
    const trigger = a.trigger;
    const nextVal = iso || '';
    const changed = nativeEl.value !== nextVal;
    closeActive();
    if (changed) {
      nativeEl.value = nextVal;
      syncControl(nativeEl);
      dispatchNative(nativeEl);
    }
    if (trigger.isConnected) focusQuietly(trigger);
  }

  function focusCalendarDay(a, iso) {
    if (!parseIsoDate(iso) || isDateDisabled(a, iso)) return;
    const p = parseIsoDate(iso);
    a.focusIso = iso;
    if (p.y !== a.viewYear || p.m - 1 !== a.viewMonth) {
      a.viewYear = p.y;
      a.viewMonth = p.m - 1;
      a.jump = null;
      renderDatePopover(a, `.ws-cal-day[data-ws-day="${iso}"]`);
      return;
    }
    a.popover.querySelectorAll('.ws-cal-day[data-ws-day]').forEach(btn => {
      btn.tabIndex = btn.dataset.wsDay === iso ? 0 : -1;
    });
    const el = a.popover.querySelector(`.ws-cal-day[data-ws-day="${iso}"]`);
    focusQuietly(el);
  }

  function calNav(a, dir, focusSel) {
    if (a.jump === 'years') {
      a.rangeStart += dir * 12;
      renderDatePopover(a, focusSel);
      return;
    }
    if (a.jump === 'months') {
      a.viewYear += dir;
      renderDatePopover(a, focusSel);
      return;
    }
    const focus = parseIsoDate(a.focusIso) || parseIsoDate(a.todayIso);
    const day = focus ? focus.d : 1;
    const d0 = new Date(a.viewYear, a.viewMonth + dir, 1, 12);
    const ny = d0.getFullYear();
    const nm = d0.getMonth();
    a.viewYear = ny;
    a.viewMonth = nm;
    let nextFocus = isoFromParts(ny, nm + 1, Math.min(day, daysInMonth(ny, nm)));
    if (isDateDisabled(a, nextFocus)) {
      nextFocus = firstEnabledInMonth(a, ny, nm);
    }
    a.focusIso = nextFocus;
    renderDatePopover(a, focusSel);
  }

  function onCalendarClick(a, target) {
    const dayBtn = target.closest('[data-ws-day]');
    if (dayBtn) {
      chooseDate(a, dayBtn.dataset.wsDay);
      return;
    }
    const actBtn = target.closest('[data-ws-cal]');
    if (!actBtn) return;
    const action = actBtn.dataset.wsCal;
    if (action === 'prev') {
      calNav(a, -1, '.ws-cal-nav[data-ws-cal="prev"]');
    } else if (action === 'next') {
      calNav(a, 1, '.ws-cal-nav[data-ws-cal="next"]');
    } else if (action === 'title') {
      if (a.jump === 'months') {
        a.jump = 'years';
        a.rangeStart = Math.floor(a.viewYear / 12) * 12;
        renderDatePopover(a, `.ws-cal-jump-btn[data-ws-cal="year"][data-value="${a.viewYear}"]`);
      } else if (a.jump === null) {
        a.jump = 'years';
        a.rangeStart = Math.floor(a.viewYear / 12) * 12;
        renderDatePopover(a, `.ws-cal-jump-btn[data-ws-cal="year"][data-value="${a.viewYear}"]`);
      }
    } else if (action === 'year') {
      a.viewYear = Number(actBtn.dataset.value);
      a.jump = 'months';
      a.monthTabSet = true;
      renderDatePopover(a, `.ws-cal-jump-btn[data-ws-cal="month"][data-value="${a.viewMonth}"]`);
    } else if (action === 'month') {
      a.viewMonth = Number(actBtn.dataset.value);
      a.jump = null;
      a.monthTabSet = false;
      a.focusIso = viewFocusIso(a);
      renderDatePopover(a, '.ws-cal-day[tabindex="0"]');
    } else if (action === 'today') {
      if (!isDateDisabled(a, a.todayIso)) chooseDate(a, a.todayIso);
    } else if (action === 'clear') {
      chooseDate(a, '');
    }
  }

  function onCalendarKey(e, a) {
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopImmediatePropagation();
      closeActive({ restoreFocus: true });
      return;
    }
    const dayBtn = e.target.closest ? e.target.closest('[data-ws-day]') : null;
    if (!dayBtn) return;
    const iso = dayBtn.dataset.wsDay;
    const p = parseIsoDate(iso);
    if (!p) return;
    const key = e.key;
    let next = null;
    if (key === 'ArrowLeft') next = addDaysIso(iso, -1);
    else if (key === 'ArrowRight') next = addDaysIso(iso, 1);
    else if (key === 'ArrowUp') next = addDaysIso(iso, -7);
    else if (key === 'ArrowDown') next = addDaysIso(iso, 7);
    else if (key === 'Home' || key === 'End') {
      const weekday = new Date(p.y, p.m - 1, p.d, 12).getDay();
      next = addDaysIso(iso, key === 'Home' ? -weekday : 6 - weekday);
    } else if (key === 'PageUp' || key === 'PageDown') {
      const dir = key === 'PageDown' ? 1 : -1;
      next = e.shiftKey ? shiftDateIso(iso, 0, dir) : shiftDateIso(iso, dir, 0);
    }
    if (next) {
      e.preventDefault(); e.stopImmediatePropagation();
      focusCalendarDay(a, next);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Custom time picker                                                  */
  /* ------------------------------------------------------------------ */

  function timeMarkup(a) {
    const parts = timeParts(a.h24, a.m);
    const hourBtns = [];
    for (let h = 1; h <= 12; h++) {
      const selected = h === parts.h12;
      hourBtns.push(`<button type="button" class="ws-time-opt${selected ? ' is-selected' : ''}" role="option"
        aria-selected="${selected ? 'true' : 'false'}" tabindex="${selected ? '0' : '-1'}"
        data-ws-time-col="hour" data-ws-time-val="${h}">${pad2(h)}</button>`);
    }
    const minuteBtns = [];
    for (let m = 0; m < 60; m++) {
      const selected = m === parts.minute;
      minuteBtns.push(`<button type="button" class="ws-time-opt${selected ? ' is-selected' : ''}" role="option"
        aria-selected="${selected ? 'true' : 'false'}" tabindex="${selected ? '0' : '-1'}"
        data-ws-time-col="minute" data-ws-time-val="${m}">${pad2(m)}</button>`);
    }
    const periodBtns = ['am', 'pm'].map(pd => {
      const selected = pd === parts.period;
      return `<button type="button" class="ws-time-opt${selected ? ' is-selected' : ''}" role="option"
        aria-selected="${selected ? 'true' : 'false'}" tabindex="${selected ? '0' : '-1'}"
        data-ws-time-col="period" data-ws-time-val="${pd}">${pd === 'am' ? tr('AM') : tr('PM')}</button>`;
    }).join('');

    return `
      <div class="ws-time-cols">
        <div class="ws-time-col" role="listbox" aria-label="${tr('Hour')}">${hourBtns.join('')}</div>
        <div class="ws-time-col" role="listbox" aria-label="${tr('Minute')}">${minuteBtns.join('')}</div>
        <div class="ws-time-col ws-time-period" role="listbox" aria-label="${tr('AM or PM')}">${periodBtns}</div>
      </div>
      <div class="ws-time-foot">
        <span class="ws-time-preview" aria-live="polite">${formatDisplayTime(timeValue(a.h24, a.m))}</span>
        <div class="ws-time-foot-actions">
          <button type="button" class="ws-cal-foot-btn" data-ws-time-act="clear">${tr('Clear')}</button>
          <button type="button" class="ws-cal-foot-btn" data-ws-time-act="now">${tr('Now')}</button>
          <button type="button" class="ws-cal-foot-btn primary" data-ws-time-act="done">${tr('Done')}</button>
        </div>
      </div>
    `;
  }

  function syncTimePopover(a) {
    if (!a || active !== a) return;
    const parts = timeParts(a.h24, a.m);
    const selected = {
      hour: String(parts.h12),
      minute: String(parts.minute),
      period: parts.period
    };
    a.popover.querySelectorAll('.ws-time-opt').forEach(btn => {
      const col = btn.dataset.wsTimeCol;
      const on = btn.dataset.wsTimeVal === selected[col];
      btn.classList.toggle('is-selected', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
      btn.tabIndex = on ? 0 : -1;
    });
    const preview = a.popover.querySelector('.ws-time-preview');
    if (preview) preview.textContent = formatDisplayTime(timeValue(a.h24, a.m));
  }

  function commitTime(a) {
    const nativeEl = a.native;
    const nextVal = timeValue(a.h24, a.m);
    const changed = nativeEl.value !== nextVal;
    if (changed) {
      nativeEl.value = nextVal;
      syncControl(nativeEl);
      dispatchNative(nativeEl);
    }
    if (active === a) {
      if (a.trigger.isConnected) syncTimePopover(a);
      else closeActive();
    }
  }

  function scrollTimeColumns(a) {
    a.popover.querySelectorAll('.ws-time-col').forEach(col => {
      const btn = col.querySelector('.ws-time-opt.is-selected');
      if (!btn) return;
      const top = btn.offsetTop - col.offsetTop;
      col.scrollTop = Math.max(0, top - col.clientHeight / 2 + btn.offsetHeight / 2);
    });
  }

  function openTime(wrapper) {
    const nativeEl = wrapper.querySelector('input[data-ws-enhanced="time"]');
    const trigger = wrapper.querySelector('[data-ws-trigger="time"]');
    if (!nativeEl || !trigger || nativeEl.disabled) return;
    syncControl(nativeEl);

    const parsed = parseTimeValue(nativeEl.value);
    const now = new Date();
    const h24 = parsed ? parsed.h24 : now.getHours();
    const m = parsed ? parsed.m : now.getMinutes();

    const pop = document.createElement('div');
    pop.className = 'ws-popover ws-time-pop';
    pop.id = nextId('ws-time');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-modal', 'false');
    pop.setAttribute('aria-label', tr('Choose time'));
    pop.setAttribute('data-ws-popover', 'time');

    const a = {
      kind: 'time',
      anchor: trigger,
      trigger,
      native: nativeEl,
      popover: pop,
      h24,
      m
    };
    pop.innerHTML = timeMarkup(a);
    const labelledby = trigger.getAttribute('aria-labelledby');
    const ariaLabel = trigger.getAttribute('aria-label');
    if (labelledby) pop.setAttribute('aria-labelledby', labelledby);
    else if (ariaLabel) pop.setAttribute('aria-label', ariaLabel);

    closeActive();
    active = a;
    document.body.appendChild(pop);
    trigger.setAttribute('aria-controls', pop.id);
    trigger.setAttribute('aria-expanded', 'true');
    placePopover(a);
    scrollTimeColumns(a);
    focusQuietly(pop.querySelector('.ws-time-opt.is-selected'));
  }

  function selectTimePart(a, col, value) {
    if (col === 'hour') {
      const parts = timeParts(a.h24, a.m);
      a.h24 = toH24(Number(value), parts.period);
    } else if (col === 'minute') {
      a.m = Number(value);
    } else if (col === 'period') {
      const parts = timeParts(a.h24, a.m);
      a.h24 = toH24(parts.h12, value);
    }
    commitTime(a);
  }

  function onTimeClick(a, target) {
    const opt = target.closest('[data-ws-time-val]');
    if (opt) {
      selectTimePart(a, opt.dataset.wsTimeCol, opt.dataset.wsTimeVal);
      if (active === a) {
        const sel = a.popover.querySelector(`.ws-time-opt[data-ws-time-col="${opt.dataset.wsTimeCol}"].is-selected`);
        if (sel) focusQuietly(sel);
      }
      return;
    }
    const act = target.closest('[data-ws-time-act]');
    if (!act) return;
    const action = act.dataset.wsTimeAct;
    if (action === 'clear') {
      const nativeEl = a.native;
      const trigger = a.trigger;
      const changed = nativeEl.value !== '';
      closeActive();
      if (changed) {
        nativeEl.value = '';
        syncControl(nativeEl);
        dispatchNative(nativeEl);
      }
      if (trigger.isConnected) focusQuietly(trigger);
    } else if (action === 'now') {
      const now = new Date();
      a.h24 = now.getHours();
      a.m = now.getMinutes();
      commitTime(a);
      if (active === a) scrollTimeColumns(a);
    } else if (action === 'done') {
      closeActive({ restoreFocus: true });
    }
  }

  function onTimeKey(e, a) {
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopImmediatePropagation();
      closeActive({ restoreFocus: true });
      return;
    }
    const opt = e.target.closest ? e.target.closest('.ws-time-opt') : null;
    if (!opt) return;
    const col = opt.dataset.wsTimeCol;
    const cols = ['hour', 'minute', 'period'];
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault(); e.stopImmediatePropagation();
      const idx = cols.indexOf(col);
      const nextCol = cols[Math.max(0, Math.min(cols.length - 1, idx + (e.key === 'ArrowRight' ? 1 : -1)))];
      const sel = a.popover.querySelector(`.ws-time-opt[data-ws-time-col="${nextCol}"].is-selected`);
      focusQuietly(sel);
      return;
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault(); e.stopImmediatePropagation();
      let nextVal;
      if (col === 'hour') {
        const cur = timeParts(a.h24, a.m).h12;
        let next = cur + (e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0);
        if (e.key === 'Home') next = 1;
        if (e.key === 'End') next = 12;
        next = ((next - 1 + 12) % 12) + 1;
        nextVal = next;
      } else if (col === 'minute') {
        let next = a.m + (e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0);
        if (e.key === 'Home') next = 0;
        if (e.key === 'End') next = 59;
        next = ((next % 60) + 60) % 60;
        nextVal = next;
      } else {
        const parts = timeParts(a.h24, a.m);
        let next = parts.period;
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Home' || e.key === 'End') next = parts.period === 'am' ? 'pm' : 'am';
        nextVal = next;
      }
      selectTimePart(a, col, nextVal);
      if (active === a) {
        const sel = a.popover.querySelector(`.ws-time-opt[data-ws-time-col="${col}"].is-selected`);
        focusQuietly(sel);
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* Opening & document-level events                                     */
  /* ------------------------------------------------------------------ */

  function openByWrapper(wrapper, opts = {}) {
    if (!wrapper) return;
    if (wrapper.hasAttribute('data-ws-select')) openSelect(wrapper, opts);
    else if (wrapper.hasAttribute('data-ws-date')) openDate(wrapper);
    else if (wrapper.hasAttribute('data-ws-time')) openTime(wrapper);
  }

  function findEnhancedForLabel(label) {
    const id = label.getAttribute('for');
    if (!id) return null;
    const nativeEl = document.getElementById(id);
    if (!nativeEl || !nativeEl.dataset.wsEnhanced) return null;
    return nativeEl.closest(`[data-ws-${nativeEl.dataset.wsEnhanced}]`);
  }

  function onDocumentClick(e) {
    const target = e.target;
    if (!target || !target.closest) return;

    const label = target.closest('label[for]');
    if (label) {
      const wrapper = findEnhancedForLabel(label);
      if (wrapper) {
        e.preventDefault();
        const trig = wrapper.querySelector('[data-ws-trigger]');
        if (active && active.trigger === trig) closeActive({ restoreFocus: true });
        else openByWrapper(wrapper);
        return;
      }
    }

    const trigger = target.closest('[data-ws-trigger]');
    if (trigger) {
      e.preventDefault();
      if (active && active.trigger === trigger) {
        closeActive();
        return;
      }
      const wrapper = trigger.closest('[data-ws-select],[data-ws-date],[data-ws-time]');
      if (wrapper) openByWrapper(wrapper);
      return;
    }

    const pop = target.closest('[data-ws-popover]');
    if (pop && active && active.popover === pop) {
      if (active.kind === 'select') {
        const opt = target.closest('[data-ws-opt]');
        if (opt) chooseSelect(active, Number(opt.dataset.wsOpt));
      } else if (active.kind === 'date') {
        onCalendarClick(active, target);
      } else if (active.kind === 'time') {
        onTimeClick(active, target);
      }
      return;
    }

    if (active) closeActive();
  }

  function onDocumentKeyDownCapture(e) {
    if (active) {
      if (active.kind === 'select') onSelectKey(e, active);
      else if (active.kind === 'date') onCalendarKey(e, active);
      else if (active.kind === 'time') onTimeKey(e, active);
      return;
    }
    const target = e.target;
    if (!target || !target.closest) return;
    const trigger = target.closest('[data-ws-trigger]');
    if (!trigger) return;
    const wrapper = trigger.closest('[data-ws-select],[data-ws-date],[data-ws-time]');
    if (!wrapper) return;
    const key = e.key;
    if (key === 'Enter' || key === ' ' || key === 'Spacebar' || key === 'ArrowDown' || key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      openByWrapper(wrapper, { dir: key === 'ArrowUp' ? 'up' : 'down' });
    }
  }

  function onDocumentFocusIn(e) {
    if (!active) return;
    if (active.kind === 'select') return;
    const target = e.target;
    if (!target) return;
    if (target === active.trigger || target === active.native) return;
    if (active.popover.contains(target)) return;
    closeActive();
  }

  function keepPopoverAligned(e) {
    if (!active) return;
    if (e && e.type === 'scroll' && e.target && e.target.nodeType === 1 && active.popover.contains(e.target)) return;
    placePopover(active);
  }

  document.addEventListener('click', onDocumentClick);
  document.addEventListener('keydown', onDocumentKeyDownCapture, true);
  document.addEventListener('focusin', onDocumentFocusIn);
  window.addEventListener('resize', () => keepPopoverAligned());
  window.addEventListener('scroll', keepPopoverAligned, true);

  /* ------------------------------------------------------------------ */
  /* Public API                                                          */
  /* ------------------------------------------------------------------ */

  function enhanceSelect(nativeEl) {
    if (!nativeEl || nativeEl.dataset.wsEnhanced) return;
    setupControl(nativeEl, 'select');
  }

  function enhanceDateOrTime(nativeEl) {
    if (!nativeEl || nativeEl.dataset.wsEnhanced) return;
    const kind = nativeEl.getAttribute('type') === 'time' ? 'time' : 'date';
    setupControl(nativeEl, kind);
  }

  function enhance(root) {
    const scope = root && root.querySelectorAll ? root : document;
    if (active && active.anchor && !active.anchor.isConnected) closeActive();
    scope.querySelectorAll('select:not([data-ws-enhanced])').forEach(enhanceSelect);
    scope.querySelectorAll('input[type="date"]:not([data-ws-enhanced]), input[type="time"]:not([data-ws-enhanced])').forEach(enhanceDateOrTime);
    if (active && active.anchor && active.anchor.isConnected) placePopover(active);
  }

  W.Widgets = {
    enhance,
    close: closeActive,
    sync: syncControl
  };
})();
