/* Checks the look of a training and the points people collect. Run with: npm run test:look */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { COLORS, ICONS, cleanLook, score, stepState } from '../js/modules/look.ts';

const quiz = { id: 'q', type: 'quiz', options: ['A', 'B'], correctIndex: 1 };
const typed = { id: 't', type: 'typed', answers: ['Yes'] };
const list = { id: 'c', type: 'checklist', items: ['one', 'two'] };
const blocks = [{ id: 'x', type: 'text' }, quiz, typed, list];

test('older trainings and unknown values get the standard look', () => {
  const standard = { color: 'blue', icon: 'training', motion: 'slide', celebrate: true, points: true };
  for (const value of [undefined, null, 'x', {}, { color: 'x" onclick="', icon: 'nope', motion: 7 }]) assert.deepEqual(cleanLook(value), standard);
  const own = { color: 'pink', icon: 'award', motion: 'none', celebrate: false, points: false };
  assert.deepEqual(cleanLook({ ...own, extra: 1 }), own);
});

test('every color and icon exists', () => {
  const css = fs.readFileSync('css/modules.css', 'utf8');
  const icons = fs.readFileSync('js/icons.js', 'utf8');
  for (const { id } of COLORS.slice(1)) assert.match(css, new RegExp(`\\.look-${id} \\{ --blue`));
  for (const { id } of ICONS) assert.match(icons, new RegExp(`\\n +${id}: '<`));
});

test('points: 10 for a right answer, 5 for a finished list, nothing for wrong or half done', () => {
  assert.deepEqual(score(blocks, {}), { points: 0, right: 0, questions: 2 });
  assert.equal(score(blocks, { quizDraft: { q: 0 }, checkedBlocks: { c_0: true } }).points, 0);
  assert.deepEqual(score(blocks, { quizDraft: { q: 1, t: 'yes!' }, checkedBlocks: { c_0: true, c_1: true } }), { points: 25, right: 2, questions: 2 });
});

test('the step on screen does not give away an answer that was not checked', () => {
  const record = { quizDraft: { t: 'yes' } };
  assert.equal(score(blocks, record, {}, 2).points, 0);
  assert.equal(score(blocks, record, { t: { checked: true } }, 2).points, 10);
  assert.equal(stepState(typed, record, false), '');
});

test('only the path that was taken counts', () => {
  const paths = [{ ...quiz, branches: { 0: 'end' } }, typed, { id: 'end', type: 'ack' }];
  const answers = { quizDraft: { q: 0, t: 'yes' }, checkedBlocks: { ack_end: true } };
  assert.deepEqual(score(paths, answers), { points: 5, right: 0, questions: 1 });
});
