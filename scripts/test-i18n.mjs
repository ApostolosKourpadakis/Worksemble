/* Checks that every interface text has a Greek translation with the same {0} placeholders.
 *
 * Run with: npm run test:i18n
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import greek from '../js/i18n/el.ts';
import { tr, trs, trv, useDictionary } from '../js/i18n/i18n.ts';

const files = ['js', 'js/modules', 'js/cloud', 'js/i18n'].flatMap(dir => fs.readdirSync(dir).map(name => `${dir}/${name}`)).filter(name => /\.(js|ts)$/.test(name));
const used = new Map();
for (const file of files) {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  (function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText() === 'tr' && ts.isStringLiteralLike(node.arguments[0] || node)) {
      used.set(node.arguments[0].text, `${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    }
    ts.forEachChild(node, visit);
  })(source);
}
/** Names, addresses and file names that are the same in both languages. */
const SAME = new Set(['Worksemble', 'WS', 'Ctrl K', 'Email', 'you@company.com', 'name@northline.demo', '.env.example', '.env.local', 'VITE_FIREBASE_*']);
const holes = text => [...new Set(text.match(/\{\d+\}/g) || [])].sort().join();

test('every interface text is translated', () => {
  assert.ok(used.size > 1000);
  assert.deepEqual([...used].filter(([key]) => !(key in greek.ui) && !SAME.has(key)).map(([key, where]) => `${where}  ${key}`), []);
});

test('no unused translations are left behind', () => {
  const serverErrors = fs.readFileSync('supabase/functions/media/core.ts', 'utf8');
  assert.deepEqual(Object.keys(greek.ui).filter(key => !used.has(key) && !serverErrors.includes(key)), []);
});

test('translations keep their placeholders and are not empty', () => {
  for (const [key, text] of [...Object.entries(greek.ui), ...Object.entries(greek.stored)]) {
    assert.ok(text.trim(), key);
    assert.equal(holes(text), holes(key), key);
  }
});

test('every built-in list value is translated', () => {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync('js/catalog.js', 'utf8'), sandbox);
  const { EVENT_TYPES: _labels, ...lists } = sandbox.window.Worksemble.Catalog;
  assert.deepEqual(Object.values(lists).flatMap(list => [...list]).filter(value => !(value in greek.values) && value !== 'Photoshop'), []);
});

test('Greek is only used when chosen, and people\'s own text is left alone', () => {
  assert.equal(tr('Step {0} of {1}', 2, 5), 'Step 2 of 5');
  useDictionary('el', greek);
  assert.equal(tr('Step {0} of {1}', 2, 5), 'Βήμα 2 από 5');
  assert.equal(trv('In Progress'), 'Σε εξέλιξη');
  assert.equal(trv('My own category'), 'My own category');
  assert.equal(trs('Completed training “Fire {0} (safety)”'), 'Ολοκληρώθηκε η εκπαίδευση «Fire {0} (safety)»');
  assert.equal(trs('Assigned to Ann · Due Dec 28.'), 'Ανάθεση: Ann · Λήξη 28 Δεκ.');
  assert.equal(trv('constructor'), 'constructor');
  assert.equal(trs('A note someone typed'), 'A note someone typed');
  useDictionary('en', null);
  assert.equal(tr('Save'), 'Save');
});
