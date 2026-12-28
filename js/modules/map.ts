/* The map for choosing a place: OpenStreetMap, which is free and needs no key. It loads only when a map is shown.
 * The search runs only on request (never while typing), as the rules of the free service ask. */
import type { Map as LeafletMap, Marker } from 'leaflet';
import { getLanguage, tr } from '../i18n/i18n.ts';
import type { Place } from './places.ts';

interface ScreenTools { esc(text: unknown): string; icon(name: string, size: number): string }
const ui = () => (window as unknown as { Worksemble: { UI: ScreenTools } }).Worksemble.UI;
const esc = (text: unknown) => ui().esc(text);
const icon = (name: string, size: number) => ui().icon(name, size);

const START: [number, number] = [38.5, 23.8];
const SERVICE = 'https://nominatim.openstreetmap.org';

/** The fields are called address, lat and lng. */
export function placePicker(place: Partial<Place> = {}): string {
  return `
    <div class="place-picker" data-place-picker>
      <div class="row wrap">
        <input class="field grow" data-place-search placeholder="${tr('Search for a street, shop or town')}" aria-label="${tr('Search the map')}" autocomplete="off">
        <button type="button" class="btn secondary" data-place-do="search">${icon('search', 14)} ${tr('Search')}</button>
        <button type="button" class="btn secondary" data-place-do="here">${icon('pin', 14)} ${tr('Where I am')}</button>
      </div>
      <div class="place-results" data-place-results></div>
      <div class="place-map" data-place-map role="application" aria-label="${tr('Map')}"></div>
      <p class="form-hint" data-place-status role="status">${tr('Tap the map to place the pin. You can drag it.')}</p>
      <div class="field-block">
        <label class="field-label" for="place-address">${tr('Address')}</label>
        <input id="place-address" name="address" class="field" maxlength="240" value="${esc(place.address)}" placeholder="${tr('Filled in from the pin')}">
      </div>
      <input type="hidden" name="lat" value="${place.lat ?? ''}"><input type="hidden" name="lng" value="${place.lng ?? ''}">
    </div>`;
}

const part = <T extends HTMLElement>(picker: Element, selector: string) => picker.querySelector(selector) as T;
const say = (picker: Element, message: string) => { part(picker, '[data-place-status]').textContent = message; };
const maps = new WeakMap<Element, { map: LeafletMap; pin(lat: number, lng: number, zoom?: number): void }>();
interface Found { lat: string; lon: string; display_name: string }

async function ask<T>(path: string, query: Record<string, string>): Promise<T> {
  const answer = await fetch(`${SERVICE}/${path}?${new URLSearchParams({ format: 'jsonv2', 'accept-language': getLanguage(), ...query })}`);
  if (!answer.ok) throw new Error(`Map service: ${answer.status}`);
  return await answer.json() as T;
}

let latest = 0;
/** Writes the address of the pin, unless the pin moved again meanwhile. */
async function describe(picker: Element, lat: number, lng: number): Promise<void> {
  const mine = ++latest;
  say(picker, tr('Finding the address…'));
  // The free service accepts one question per second.
  await new Promise(done => setTimeout(done, 700));
  if (mine !== latest || !picker.isConnected) return;
  const found = await ask<Partial<Found>>('reverse', { lat: String(lat), lon: String(lng) }).catch(() => null);
  if (mine !== latest) return;
  if (found?.display_name) part<HTMLInputElement>(picker, '[name=address]').value = found.display_name.slice(0, 240);
  say(picker, found?.display_name ? tr('The pin is placed. You can drag it.') : tr('The pin is placed, but its address was not found. You can type it.'));
}

