/* Checks the paths through a training. Run with: npm run test:paths */
import test from 'node:test';
import assert from 'node:assert/strict';
import { FINISH, WRONG, afterChoice, arrange, copyModules, dropOption, duplicateStep, endedOption, forgetStep, moveStep, nextStep, optionDone, pathTree, removeStep, submission, trainingParts, trainingProblem, walk } from '../js/modules/paths.ts';

const text = (id, more = {}) => ({ id, type: 'text', title: id, ...more });
const quiz = (id, more = {}) => ({ id, type: 'quiz', title: id, options: ['A', 'B', 'C'], correctIndex: 1, ...more });
const typed = (id, more = {}) => ({ id, type: 'typed', title: id, answers: ['Yes'], ...more });
const choice = (id, more = {}) => ({ id, type: 'choice', title: id, options: ['X', 'Y'], ...more });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** The same check as in firestore.rules. */
const accepted = (blocks, record) => {
  const { parts } = trainingParts(blocks);
  const sent = submission(blocks, record);
  return sent.length === parts.length && parts.length <= 12 && parts.every(({ ways }, i) => ways.some(way => same(sorted(way), sorted(sent[i]))));
};
const inside = (choice, option, blk) => ({ ...blk, within: { choice, option } });
const ids = blocks => blocks.map(blk => blk.id).join(' ');
const sorted = route => [route.answers, route.checks].map(map => Object.entries(map).sort());

test('without paths, everything is required, as before', () => {
  const blocks = [quiz('q'), { id: 'c', type: 'checklist', items: ['1', '2'] }, { id: 'a', type: 'ack' }];
  assert.deepEqual(trainingParts(blocks).parts, [{ ways: [{ answers: { q: 1 }, checks: { c_0: true, c_1: true, ack_a: true } }] }]);
  assert.deepEqual(walk(blocks, { quizDraft: { q: 0 }, checkedBlocks: { c_0: true } }).missing.map(m => m.reason), ['right', 'check', 'ack']);
});

// 0 question: right -> 2, otherwise -> 1 (explanation with a checklist) -> 2
const fork = [quiz('q', { branches: { 1: 'end' } }), { id: 'why', type: 'checklist', title: 'why', items: ['read'] }, { id: 'end', type: 'ack', title: 'end' }];

test('if and otherwise: only the steps on the chosen path are required', () => {
  assert.equal(nextStep(fork, 0, {}), null, 'the answer decides, so it comes first');
  const right = { quizDraft: { q: 1 }, checkedBlocks: { ack_end: true } };
  assert.deepEqual(walk(fork, right), { steps: [0, 2], missing: [], finished: true });
  assert.deepEqual(submission(fork, right), [{ answers: { q: 1 }, checks: { ack_end: true } }]);
  const wrong = { quizDraft: { q: 0 }, checkedBlocks: { ack_end: true } };
  assert.deepEqual(walk(fork, wrong).missing, [{ index: 1, reason: 'check', count: 1 }]);
  wrong.checkedBlocks.why_0 = true;
  assert.ok(walk(fork, wrong).finished);
  assert.equal(trainingParts(fork).parts[0].ways.length, 3);
  assert.ok(accepted(fork, right) && accepted(fork, wrong));
});

test('a path back to the question means trying again', () => {
  const blocks = [text('read'), typed('q', { branches: { right: 'end' } }), text('why', { next: 'read' }), text('end')];
  assert.equal(trainingProblem(blocks), '');
  assert.deepEqual(walk(blocks, { quizDraft: { q: 'no' } }).missing, [{ index: 1, reason: 'again' }]);
  assert.ok(walk(blocks, { quizDraft: { q: 'YES' } }).finished);
  assert.deepEqual(trainingParts(blocks).parts, [{ ways: [{ answers: { q: 'yes' }, checks: {} }] }], 'the wrong answer is never enough');
});

test('exercises: a wrong answer that leads on is saved as wrong', () => {
  const blocks = [typed('q', { branches: { wrong: 'why', right: FINISH } }), text('why')];
  assert.deepEqual(submission(blocks, { quizDraft: { q: 'nope' } })[0].answers, { q: WRONG });
  assert.ok(walk(blocks, { quizDraft: { q: WRONG } }).finished, 'and reads back the same way');
  assert.ok(accepted(blocks, { quizDraft: { q: 'nope' } }));
});

