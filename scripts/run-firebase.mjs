/* Runs the local firebase-tools CLI with a project-local JDK so the Firestore emulator works
 * without a machine-wide Java install.
 *
 * Usage: node scripts/run-firebase.mjs <firebase args...>
 *   node scripts/run-firebase.mjs emulators:start --project demo-worksemble
 *   node scripts/run-firebase.mjs emulators:exec --only firestore --project demo-worksemble-test "node scripts/test-rules.mjs"
 *
 * Falls back to a system Java (JAVA_HOME / PATH) when tools/jdk is not present.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

if (args.length === 0) {
  console.error('Usage: node scripts/run-firebase.mjs <firebase args...>');
  process.exit(1);
}

const env = { ...process.env };

/* ---------- Locate a JDK (portable tools/jdk preferred) ---------- */
function findPortableJdk() {
  const base = path.join(root, 'tools', 'jdk');
  if (!fs.existsSync(base)) return null;
  const dirs = fs.readdirSync(base).map(name => path.join(base, name)).filter(p => fs.statSync(p).isDirectory());
  // Prefer a directory that actually contains bin/java.exe (or bin/java).
  for (const dir of dirs) {
    const java = process.platform === 'win32' ? path.join(dir, 'bin', 'java.exe') : path.join(dir, 'bin', 'java');
    if (fs.existsSync(java)) return dir;
  }
  // Sometimes the archive extracts one extra level deep (e.g. jdk/jdk-21/bin/java).
  for (const dir of dirs) {
    for (const nested of fs.readdirSync(dir)) {
      const candidate = path.join(dir, nested);
      const java = process.platform === 'win32' ? path.join(candidate, 'bin', 'java.exe') : path.join(candidate, 'bin', 'java');
      if (fs.existsSync(java)) return candidate;
    }
  }
  return null;
}

const jdk = findPortableJdk();
if (jdk) {
  env.JAVA_HOME = jdk;
  const bin = path.join(jdk, 'bin');
  // Windows env keys are case-insensitive; keep the original casing (usually "Path") so child cmd shells inherit the full PATH.
  const pathKey = Object.keys(env).find(k => k.toLowerCase() === 'path') || 'PATH';
  env[pathKey] = `${bin}${path.delimiter}${env[pathKey] || ''}`;
  if (!env.FIREBASE_EMULATORS_QUIET) console.log(`[worksemble] Using local JDK: ${path.relative(root, jdk)}`);
}

/* ---------- Emulator convenience: import previous data when present ---------- */
const isEmulatorsStart = args[0] === 'emulators:start';
if (isEmulatorsStart) {
  const dataDir = path.join(root, '.emulator-data');
  if (!args.some(a => a.startsWith('--import')) && fs.existsSync(dataDir)) {
    args.push('--import', dataDir);
  }
  if (!args.some(a => a.startsWith('--export-on-exit'))) {
    args.push('--export-on-exit', dataDir);
  }
}

/* ---------- Spawn firebase-tools directly with node ---------- */
const firebaseBin = path.join(root, 'node_modules', 'firebase-tools', 'lib', 'bin', 'firebase.js');
const result = spawnSync(process.execPath, [firebaseBin, ...args], {
  cwd: root,
  env,
  stdio: 'inherit'
});

if (result.error) {
  console.error('[worksemble] Failed to start firebase-tools:', result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 0);
