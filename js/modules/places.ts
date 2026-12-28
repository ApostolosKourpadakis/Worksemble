/* Where something takes place: a place with a pin, and links to online meetings. No screen code here, so it can be tested on its own. */
import { tr } from '../i18n/i18n.ts';

export interface Place { id: string; name: string; address: string; lat: number | null; lng: number | null }
export const MAX_LOCATIONS = 50;

const text = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);
function coordinate(value: unknown, limit: number): number | null {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && Math.abs(number) <= limit ? Math.round(number * 1e6) / 1e6 : null;
}

/** A complete place, or null when it says nothing. A pin needs both numbers. */
export function cleanPlace(value: unknown): Place | null {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof Place, unknown>>;
  const [lat, lng] = [coordinate(raw.lat, 90), coordinate(raw.lng, 180)];
  const pinned = lat !== null && lng !== null;
  const place = { id: text(raw.id, 60), name: text(raw.name, 80), address: text(raw.address, 240), lat: pinned ? lat : null, lng: pinned ? lng : null };
  if (!place.name) place.name = place.address.split(',')[0].slice(0, 80) || (pinned ? `${lat}, ${lng}` : '');
  return place.name ? place : null;
}

export const cleanLocations = (list: unknown): Place[] =>
  (Array.isArray(list) ? list : []).map(cleanPlace).filter((place): place is Place => !!place?.id).slice(0, MAX_LOCATIONS);

/** Opens the pin, or else the address, in the person's map app. */
export const mapLink = (place: Place) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.lat !== null ? `${place.lat},${place.lng}` : place.address || place.name)}`;

/** A web address that is safe to open. Throws a message for people when it is not one. */
export function cleanLink(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(raw) && !/^[^/]+:\d+/.test(raw) ? raw : `https://${raw}`);
    if (['https:', 'http:'].includes(url.protocol) && url.hostname.includes('.') && !url.username && url.href.length <= 500) return url.href;
  } catch { /* not an address */ }
  throw new Error(tr('Enter a full web address, for example https://meet.google.com/abc-defg-hij.'));
}

/** A new, hard to guess room on Jitsi Meet, which is free. */
export function newMeetingLink(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return `https://meet.jit.si/Worksemble-${[...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')}`;
}