test('many Ifs stay checkable, and hopeless mazes are refused', () => {
  const big = Array.from({ length: 12 }, (_, i) => [
    choice(`p${i}`, { options: [...'ABCDEFGH'] }),
    ...[...'ABCDEFGH'].map((_, option) => inside(`p${i}`, option, { id: `s${i}${option}`, type: 'checklist', title: 's', items: ['1', '2'] }))
  ]).flat();
  assert.equal(trainingProblem(big), '');
  const { parts, grouped } = trainingParts(big);
  assert.deepEqual([parts.length, parts[0].ways.length, grouped], [12, 8, false]);
  const checks = Object.fromEntries(big.filter(blk => blk.items).flatMap(blk => [[`${blk.id}_0`, true], [`${blk.id}_1`, true]]));
  assert.ok(accepted(big, { quizDraft: Object.fromEntries(big.map(blk => [blk.id, 5])), checkedBlocks: checks }));

  const polls = Array.from({ length: 40 }, (_, i) => choice(`p${i}`));
  assert.ok(accepted(polls, { quizDraft: Object.fromEntries(polls.map(blk => [blk.id, 1])) }), 'polls without steps');
  const maze = [text('in'), ...Array.from({ length: 12 }, (_, i) => [choice(`m${i}`, { branches: { 0: `x${i}` } }), text(`y${i}`, { next: `z${i}` }), text(`x${i}`), text(`z${i}`)]).flat()];
  maze[1].options = ['X', 'Y', 'Z'];
  maze[1].branches[2] = FINISH;
  assert.match(trainingProblem(maze), /too many/);
});

// The drawing: five topics, each with its own steps, then the rest of the training.
const topics = arrange([
  choice('topic', { options: ['Logistics', 'Legal', 'Operational', 'Management', 'HR'] }),
  { id: 'end', type: 'ack', title: 'end' },
  inside('topic', 0, text('how')),
  inside('topic', 0, { id: 'tasks', type: 'checklist', title: 'tasks', items: ['1', '2'] }),
  ...[1, 2, 3, 4].map(option => inside('topic', option, text(`t${option}`)))
]);

test('an If leads into the steps of the chosen option, and then past it', () => {
  assert.equal(ids(topics), 'topic how tasks t1 t2 t3 t4 end');
  const at = id => topics.findIndex(blk => blk.id === id);
  const first = { quizDraft: { topic: 0 } };
  assert.equal(nextStep(topics, 0, first), at('how'));
  assert.equal(nextStep(topics, at('how'), first), at('tasks'), 'an option can have several steps');
  assert.equal(nextStep(topics, at('tasks'), first), at('end'), 'and never runs into the next option');
  assert.equal(nextStep(topics, 0, { quizDraft: { topic: 4 } }), at('t4'));
  assert.equal(afterChoice(topics, 0), at('end'));
  assert.equal(endedOption(topics, at('how'), at('tasks')), undefined);
  assert.deepEqual(endedOption(topics, at('tasks'), at('end')), { choice: 0, option: 0 }, 'here people choose: go back or continue');
  assert.equal(optionDone(topics, 0, first), false);
  const done = { quizDraft: { topic: 0 }, checkedBlocks: { tasks_0: true, tasks_1: true } };
  assert.equal(optionDone(topics, 0, done), true);
  assert.deepEqual(walk(topics, done).missing.map(step => step.reason), ['ack']);
  done.checkedBlocks.ack_end = true;
  assert.ok(accepted(topics, done));
  // Going back for another option: only the last one counts.
  assert.ok(accepted(topics, { ...done, quizDraft: { topic: 3 } }));
  assert.equal(trainingProblem(topics), '');
});

