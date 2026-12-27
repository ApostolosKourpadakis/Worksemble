/* Approves training uploads and hands out viewing links.
 *
 * The caller's Firebase login is verified first. Their role and the training are then read from
 * Firestore with the caller's own token, so the Firestore security rules decide what they can see
 * and this function needs no Firebase admin key. The Cloudinary secret never leaves the function.
 */

export type TokenVerifier = (token: string) => Promise<string>;
type JwtCheck = (token: string, options: Record<string, unknown>) => Promise<{ payload: Record<string, unknown> }>;

export interface MediaConfig {
  projectId: string;
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  verifyToken: TokenVerifier;
  fetch?: typeof fetch;
}

/** The parts of a Firestore REST value that are read here. */
interface Value { stringValue?: string; arrayValue?: { values?: Value[] }; mapValue?: { fields?: Record<string, Value> } }

const MB = 1024 * 1024;
const IMAGE_FORMATS = ['jpg', 'png', 'webp', 'gif'];
/** Upload limits in bytes. MOV is lower because Cloudinary converts it to MP4 on first view. */
const MAX_BYTES: Record<string, number> = {
  jpg: 10 * MB, png: 10 * MB, webp: 10 * MB, gif: 10 * MB,
  mp4: 100 * MB, webm: 100 * MB, mov: 40 * MB
};
const EMPLOYER_ROLES = ['owner', 'admin', 'manager'];
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_ITEMS = 200;

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Firebase ID token rules: https://firebase.google.com/docs/auth/admin/verify-id-tokens */
export function firebaseTokenVerifier(check: JwtCheck, projectId: string): TokenVerifier {
  return async token => {
    const { payload } = await check(token, {
      algorithms: ['RS256'],
      audience: projectId,
      issuer: `https://securetoken.google.com/${projectId}`,
      requiredClaims: ['sub', 'iat', 'exp', 'auth_time'],
      clockTolerance: 10
    });
    const now = Date.now() / 1000 + 10;
    if (typeof payload.sub !== 'string' || !payload.sub) throw new Error('No user id');
    if (Number(payload.iat) > now || !(Number(payload.auth_time) <= now)) throw new Error('Issued in the future');
    return payload.sub;
  };
}

const digest = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text)));

/** https://cloudinary.com/documentation/authentication_signatures */
export async function signUploadParams(params: Record<string, string>, secret: string): Promise<string> {
  const text = Object.keys(params).sort().map(key => `${key}=${params[key]}`).join('&');
  return Array.from(await digest(text + secret), byte => byte.toString(16).padStart(2, '0')).join('');
}

/** https://cloudinary.com/documentation/delivery_url_signatures */
export async function signDeliveryPath(path: string, secret: string): Promise<string> {
  const base64 = btoa(String.fromCharCode(...await digest(path + secret)));
  return `s--${base64.replace(/\+/g, '-').replace(/\//g, '_').slice(0, 8)}--`;
}

const HEADERS = {
  // Any site may call this: access depends on the Firebase token, never on cookies.
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json'
};
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: HEADERS });