async function start(picker: Element): Promise<void> {
  const [{ default: L }] = await Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]);
  if (!picker.isConnected || maps.has(picker)) return;
  const field = (name: string) => part<HTMLInputElement>(picker, `[name=${name}]`);
  const map = L.map(part(picker, '[data-place-map]'), { center: START, zoom: 6 });
  map.attributionControl.setPrefix(false);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }).addTo(map);
  let marker: Marker | null = null;
  const pin = (lat: number, lng: number, zoom?: number) => {
    field('lat').value = lat.toFixed(6);
    field('lng').value = lng.toFixed(6);
    if (marker) marker.setLatLng([lat, lng]);
    else {
      marker = L.marker([lat, lng], { draggable: true, icon: L.divIcon({ className: 'place-pin', html: icon('pin', 34), iconSize: [34, 34], iconAnchor: [17, 33] }) }).addTo(map);
      marker.on('dragend', () => {
        const spot = (marker as Marker).getLatLng();
        pin(spot.lat, spot.lng);
        void describe(picker, spot.lat, spot.lng);
      });
    }
    if (zoom) map.setView([lat, lng], zoom);
  };
  map.on('click', ({ latlng }) => {
    const spot = latlng.wrap();
    pin(spot.lat, spot.lng);
    void describe(picker, spot.lat, spot.lng);
  });
  maps.set(picker, { map, pin });
  if (field('lat').value) pin(Number(field('lat').value), Number(field('lng').value), 16);
  // The window around the map may still be growing into place.
  new ResizeObserver(() => map.invalidateSize()).observe(map.getContainer());
}

/** Starts the maps that are on screen. */
export function showMaps(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('[data-place-picker]').forEach(picker => {
    if (picker.closest('[hidden]') || maps.has(picker)) return;
    start(picker).catch(() => say(picker, tr('The map could not be loaded. You can still type the address.')));
  });
}

async function search(picker: Element): Promise<void> {
  const query = part<HTMLInputElement>(picker, '[data-place-search]').value.trim();
  const list = part(picker, '[data-place-results]');
  list.innerHTML = '';
  if (!query) return;
  say(picker, tr('Searching…'));
  const found = await ask<Found[]>('search', { q: query, limit: '5' }).catch(() => null);
  if (!found?.length) {
    say(picker, found ? tr('Nothing was found. Try fewer words, or tap the map.') : tr('The search did not work. Check your connection and try again.'));
    return;
  }
  const take = (hit: Found) => {
    latest += 1;
    list.innerHTML = '';
    part<HTMLInputElement>(picker, '[name=address]').value = hit.display_name.slice(0, 240);
    const [lat, lng] = [Number(hit.lat), Number(hit.lon)];
    part<HTMLInputElement>(picker, '[name=lat]').value = lat.toFixed(6);
    part<HTMLInputElement>(picker, '[name=lng]').value = lng.toFixed(6);
    maps.get(picker)?.pin(lat, lng, 16);
    say(picker, tr('The pin is placed. You can drag it.'));
  };
  if (found.length === 1) { take(found[0]); return; }
  say(picker, tr('Choose the right one:'));
  list.innerHTML = found.map((hit, i) => `<button type="button" class="ws-option" data-hit="${i}">${icon('pin', 14)}<span class="ws-option-label">${esc(hit.display_name)}</span></button>`).join('');
  list.querySelectorAll<HTMLElement>('[data-hit]').forEach(button => button.addEventListener('click', () => take(found[Number(button.dataset.hit)])));
}

function here(picker: Element): void {
  if (!navigator.geolocation) { say(picker, tr('This device does not share its position.')); return; }
  say(picker, tr('Finding your position…'));
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    maps.get(picker)?.pin(coords.latitude, coords.longitude, 17);
    void describe(picker, coords.latitude, coords.longitude);
  }, () => say(picker, tr('Your position is not available. Allow it in the browser, or tap the map.')), { enableHighAccuracy: true, timeout: 10000 });
}

document.addEventListener('click', e => {
  const button = (e.target as Element).closest?.<HTMLElement>('[data-place-do]');
  const picker = button?.closest('[data-place-picker]');
  if (!button || !picker) return;
  if (button.dataset.placeDo === 'here') here(picker);
  else void search(picker);
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !(e.target as Element).matches?.('[data-place-search]')) return;
  e.preventDefault();
  void search((e.target as Element).closest('[data-place-picker]') as Element);
});
