/* Events: the form for a new or existing one, where it takes place, its colour, and the saved locations. */
import { tr } from '../i18n/i18n.ts';
import { placePicker, showMaps } from './map.ts';
import { MAX_LOCATIONS, cleanLink, cleanPlace, mapLink } from './places.ts';
import type { Place } from './places.ts';

export interface OrgEvent {
  id: string; title: string; type: string; date: string; start: string; end: string; description: string; recurrence: string;
  location: string; place: Place | null; link: string; color: string;
  participants: string[]; audienceGroupIds: string[]; audienceDepartmentIds: string[];
}
interface State {
  role: string;
  cloudMode?: boolean;
  organization: { departments: string[]; locations?: Place[] };
  employees: { id: string; name: string; department: string }[];
  groups?: { id: string; name: string; memberEmployeeIds?: string[] }[];
  cloud?: { membership?: { role: string } };
}
interface App {
  UI: { esc(text: unknown): string; icon(name: string, size: number): string };
  Store: { shiftDate(days: number): string };
  Schedule: { EVENT_TYPES: { key: string; label: string }[]; EVENT_META: Record<string, { label: string; tone: string }> };
}
const app = () => (window as unknown as { Worksemble: App }).Worksemble;
const esc = (text: unknown) => app().UI.esc(text);
const icon = (name: string, size: number) => app().UI.icon(name, size);
type Shell = (title: string, subtitle: string, html: string, large?: boolean) => string;

/** The colours themselves are in css/modules.css (`.tone-…`). */
export const EVENT_COLORS = [
  { id: 'blue', label: tr('Blue') }, { id: 'teal', label: tr('Teal') }, { id: 'green', label: tr('Green') }, { id: 'yellow', label: tr('Yellow') },
  { id: 'orange', label: tr('Orange') }, { id: 'red', label: tr('Red') }, { id: 'pink', label: tr('Pink') }, { id: 'violet', label: tr('Purple') }, { id: 'gray', label: tr('Gray') }
];
export const cleanColor = (color: unknown) => (EVENT_COLORS.some(({ id }) => id === color) ? color as string : '');
/** An event without a colour of its own takes the one of its type. */
export const eventTone = (ev: OrgEvent) => `tone-${cleanColor(ev.color) || app().Schedule.EVENT_META[ev.type]?.tone || 'blue'}`;

const isAdmin = (state: State) => state.role !== 'employee' && (!state.cloudMode || ['owner', 'admin'].includes(state.cloud?.membership?.role || ''));

/** Where an event takes place, in a few words. */
export const whereText = (ev: OrgEvent) => ev.location || (ev.link ? tr('Online') : tr('No location'));

