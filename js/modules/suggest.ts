/* A list that opens under a text field: choices for a field (skills, degrees), and people after an "@". */
import { tr, trv } from '../i18n/i18n.ts';
import { plainText } from './exercise-logic.ts';
import { typedMention } from './mentions.ts';
import type { Person } from './mentions.ts';

interface ScreenTools { esc(text: unknown): string; icon(name: string, size: number): string }
interface App { UI: ScreenTools; Store: { getState(): { employees?: Person[] } } }
const app = () => (window as unknown as { Worksemble: App }).Worksemble;
const esc = (text: unknown) => app().UI.esc(text);
type Field = HTMLInputElement | HTMLTextAreaElement;
interface Row { html: string; pick(): void; selected?: boolean }

const people = () => (app().Store.getState().employees || []).filter(person => person.status !== 'Inactive');

/* ------------------------------ the list ------------------------------ */

let open: { field: Field; box: HTMLElement; rows: Row[]; active: number } | null = null;

function close(): void {
  open?.box.remove();
  open?.field.removeAttribute('aria-activedescendant');
  open?.field.setAttribute('aria-expanded', 'false');
  open = null;
}

function place(): void {
  if (!open) return;
  if (!open.field.isConnected) { close(); return; }
  const { field, box } = open;
  const spot = field.getBoundingClientRect();
  // The page may still be scrolling to the field.
  box.style.visibility = spot.bottom < 0 || spot.top > innerHeight ? 'hidden' : '';
  const width = Math.min(Math.max(spot.width, 220), innerWidth - 16);
  const below = innerHeight - spot.bottom - 14;
  const above = spot.top - 14;
  const up = below < 180 && above > below;
  box.style.width = `${width}px`;
  box.style.maxHeight = `${Math.min(300, up ? above : below)}px`;
  box.style.left = `${Math.max(8, Math.min(spot.left, innerWidth - width - 8))}px`;
  box.style.top = up ? `${spot.top - 6 - box.offsetHeight}px` : `${spot.bottom + 6}px`;
}

function activate(index: number): void {
  if (!open) return;
  open.active = index;
  [...open.box.children].forEach((row, i) => row.classList.toggle('is-active', i === index));
  const row = open.box.children[index] as HTMLElement | undefined;
  if (!row) { open.field.removeAttribute('aria-activedescendant'); return; }
  open.field.setAttribute('aria-activedescendant', row.id);
  row.scrollIntoView({ block: 'nearest' });
}

function show(field: Field, rows: Row[], active: number): void {
  close();
  if (!rows.length) return;
  const box = document.createElement('div');
  box.className = 'ws-popover ws-select-menu suggest-list';
  box.id = 'suggest-list';
  box.setAttribute('role', 'listbox');
  box.innerHTML = rows.map((row, i) => `
    <button type="button" tabindex="-1" class="ws-option ${row.selected ? 'is-selected' : ''}" role="option" id="suggest-${i}" data-row="${i}" aria-selected="${!!row.selected}">
      <span class="ws-option-label">${row.html}</span><span class="ws-option-check">${row.selected ? app().UI.icon('check', 14) : ''}</span>
    </button>`).join('');
  // Keeps the cursor in the field while a row is pressed.
  box.addEventListener('mousedown', e => e.preventDefault());
  box.addEventListener('click', e => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-row]');
    if (row) choose(Number(row.dataset.row));
  });
  document.body.append(box);
  open = { field, box, rows, active };
  field.setAttribute('aria-controls', box.id);
  field.setAttribute('aria-expanded', 'true');
  place();
  activate(active);
}

function choose(index: number): void {
  const row = open?.rows[index];
  close();
  row?.pick();
}

const changed = (field: HTMLElement) => ['input', 'change'].forEach(type => field.dispatchEvent(new Event(type, { bubbles: true })));

/* ------------------------------ choices for a field ------------------------------ */

const lists: Record<string, () => string[]> = {};
export const provideChoices = (name: string, choices: () => string[]) => { lists[name] = choices; };

/** A field with a list of choices that also takes anything someone types. `attrs` go on the field that holds the saved value. */
export function choiceField({ id, list, value, attrs, placeholder, max = 120 }: { id: string; list: string; value: string; attrs: string; placeholder: string; max?: number }): string {
  return `
    <div class="suggest">
      <input id="${id}" class="field" data-choices="${list}" value="${esc(trv(value))}" maxlength="${max}" placeholder="${esc(placeholder)}" role="combobox" aria-expanded="false" aria-autocomplete="list" autocomplete="off">
      <span class="suggest-arrow">${app().UI.icon('chevronDown', 15)}</span>
      <input type="hidden" ${attrs} value="${esc(value)}">
    </div>`;
}