export function createHandler(config: MediaConfig): (req: Request) => Promise<Response> {
  const { projectId, cloudName, apiKey, apiSecret, verifyToken } = config;
  const request = config.fetch || fetch;

  /** Reads one document as the caller; null when the rules refuse it or it does not exist. */
  async function readAsCaller(token: string, path: string, field: string) {
    const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${path}${field}`;
    const res = await request(url, { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 403 || res.status === 404) return null;
    if (!res.ok) throw new HttpError(502, 'Your access could not be checked. Please try again.');
    return ((await res.json()) as { fields?: Record<string, Value> }).fields || {};
  }

  async function activeRole(token: string, uid: string, orgId: string): Promise<string> {
    const member = await readAsCaller(token, `organizations/${orgId}/members/${encodeURIComponent(uid)}`, '');
    if (!member || member.status?.stringValue !== 'active') throw new HttpError(403, 'You are not an active member of this workspace.');
    return member.role?.stringValue || '';
  }

  async function approveUpload(body: Record<string, unknown>, orgId: string, role: string) {
    if (!EMPLOYER_ROLES.includes(role)) throw new HttpError(403, 'Only owners, admins and managers can upload training media.');
    const format = String(body.format);
    const bytes = Number(body.bytes);
    if (!Object.hasOwn(MAX_BYTES, format)) throw new HttpError(400, 'This file type is not supported.');
    if (!(bytes > 0) || bytes > MAX_BYTES[format]) throw new HttpError(400, `This file is too large. The limit is ${MAX_BYTES[format] / MB} MB.`);
    const params: Record<string, string> = {
      allowed_formats: format,
      overwrite: 'false',
      public_id: `worksemble/${orgId}/training/${crypto.randomUUID()}`,
      timestamp: String(Math.floor(Date.now() / 1000)),
      type: 'authenticated'
    };
    const kind = IMAGE_FORMATS.includes(format) ? 'image' : 'video';
    return {
      url: `https://api.cloudinary.com/v1_1/${cloudName}/${kind}/upload`,
      fields: { ...params, api_key: apiKey, signature: await signUploadParams(params, apiSecret) }
    };
  }

  async function viewingLinks(body: Record<string, unknown>, orgId: string, role: string, token: string) {
    const items = body.items;
    if (!Array.isArray(items) || !items.length || items.length > MAX_ITEMS) throw new HttpError(400, 'Invalid request.');

    // Employers can open anything their workspace uploaded. Everyone else needs a training they can read that uses the file.
    let used: Set<string | undefined> | null = null;
    if (!EMPLOYER_ROLES.includes(role)) {
      const trainingId = String(body.trainingId);
      if (!ID.test(trainingId)) throw new HttpError(400, 'Invalid request.');
      const training = await readAsCaller(token, `organizations/${orgId}/trainings/${trainingId}`, '?mask.fieldPaths=blocks');
      if (!training) throw new HttpError(403, 'You do not have access to this training.');
      used = new Set((training.blocks?.arrayValue?.values || []).map(block =>
        block.mapValue?.fields?.media?.mapValue?.fields?.publicId?.stringValue));
    }

    const ownFile = new RegExp(`^worksemble/${orgId}/training/[0-9a-f-]{36}$`);
    const urls: Record<string, string> = {};
    for (const item of items) {
      const publicId = String(item?.publicId);
      const format = String(item?.format);
      if (!ownFile.test(publicId) || !Object.hasOwn(MAX_BYTES, format) || (used && !used.has(publicId))) continue;
      const image = IMAGE_FORMATS.includes(format);
      const path = image ? `c_limit,q_auto,w_1600/f_auto/${publicId}`
        : format === 'mov' ? `q_auto,vc_h264/${publicId}.mp4`
          : `${publicId}.${format}`;
      urls[publicId] = `https://res.cloudinary.com/${cloudName}/${image ? 'image' : 'video'}/authenticated/${await signDeliveryPath(path, apiSecret)}/${path}`;
    }
    return { urls };
  }

  return async req => {
    try {
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: HEADERS });
      if (req.method !== 'POST') throw new HttpError(405, 'Use POST.');
      if (!apiKey || !apiSecret) throw new HttpError(503, 'Media storage is not set up yet.');

      const token = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
      let uid: string;
      try {
        uid = await verifyToken(token);
      } catch {
        throw new HttpError(401, 'Please sign in again.');
      }

      const body = await req.json().catch(() => null) as Record<string, unknown> | null;
      const orgId = String(body?.orgId);
      if (!body || !ID.test(orgId)) throw new HttpError(400, 'Invalid request.');
      const role = await activeRole(token, uid, orgId);

      if (body.action === 'upload') return reply(200, await approveUpload(body, orgId, role));
      if (body.action === 'view') return reply(200, await viewingLinks(body, orgId, role, token));
      throw new HttpError(400, 'Invalid request.');
    } catch (err) {
      if (err instanceof HttpError) return reply(err.status, { error: err.message });
      console.error('media function failed:', err);
      return reply(500, { error: 'Something went wrong. Please try again.' });
    }
  };
}