/** The place and the link of an event, ready to open. */
export function whereDetails(ev: OrgEvent): string {
  if (!ev.location && !ev.link) return '';
  const { place } = ev;
  return `
    <div class="event-where">
      ${ev.location ? `
        <div class="row">
          ${icon('pin', 18)}
          <div class="row-meta grow"><strong>${esc(ev.location)}</strong>${place?.address && place.address !== ev.location ? `<small>${esc(place.address)}</small>` : ''}</div>
          ${place && (place.lat !== null || place.address) ? `<a class="btn sm secondary" href="${esc(mapLink(place))}" target="_blank" rel="noopener">${tr('Open map')}</a>` : ''}
        </div>` : ''}
      ${ev.link ? `
        <div class="row">
          ${icon('link', 18)}
          <div class="row-meta grow"><strong>${tr('Online')}</strong><small>${esc(ev.link.replace(/^https?:\/\//, ''))}</small></div>
          <button type="button" class="btn sm secondary" data-action="copy-text" data-text="${esc(ev.link)}">${icon('copy', 13)} ${tr('Copy link')}</button>
          <a class="btn sm" href="${esc(ev.link)}" target="_blank" rel="noopener">${tr('Join')}</a>
        </div>` : ''}
    </div>`;
}

const block = (label: string, control: string) => `<div class="field-block"><label class="field-label">${label}</label>${control}</div>`;
const checklist = (name: string, items: { value: string; label: string; on: boolean }[], empty: string) => `
  <div class="event-people">
    ${items.map(item => `<label class="checklist-item"><input type="checkbox" name="${name}" value="${esc(item.value)}" ${item.on ? 'checked' : ''}><span>${esc(item.label)}</span></label>`).join('')
      || `<span class="form-hint">${empty}</span>`}
  </div>`;

/** The form for a new event, or for `ev`. */
export function eventForm(state: State, shell: Shell, ev: OrgEvent | null): string {
  const saved = state.organization.locations || [];
  const known = saved.find(place => place.id === ev?.place?.id);
  const other = !!ev?.location && !known;
  const input = (name: string, value: string, attrs = '') => `<input name="${name}" class="field" value="${esc(value)}" ${attrs}>`;
  const recurrences = ['One-time', 'Weekly', 'Bi-weekly', 'Monthly'];
  const recurrenceNames = [tr('One-time'), tr('Weekly'), tr('Bi-weekly'), tr('Monthly')];
  const types = app().Schedule.EVENT_TYPES;
  const typeList = ev && !types.some(type => type.key === ev.type) ? [{ key: ev.type, label: app().Schedule.EVENT_META[ev.type]?.label || ev.type }, ...types] : types;
  return shell(
    ev ? tr('Edit event') : tr('Create Organizational Event'),
    tr('Visible immediately on Calendar and in participants’ Employee schedules.'), `
    <form id="event-form" data-id="${esc(ev?.id)}">
      ${block(tr('Event Title'), input('title', ev?.title || '', `required maxlength="140" placeholder="${tr('e.g., Monthly Quality Review')}"`))}
      <div class="field-row">
        ${block(tr('Event Type'), `<select name="type" class="field">${typeList.map(type => `<option value="${esc(type.key)}" ${type.key === ev?.type ? 'selected' : ''}>${esc(type.label)}</option>`).join('')}</select>`)}
        ${block(tr('Recurrence'), `<select name="recurrence" class="field">${recurrences.map((value, i) => `<option value="${value}" ${value === ev?.recurrence ? 'selected' : ''}>${recurrenceNames[i]}</option>`).join('')}</select>`)}
      </div>
      <div class="field-block" role="radiogroup" aria-label="${tr('Color')}">
        <span class="field-label">${tr('Color')}</span>
        <div class="event-colors">
          <label title="${tr('Same as the event type')}"><input type="radio" name="color" value="" ${cleanColor(ev?.color) ? '' : 'checked'}><span class="is-auto">${tr('Auto')}</span></label>
          ${EVENT_COLORS.map(({ id, label }) => `<label class="tone-${id}" title="${label}"><input type="radio" name="color" value="${id}" aria-label="${label}" ${ev?.color === id ? 'checked' : ''}><span>${icon('check', 14)}</span></label>`).join('')}
        </div>
      </div>
      <div class="field-row event-times">
        ${block(tr('Date'), input('date', ev?.date || app().Store.shiftDate(1), 'type="date" required'))}
        ${block(tr('Start Time'), input('start', ev?.start || '10:00', 'type="time" required'))}
        ${block(tr('End Time'), input('end', ev?.end || '11:00', 'type="time" required'))}
      </div>
      ${block(tr('Location'), `
        <select name="placeId" class="field" data-event-place>
          <option value="">${tr('No location')}</option>
          ${saved.map(place => `<option value="${esc(place.id)}" ${place === known ? 'selected' : ''}>${esc(place.name)}</option>`).join('')}
          <option value="other" ${other ? 'selected' : ''}>${tr('Another place: choose on the map…')}</option>
        </select>`)}
      <div class="event-place" data-other-place ${other ? '' : 'hidden'}>
        ${block(tr('Name of the place'), input('placeName', other ? ev?.location || '' : '', `maxlength="80" placeholder="${tr('e.g., Store 1')}"`))}
        ${placePicker(other ? ev?.place || {} : {})}
        ${isAdmin(state) && saved.length < MAX_LOCATIONS ? `<label class="if-once"><input type="checkbox" name="savePlace"> <span>${tr('Keep it in the saved locations for next time')}</span></label>` : ''}
      </div>
      <div class="field-block">
        <label class="field-label" for="event-link">${tr('Online link')}</label>
        <div class="row">
          <input id="event-link" name="link" class="field grow" inputmode="url" maxlength="500" value="${esc(ev?.link)}" placeholder="${tr('Paste a link, or create one')}" autocomplete="off">
          <button type="button" class="btn secondary" data-action="create-meeting-link">${icon('plus', 14)} ${tr('Create link')}</button>
        </div>
        <p class="form-hint">${tr('“Create link” makes a free video room on Jitsi Meet. Whoever opens it first signs in there. Everyone sees the link in the event.')}</p>
      </div>
      ${block(tr('Description'), `<textarea name="description" class="field" maxlength="2000" style="min-height:68px" placeholder="${tr('Agenda or preparation notes...')}">${esc(ev?.description)}</textarea>`)}
      ${block(tr('Assign Participants'), checklist('participants', state.employees.map(emp => ({ value: emp.id, label: `${emp.name} (${emp.department})`, on: !ev || ev.participants.includes(emp.id) })), ''))}
      <div class="field-row">
        ${block(tr('Or address a Group'), checklist('audienceGroupIds', (state.groups || []).map(group => ({ value: group.id, label: `${group.name} (${(group.memberEmployeeIds || []).length})`, on: !!ev?.audienceGroupIds.includes(group.id) })), tr('No groups yet.')))}
        ${block(tr('Or address a Department'), checklist('audienceDepartmentIds', state.organization.departments.map(name => ({ value: name, label: name, on: !!ev?.audienceDepartmentIds.includes(name) })), ''))}
      </div>
      <p class="access-note is-error" data-form-error role="alert" hidden></p>
      <div class="modal-foot">
        <button type="button" class="btn secondary" data-action="close-modal">${tr('Cancel')}</button>
        <button type="submit" class="btn">${icon('check', 14)} ${tr('Save Event')}</button>
      </div>
    </form>`, true);
}

export type EventInput = Omit<OrgEvent, 'id'>;

/** Reads the form. Throws a message for people when something is not right. `keep` asks to save the place for next time. */
export function readEvent(state: State, form: HTMLFormElement): { input: EventInput; keep: boolean } {
  const data = new FormData(form);
  const value = (name: string) => String(data.get(name) || '').trim();
  const list = (name: string) => data.getAll(name).map(String);
  if (!value('title')) throw new Error(tr('Event title is required.'));
  if (!(value('end') > value('start'))) throw new Error(tr('End time must be later than the start time.'));
  let place: Place | null = null;
  if (value('placeId') === 'other') {
    place = cleanPlace({ id: '', name: value('placeName'), address: value('address'), lat: value('lat'), lng: value('lng') });
    if (!place) throw new Error(tr('Place the pin on the map, or write the name of the place.'));
  } else place = (state.organization.locations || []).find(saved => saved.id === value('placeId')) || null;
  const audience = { audienceGroupIds: list('audienceGroupIds'), audienceDepartmentIds: list('audienceDepartmentIds') };
  const participants = list('participants');
  if (!participants.length && !audience.audienceGroupIds.length && !audience.audienceDepartmentIds.length && state.employees.length) {
    throw new Error(tr('Choose at least one participant, group or department.'));
  }
  return {
    keep: data.has('savePlace') && value('placeId') === 'other',
    input: {
      title: value('title'), type: value('type'), recurrence: value('recurrence'), date: value('date'), start: value('start'), end: value('end'),
      description: value('description'), color: cleanColor(value('color')), location: place?.name || '', place, link: cleanLink(value('link')), participants, ...audience
    }
  };
}

/* ------------------------------ saved locations ------------------------------ */

export function locationsCard(state: State): string {
  const saved = state.organization.locations || [];
  const manage = isAdmin(state);
  return `
    <section class="card" id="saved-locations">
      <div class="card-head">
        <div><h3>${tr('Locations')}</h3><p>${tr('Your stores, offices and other places. They are offered when someone creates an event.')}</p></div>
        ${manage && saved.length < MAX_LOCATIONS ? `<button type="button" class="btn sm" data-action="open-location">${icon('plus', 14)} ${tr('Add location')}</button>` : ''}
      </div>
      ${saved.map(place => `
        <div class="list-row">
          <div class="row">${icon('pin', 16)}<div class="row-meta"><strong>${esc(place.name)}</strong><small>${esc(place.address)}</small></div></div>
          <div class="row">
            <a class="btn sm ghost" href="${esc(mapLink(place))}" target="_blank" rel="noopener">${tr('Open map')}</a>
            ${manage ? `
              <button type="button" class="icon-btn" data-action="open-location" data-id="${esc(place.id)}" title="${tr('Edit')}" aria-label="${tr('Edit {0}', esc(place.name))}">${icon('edit', 14)}</button>
              <button type="button" class="icon-btn" data-action="delete-location" data-id="${esc(place.id)}" title="${tr('Delete')}" aria-label="${tr('Delete {0}', esc(place.name))}">${icon('trash', 14)}</button>` : ''}
          </div>
        </div>`).join('') || `<p class="form-hint">${tr('No saved locations yet.')}</p>`}
    </section>`;
}

export function locationModal(state: State, shell: Shell, id = ''): string {
  if (!isAdmin(state)) return '';
  const place = (state.organization.locations || []).find(saved => saved.id === id);
  return shell(place ? tr('Edit location') : tr('Add location'), tr('Give it a short name and place the pin.'), `
    <form id="location-form" data-id="${esc(place?.id)}">
      ${block(tr('Name of the place'), `<input name="placeName" class="field" required maxlength="80" value="${esc(place?.name)}" placeholder="${tr('e.g., Store 1')}">`)}
      ${placePicker(place)}
      <p class="access-note is-error" data-form-error role="alert" hidden></p>
      <div class="modal-foot">
        <button type="button" class="btn secondary" data-action="close-modal">${tr('Cancel')}</button>
        <button type="submit" class="btn">${icon('check', 14)} ${tr('Save location')}</button>
      </div>
    </form>`);
}

export function readLocation(form: HTMLFormElement): Omit<Place, 'id'> {
  const data = new FormData(form);
  const place = cleanPlace({ name: data.get('placeName'), address: data.get('address'), lat: data.get('lat'), lng: data.get('lng') });
  if (!String(data.get('placeName') || '').trim() || !place) throw new Error(tr('Give the location a name.'));
  if (place.lat === null && !place.address) throw new Error(tr('Place the pin on the map, or type the address.'));
  return place;
}

/** Shows the map when "another place" is chosen. */
document.addEventListener('change', e => {
  const select = e.target as HTMLSelectElement;
  if (!select.matches?.('[data-event-place]')) return;
  const box = select.form?.querySelector<HTMLElement>('[data-other-place]');
  if (!box) return;
  box.hidden = select.value !== 'other';
  if (!box.hidden) showMaps(box);
});
