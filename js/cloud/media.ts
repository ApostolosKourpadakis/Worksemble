/* Training images and videos.
 * Files go straight from the browser to Cloudinary after supabase/functions/media approves them.
 * A block stores only a reference (`media`); viewing links are requested when a training is opened.
 */
// @ts-expect-error -- plain JavaScript module without type declarations
import { firebase } from './firebase.js';
import { tr, trv } from '../i18n/i18n.ts';

export interface MediaRef { publicId: string; format: string; name: string; bytes: number }
interface Block { id: string; type: string; title?: string; body?: string; media?: MediaRef }

const API = String((import.meta as unknown as { env: Record<string, string> }).env.VITE_MEDIA_API_URL || '');
const MB = 1024 * 1024;
const RETRY_MS = 15000;

/** Keep in step with MAX_BYTES in supabase/functions/media/core.ts, which enforces it. */
const FORMATS: Record<string, { format: string; kind: string; maxMb: number }> = {
  'image/jpeg': { format: 'jpg', kind: 'image', maxMb: 10 },
  'image/png': { format: 'png', kind: 'image', maxMb: 10 },
  'image/webp': { format: 'webp', kind: 'image', maxMb: 10 },
  'image/gif': { format: 'gif', kind: 'image', maxMb: 10 },
  'video/mp4': { format: 'mp4', kind: 'video', maxMb: 100 },
  'video/webm': { format: 'webm', kind: 'video', maxMb: 100 },
  'video/quicktime': { format: 'mov', kind: 'video', maxMb: 40 }
};
const HINTS: Record<string, string> = {
  image: tr('JPG, PNG, WebP or GIF, up to 10 MB'),
  video: tr('MP4 or WebM up to 100 MB, MOV up to 40 MB')
};

const links = new Map<string, string>();
const failures = new Map<string, { message: string; at: number }>();
const pending = new Set<string>();
const uploads = new Map<string, { percent: number; error: string; xhr?: XMLHttpRequest }>();
let shown = new Map<string, HTMLElement>();
let session = 0;

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const isVideo = (format: string) => ['mp4', 'webm', 'mov'].includes(format);

export const canUpload = (type: string) => Boolean(API) && type in HINTS;
export const uploadsRunning = () => [...uploads.values()].some(u => !u.error);

async function callApi<T>(body: Record<string, unknown>): Promise<T> {
  const user = (firebase.auth as unknown as { currentUser: { getIdToken(): Promise<string> } | null } | null)?.currentUser;
  if (!API || !user) throw new Error(tr('Media is only available in a signed-in workspace.'));
  let res: Response;
  try {
    res = await fetch(API, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  } catch {
    throw new Error(tr('The media service cannot be reached. Check your connection and try again.'));
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data.error && tr(data.error)) || tr('The media service is not available right now.'));
  return data as T;
}

/* ------------------------------ viewing ------------------------------ */

export function mediaSlot(block: Block, trainingId = ''): string {
  if (!block.media) return '';
  const { publicId, format } = block.media;
  return `<div class="media-slot" data-media="${esc(publicId)}" data-format="${esc(format)}" data-training="${esc(trainingId)}" data-label="${esc(block.title)}"></div>`;
}

function createPlayer(slot: HTMLElement, url: string): HTMLElement {
  const label = slot.dataset.label || '';
  const el = document.createElement(isVideo(slot.dataset.format || '') ? 'video' : 'img');
  if (el instanceof HTMLVideoElement) {
    el.controls = true;
    el.preload = 'metadata';
    el.playsInline = true;
    el.setAttribute('aria-label', label);
  } else {
    el.loading = 'lazy';
    el.alt = label;
  }
  el.addEventListener('error', () => {
    const id = slot.dataset.media || '';
    const message = tr('This file could not be opened on this device.');
    links.delete(id);
    failures.set(id, { message, at: Date.now() });
    if (el.parentElement) el.parentElement.textContent = message;
  });
  el.src = url;
  return el;
}

/** Fills the slots after each render. Players are reused so that a re-render does not restart a video. */
export function hydrateMedia(root: ParentNode, orgId: string): void {
  const next = new Map<string, HTMLElement>();
  const wanted = new Map<string, Map<string, string>>();
  root.querySelectorAll<HTMLElement>('[data-media]').forEach(slot => {
    const id = slot.dataset.media || '';
    const url = links.get(id);
    if (url) {
      let key = id;
      while (next.has(key)) key += '+'; // the same file can appear in more than one block
      const player = shown.get(key) || createPlayer(slot, url);
      next.set(key, player);
      if (player.parentElement !== slot) slot.replaceChildren(player);
      return;
    }
    const failure = failures.get(id);
    if (failure && Date.now() - failure.at < RETRY_MS) {
      slot.textContent = failure.message;
      return;
    }
    slot.textContent = tr('Loading…');
    if (pending.has(id)) return;
    const training = slot.dataset.training || '';
    if (!wanted.has(training)) wanted.set(training, new Map());
    wanted.get(training)!.set(id, slot.dataset.format || '');
  });
  shown = next;
  wanted.forEach((files, trainingId) => void loadLinks(orgId, trainingId, files));
}