/** The saved value of a typed text: a choice typed in Greek is still that choice. */
const savedValue = (list: string, typed: string) => lists[list]().find(choice => plainText(trv(choice)) === plainText(typed) || plainText(choice) === plainText(typed)) ?? typed.trim();

function keepValue(field: HTMLInputElement): void {
  const saved = field.parentElement?.querySelector<HTMLInputElement>('input[type=hidden]');
  if (!saved) return;
  saved.value = field.value.trim() ? savedValue(field.dataset.choices as string, field.value) : '';
  changed(saved);
}

/** `all`: the field was just opened, so everything is offered and not only what matches. */
function showChoices(field: HTMLInputElement, all: boolean): void {
  const typed = field.value.trim();
  const choices = lists[field.dataset.choices as string]();
  const current = savedValue(field.dataset.choices as string, typed);
  const matching = all || !typed ? choices : choices.filter(choice => plainText(trv(choice)).includes(plainText(typed)) || plainText(choice).includes(plainText(typed)));
  const rows: Row[] = matching.map(choice => ({
    html: esc(trv(choice)), selected: choice === current,
    pick() { field.value = String(trv(choice)); keepValue(field); }
  }));
  if (typed && !choices.includes(current)) {
    rows.unshift({ html: tr('Use “{0}”', `<strong>${esc(typed)}</strong>`), selected: all, pick() { keepValue(field); } });
  } else if (all || !typed) {
    rows.push({ html: `${app().UI.icon('edit', 13)} ${tr('Custom: write your own…')}`, pick() { field.value = ''; keepValue(field); field.focus(); } });
  }
  show(field, rows, Math.max(all ? rows.findIndex(row => row.selected) : 0, all ? -1 : 0));
}

/* ------------------------------ mentions ------------------------------ */

/** Mentions work in every longer text, in the chat, and in the texts of a block. */
const takesMentions = (el: Element): el is Field =>
  el.matches('textarea:not([data-no-mentions]):not([data-block-field=answersText]), input[data-mentions], input[data-block-idx]:not([data-block-field=section])');

function showPeople(field: Field): void {
  const typing = typedMention(field.value, field.selectionStart ?? 0);
  const query = plainText(typing?.query);
  // Any word of the name can be typed: "@Lee" finds Ann Lee.
  const found = typing && people().filter(person => ` ${plainText(person.name)}`.includes(` ${query}`));
  // A name that is already complete needs no list, so Enter sends the message.
  if (!typing || !found?.length || typing.query.startsWith(' ') || found.every(person => plainText(person.name) === query)) {
    if (open?.field === field) close();
    return;
  }
  show(field, found.slice(0, 8).map(person => ({
    html: `<strong>@${esc(person.name)}</strong>`,
    pick() {
      const caret = field.selectionStart ?? field.value.length;
      const text = `@${person.name} `;
      field.setRangeText(text, typing.from, caret, 'end');
      changed(field);
      field.focus();
    }
  })), 0);
}

/* ------------------------------ events ------------------------------ */

const choiceOf = (target: EventTarget | null) => (target instanceof HTMLInputElement && target.dataset.choices ? target : null);

document.addEventListener('input', e => {
  const field = choiceOf(e.target);
  if (field) { keepValue(field); showChoices(field, false); }
  else if (e.isTrusted && e.target instanceof Element && takesMentions(e.target)) showPeople(e.target);
});
document.addEventListener('click', e => {
  const field = choiceOf(e.target) || (e.target as Element).closest?.('.suggest')?.querySelector<HTMLInputElement>('[data-choices]');
  if (field) {
    if (open?.field === field) return;
    field.focus();
    showChoices(field, true);
  } else if (open && !open.box.contains(e.target as Node)) close();
});
document.addEventListener('focusout', () => setTimeout(() => { if (open && document.activeElement !== open.field) close(); }));
addEventListener('resize', place);
document.addEventListener('scroll', e => { if (open && e.target !== open.box) place(); }, true);

// Runs before the app's own keys, so that Enter does not send the form and Escape does not close the window behind the list.
document.addEventListener('keydown', e => {
  const field = choiceOf(e.target);
  if (!open) {
    if (field && ['ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); showChoices(field, true); }
    return;
  }
  if (e.target !== open.field) return;
  const count = open.rows.length;
  const move: Record<string, number> = { ArrowDown: open.active + 1, ArrowUp: open.active < 0 ? count - 1 : open.active - 1 };
  if (e.key in move) activate((move[e.key] + count) % count);
  else if (e.key === 'Escape') close();
  else if (e.key === 'Enter' && open.active >= 0) choose(open.active);
  else if (e.key === 'Tab') { close(); return; }
  else return;
  e.preventDefault();
  e.stopPropagation();
}, true);
