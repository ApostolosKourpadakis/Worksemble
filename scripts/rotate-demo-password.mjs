/* Gives the live demo accounts (@northline.demo) a new random password and stores it in .env.local.
 *
 * Run with: node scripts/rotate-demo-password.mjs   (needs `npx firebase login` as a project owner)
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { googleApi, PROJECT_ID } from './lib/google-api.mjs';

const ENV_FILE = new URL('../.env.local', import.meta.url);
const EMAILS = ['alex.morgan', 'sofia.l', 'elena.vance', 'marcus.reed', 'daniel.o', 'claire.b', 'lucas.m'].map(name => `${name}@northline.demo`);
const base = `https://identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}`;

const { users = [] } = await googleApi(`${base}/accounts:lookup`, { method: 'POST', body: { email: EMAILS } });
if (!users.length) throw new Error('No demo accounts were found.');

// Saved before the accounts change, so the new password cannot be lost.
const password = `Demo-${crypto.randomBytes(12).toString('base64url')}-1`;
const lines = fs.readFileSync(ENV_FILE, 'utf8').trimEnd().split(/\r?\n/).filter(line => !line.startsWith('WORKSEMBLE_DEMO_PASSWORD='));
fs.writeFileSync(ENV_FILE, [...lines, `WORKSEMBLE_DEMO_PASSWORD=${password}`, ''].join('\n'));

await Promise.all(users.map(user => googleApi(`${base}/accounts:update`, { method: 'POST', body: { localId: user.localId, password } })));
console.log(`Changed ${users.length} of ${EMAILS.length} demo accounts. The new password is in .env.local (WORKSEMBLE_DEMO_PASSWORD).`);
