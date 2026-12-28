/* Checks how exercise answers are judged. Run with: npm run test:exercises */
import test from 'node:test';
import assert from 'node:assert/strict';
import { answerKey, exerciseProblem, isCorrect, plainText, removeOption, shuffled } from '../js/modules/exercise-logic.ts';
import { trainingProblem } from '../js/modules/paths.ts';
import { answerExercise } from '../js/modules/exercises.ts';

const multi = { id: 'a', type: 'multi', options: ['A', 'B', 'C'], correct: [2, 0] };
const match = { id: 'b', type: 'match', pairs: [{ left: '1', right: 'one' }, { left: '2', right: 'two' }, { left: 'uno', right: 'one' }] };
const order = { id: 'c', type: 'order', items: ['wash', 'rinse', 'wash', 'dry'] };
const typed = { id: 'd', type: 'typed', answers: ['Έξοδος κινδύνου', 'fire exit'] };

test('several answers: all of them and nothing else, in any order', () => {
  assert.ok(isCorrect(multi, [2, 0]));
  for (const wrong of [[0], [0, 1, 2], [], undefined, 0]) assert.equal(isCorrect(multi, wrong), false);
  assert.deepEqual(answerKey(multi), [0, 2]);
});

test('pairs and order: identical texts are interchangeable, unfinished answers are not right', () => {
  assert.ok(isCorrect(match, [0, 1, 2]));
  assert.ok(isCorrect(match, [2, 1, 0]));
  assert.equal(isCorrect(match, [0, 1, 0]), false, 'one partner used twice');
  assert.equal(isCorrect(match, [0, 1, -1]), false);
  assert.ok(isCorrect(order, [2, 1, 0, 3]));
  assert.equal(isCorrect(order, [1, 0, 2, 3]), false);
  assert.equal(isCorrect(order, [0, 1, 2]), false);
});

test('typed: capitals, accents, spaces and end punctuation do not matter', () => {
  for (const right of ['ΕΞΟΔΟΣ ΚΙΝΔΥΝΟΥ', ' εξοδος  κινδυνου. ', 'Fire exit!']) assert.ok(isCorrect(typed, right), right);
  for (const wrong of ['', '  ', 'exit', undefined]) assert.equal(isCorrect(typed, wrong), false);
  assert.equal(plainText('?'), '?');
});

test('mixing up is stable, complete and never shows the solution', () => {
  for (let n = 2; n < 9; n += 1) for (const seed of ['blk_1', 'blk_2', 'x']) {
    const mixed = shuffled(n, seed);
    assert.deepEqual(mixed, shuffled(n, seed));
    assert.deepEqual([...mixed].sort((a, b) => a - b), Array.from({ length: n }, (_, i) => i));
    assert.notDeepEqual(mixed, Array.from({ length: n }, (_, i) => i));
  }
});

test('removing an option keeps right answers and jumps with their options', () => {
  const quiz = { id: 'q', type: 'quiz', options: ['A', 'B', 'C'], correctIndex: 2, branches: { 0: 'x', 2: 'y' } };
  removeOption(quiz, 0);
  assert.deepEqual([quiz.options, quiz.correctIndex, quiz.branches], [['B', 'C'], 1, { 1: 'y' }]);
  const several = { ...multi, options: [...multi.options], correct: [0, 2] };
  removeOption(several, 1);
  assert.deepEqual([several.options, several.correct], [['A', 'C'], [0, 1]]);
});

test('unfinished exercises are named before publishing', () => {
  for (const ready of [multi, match, order, typed, { id: 't', type: 'text' }]) assert.equal(exerciseProblem(ready), '');
  for (const bad of [{ ...multi, correct: [] }, { ...multi, options: ['A', ' '] }, { ...match, pairs: [match.pairs[0]] }, { ...match, pairs: [{ left: 'a', right: '' }, match.pairs[0]] }, { ...order, items: ['x', 'x'] }, { ...typed, answers: [] }]) assert.ok(exerciseProblem(bad));
  assert.equal(trainingProblem([{ id: 't', type: 'text' }, { ...typed, title: 'Exit', answers: [] }]), 'Step 2 “Exit” is not ready: add at least one accepted answer.');
});

test('tapping: pairs join from either side, separate and move', () => {
  const attempt = {};
  const tap = (answer, side, i) => answerExercise(match, answer, attempt, side, i);
  let answer = tap(undefined, 'left', 1);
  assert.deepEqual(answer, [-1, -1, -1]);
  answer = tap(answer, 'right', 1);
  assert.deepEqual(answer, [-1, 1, -1]);
  answer = tap(tap(answer, 'right', 0), 'left', 0);
  assert.deepEqual(answer, [0, 1, -1]);
  answer = tap(answer, 'left', 1);
  assert.deepEqual(answer, [0, -1, -1], 'a pair separates');
  answer = tap(tap(answer, 'left', 2), 'right', 0);
  assert.deepEqual(answer, [-1, -1, 0], 'a partner moves to another item');
});

test('checking: unfinished answers are not counted as tries', () => {
  const attempt = {};
  answerExercise(order, [0], attempt, 'check', NaN);
  assert.ok(attempt.hint && !attempt.checked && !attempt.tries);
  answerExercise(order, [3, 1, 0, 2], attempt, 'check', NaN);
  assert.equal(attempt.tries, 1);
  answerExercise(order, [3, 1, 0, 2], attempt, 'unplace', 3);
  assert.equal(attempt.checked, false);
});