test('an If inside an option of another If', () => {
  const nested = arrange([
    choice('a'), inside('a', 0, choice('b')), inside('b', 0, text('b0')), inside('b', 1, text('b1')), inside('a', 0, text('a0')), inside('a', 1, text('a1'))
  ]);
  assert.equal(ids(nested), 'a b b0 b1 a0 a1');
  assert.equal(nextStep(nested, 2, {}), 4, 'after the inner If, the outer option goes on');
  assert.equal(nextStep(nested, 4, {}), nested.length);
  assert.deepEqual(endedOption(nested, 2, 4), { choice: 1, option: 0 });
  assert.deepEqual(endedOption(nested, 4, 6), { choice: 0, option: 0 });
  // The inner If at the very end of the option: both end, the inner one first.
  const last = arrange([choice('a'), inside('a', 0, choice('b')), inside('b', 0, text('b0'))]);
  assert.deepEqual([endedOption(last, 2, 3), endedOption(last, 1, 3)], [{ choice: 1, option: 0 }, { choice: 0, option: 0 }]);
  last[1].once = true;
  assert.deepEqual(endedOption(last, 2, 3), { choice: 0, option: 0 }, 'an If without going back does not ask');
  assert.ok(accepted(nested, { quizDraft: { a: 0, b: 1 } }) && accepted(nested, { quizDraft: { a: 1 } }));
});

test('building: steps keep to their option when things move, are copied or removed', () => {
  const make = () => structuredClone(topics);
  assert.equal(ids(moveStep(make(), 0, 1)), 'end topic how tasks t1 t2 t3 t4', 'an If moves with everything in it');
  assert.equal(ids(moveStep(make(), 1, 1)), 'topic tasks how t1 t2 t3 t4 end');
  assert.equal(ids(moveStep(make(), 2, 1)), ids(topics), 'the last step of an option stays in it');
  assert.equal(ids(removeStep(make(), 0)), 'end');
  const fewer = dropOption(make(), 0, 0);
  assert.equal(ids(fewer), 'topic t1 t2 t3 t4 end');
  assert.deepEqual([fewer[0].options[0], fewer[1].within.option], ['Legal', 0]);
  let n = 0;
  const twice = duplicateStep(make(), 0, () => `new${n++}`);
  assert.equal(ids(twice), 'topic how tasks t1 t2 t3 t4 new0 new1 new2 new3 new4 new5 new6 end');
  assert.equal(twice[8].within.choice, 'new0');
  assert.equal(ids(arrange([inside('gone', 0, text('x'))])), 'x', 'a step whose If is gone becomes a normal step');
});

test('circles are refused, and named', () => {
  assert.match(trainingProblem([text('a'), text('b', { next: 'a' })]), /Step 1 “a”.*circles/);
  assert.equal(trainingProblem([text('a', { next: 'gone' }), text('b')]), '', 'a jump to a missing step is ignored');
});

test('the map nests paths and joins them where they meet', () => {
  assert.deepEqual(pathTree(fork), [
    { index: 0, ways: [{ keys: ['1'], otherwise: false, steps: [] }, { keys: ['0', '2'], otherwise: true, steps: [{ index: 1 }] }] },
    { index: 2 }
  ]);
  const loop = [typed('q', { branches: { right: FINISH } }), text('why', { next: 'q' })];
  assert.deepEqual(pathTree(loop), [{ index: 0, ways: [{ keys: ['right'], otherwise: false, steps: [] }, { keys: ['wrong'], otherwise: true, steps: [{ index: 1 }, { goto: 0 }] }] }]);
});

test('copies jump inside the copy; deleting a step removes jumps to it', () => {
  let n = 0;
  const [first, second] = copyModules([{ blocks: [fork[0], fork[1]] }, { blocks: [{ ...fork[2], next: FINISH }] }], () => `new${n++}`);
  assert.deepEqual(first.blocks[0].branches, { 1: second.blocks[0].id });
  assert.equal(second.blocks[0].next, FINISH);
  assert.deepEqual(fork[0].branches, { 1: 'end' }, 'the original is untouched');
  const blocks = [quiz('q', { branches: { 0: 'x', 1: 'y' }, next: 'x' })];
  forgetStep(blocks, 'x');
  assert.deepEqual([blocks[0].branches, blocks[0].next], [{ 1: 'y' }, undefined]);
});