async function loadLinks(orgId: string, trainingId: string, files: Map<string, string>) {
  const started = session;
  const ids = [...files.keys()];
  ids.forEach(id => pending.add(id));
  let urls: Record<string, string> = {};
  let message = tr('This file is not available.');
  try {
    const items = ids.map(publicId => ({ publicId, format: files.get(publicId) }));
    ({ urls } = await callApi<{ urls: Record<string, string> }>({ action: 'view', orgId, trainingId, items }));
  } catch (err) {
    message = (err as Error).message;
  }
  if (started !== session) return;
  ids.forEach(id => {
    pending.delete(id);
    if (urls[id]) links.set(id, urls[id]);
    else failures.set(id, { message, at: Date.now() });
  });
  hydrateMedia(document, orgId);
}

/** Forgets everything from the previous account. */
export function resetMedia(): void {
  session += 1;
  uploads.forEach(u => u.xhr?.abort());
  [links, failures, pending, uploads, shown].forEach(store => store.clear());
}

/* ----------------------------- uploading ----------------------------- */

export function uploader(block: Block): string {
  if (!canUpload(block.type)) return '';
  const upload = uploads.get(block.id);
  const running = upload && !upload.error;
  const accept = Object.keys(FORMATS).filter(mime => FORMATS[mime].kind === block.type).join(',');
  const status = running ? `Uploading… ${upload.percent}%` : upload?.error || (block.media ? block.media.name : HINTS[block.type]);
  return `
    <div class="media-upload" data-uploader="${esc(block.id)}">
      ${mediaSlot(block)}
      <div class="row wrap">
        <label class="btn secondary sm ${running ? 'is-busy' : ''}">
          ${block.media ? tr('Replace') : tr('Upload')} ${trv(block.type)}
          <input type="file" accept="${accept}" data-media-upload="${esc(block.id)}" ${running ? 'disabled' : ''}>
        </label>
        ${block.media && !running ? `<button type="button" class="btn secondary sm" data-action="builder-remove-media" data-id="${esc(block.id)}">${tr('Remove')}</button>` : ''}
        <span class="media-status ${upload?.error ? 'is-error' : ''}" role="status">${esc(status)}</span>
      </div>
    </div>`;
}

/** Redraws one uploader in place, so text being typed elsewhere in the builder is left alone. */
export function refreshUploader(block: Block, orgId: string): void {
  const el = document.querySelector(`[data-uploader="${CSS.escape(block.id)}"]`);
  if (!el) return;
  el.outerHTML = uploader(block);
  hydrateMedia(document, orgId);
}

function sendFile(url: string, fields: Record<string, string>, file: File, upload: { percent: number; xhr?: XMLHttpRequest }, onProgress: () => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    upload.xhr = xhr;
    const form = new FormData();
    Object.entries(fields).forEach(([key, value]) => form.append(key, value));
    form.append('file', file);
    xhr.upload.onprogress = e => {
      if (!e.lengthComputable) return;
      upload.percent = Math.round((e.loaded / e.total) * 100);
      onProgress();
    };
    xhr.onload = () => {
      if (xhr.status === 200) return resolve();
      console.error('[Worksemble] Upload refused:', xhr.status, xhr.responseText.slice(0, 300));
      reject(new Error(tr('The upload was refused. Check that the file opens correctly, then try again.')));
    };
    xhr.onerror = () => reject(new Error(tr('The upload was interrupted. Check your connection and try again.')));
    xhr.open('POST', url);
    xhr.send(form);
  });
}

/** Uploads a file for a block. Resolves to its reference, or null if it failed (the uploader shows why). */
export async function uploadMedia(block: Block, file: File, orgId: string): Promise<MediaRef | null> {
  const started = session;
  const upload: { percent: number; error: string; xhr?: XMLHttpRequest } = { percent: 0, error: '' };
  uploads.set(block.id, upload);
  try {
    const type = FORMATS[file.type];
    if (!type || type.kind !== block.type) throw new Error(tr('Choose a different file: {0}.', HINTS[block.type]));
    if (file.size > type.maxMb * MB) throw new Error(tr('This file is {0} MB. The limit is {1} MB.', Math.ceil(file.size / MB), type.maxMb));
    refreshUploader(block, orgId);
    const approved = await callApi<{ url: string; fields: Record<string, string> }>({ action: 'upload', orgId, format: type.format, bytes: file.size });
    if (started !== session) return null;
    await sendFile(approved.url, approved.fields, file, upload, () => {
      const status = document.querySelector(`[data-uploader="${CSS.escape(block.id)}"] .media-status`);
      if (status) status.textContent = tr('Uploading… {0}%', upload.percent);
    });
    uploads.delete(block.id);
    return { publicId: approved.fields.public_id, format: type.format, name: file.name.slice(0, 120), bytes: file.size };
  } catch (err) {
    if (started !== session) return null;
    upload.error = (err as Error).message;
    refreshUploader(block, orgId);
    return null;
  }
}
