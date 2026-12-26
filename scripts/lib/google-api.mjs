/* Thin Google API helper for project provisioning and operations scripts.
 * Reuses the OAuth session created by `npx firebase login` for the current OS user.
 * Nothing here is imported by the browser app.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const apiv2 = require('firebase-tools/lib/apiv2');

function readRefreshToken() {
  const configPath = path.join(os.homedir(), '.config', 'configstore', 'firebase-tools.json');
  const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const token = cfg.tokens && cfg.tokens.refresh_token;
  if (!token) throw new Error('No Firebase CLI session found. Run `npx firebase login` first.');
  return token;
}

let refreshInitialised = false;
export async function getAccessToken() {
  if (!refreshInitialised) {
    apiv2.setRefreshToken(readRefreshToken());
    refreshInitialised = true;
  }
  return apiv2.getAccessToken();
}

export async function googleApi(url, { method = 'GET', body, headers = {}, raw = false } = {}) {
  const token = await getAccessToken();
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...headers
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const err = new Error(`${method} ${url} -> ${res.status}: ${text.slice(0, 600)}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return raw ? text : data;
}

export const PROJECT_ID = 'worksemble';
export const PROJECT_NUMBER = '985361200755';
export const REGION = 'us-central1';
