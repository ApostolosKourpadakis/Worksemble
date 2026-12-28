/* Paths through a training: which step comes after which answer, and what a person on a path has to do.
 *
 * Every step continues in order unless it says otherwise:
 *   branches: { [answer]: step id }   "if" and "else if". Quiz and choice: the option's number. Exercises: 'right' or 'wrong'.
 *   next: step id                     "otherwise", or where any other step continues
 * An "If" (type `choice`) also holds steps of its own under each option: such a step has
 *   within: { choice: id of the If, option: number }
 * After the last step of an option, people continue after the If. `link` turns this into the jumps above.
 * No screen code here, so it can be tested on its own.
 */
import { tr } from '../i18n/i18n.ts';
import { answerKey, exerciseProblem, hasAnswer, isCorrect, isExercise, isQuestion, removeOption } from './exercise-logic.ts';
import type { Answer, Exercise } from './exercise-logic.ts';

export interface Step extends Exercise {
  next?: string;
  within?: { choice: string; option: number };
  once?: boolean; // If: people cannot go back for another option
  moduleId?: string; // only in the builder
}
export interface PlayerRecord { checkedBlocks?: Record<string, boolean>; quizDraft?: Record<string, Answer> }
export interface Route { answers: Record<string, Answer>; checks: Record<string, true> }
type Reason = 'check' | 'ack' | 'answer' | 'right' | 'again';

/** As a target: skip to the end of the training. */
export const FINISH = '__finish__';
/** A wrong exercise answer, as it is saved with a completed training. */
export const WRONG = -1;
/** Marks a saved training whose grading map knows its paths (`routed`). Higher when the format changes. */
export const ROUTED = 2;
const MAX_WAYS = 300;
const MAX_PARTS = 12; // also in firestore.rules
const MAX_SIZE = 500000; // a Firestore document holds 1 MB

/** A question, or a choice without a right answer. */
export const asks = (blk: Step) => isQuestion(blk) || blk.type === 'choice';

function position(blocks: Step[], id: string | undefined): number | null {
  if (!id) return null;
  if (id === FINISH) return blocks.length;
  const found = blocks.findIndex(blk => blk.id === id);
  return found < 0 ? null : found;
}
const onward = (blocks: Step[], i: number) => position(blocks, blocks[i].next) ?? i + 1;

/* ---- Steps inside the options of an "If" ---- */

export interface Place { choice: number; option: number }

/** The options a step is in, the nearest first. Ignores places that no longer exist. */
export function places(blocks: Step[], i: number): Place[] {
  const found: Place[] = [];
  for (let blk = blocks[i]; blk?.within;) {
    const { choice: id, option } = blk.within;
    const choice = blocks.findIndex(other => other.id === id && other.type === 'choice');
    if (choice < 0 || choice === i || option >= (blocks[choice].options || []).length || found.some(place => place.choice === choice)) break;
    found.push({ choice, option });
    blk = blocks[choice];
  }
  return found;
}

export const optionLetter = (option: number) => 'ABCDEFGH'[option] || String(option + 1);

/** 1, 2, 3… for the main sequence. Steps inside an If carry its number and the option: 3A.1, 3A.2, 3B.1. */
export function stepLabels(blocks: Step[]): string[] {
  const labels: string[] = [];
  const used = new Map<string, number>();
  blocks.forEach((_, i) => {
    const [place] = places(blocks, i);
    const group = place ? `${labels[place.choice]}${optionLetter(place.option)}` : '';
    const number = (used.get(group) || 0) + 1;
    used.set(group, number);
    labels.push(group ? `${group}.${number}` : String(number));
  });
  return labels;
}

const groupKey = (blocks: Step[], i: number) => {
  const [place] = places(blocks, i);
  return place ? `${place.choice}:${place.option}` : '';
};
/** Is step `i` in this If, or in this option of it, at any depth? */
export const isInside = (blocks: Step[], i: number, choice: number, option?: number) =>
  places(blocks, i).some(place => place.choice === choice && (option === undefined || place.option === option));

/** Indexes of the steps beside step `i`: in the same option, or in the same module when it is in none. */
export function siblings(blocks: Step[], i: number): number[] {
  const key = groupKey(blocks, i);
  return blocks.map((_, at) => at).filter(at => groupKey(blocks, at) === key && blocks[at].moduleId === blocks[i].moduleId);
}

/** Puts the steps of every option right after their If, and in its module. */
export function arrange(blocks: Step[]): Step[] {
  const groups = new Map<string, number[]>();
  blocks.forEach((_, i) => groups.set(groupKey(blocks, i), [...(groups.get(groupKey(blocks, i)) || []), i]));
  const list = (key: string, moduleId?: string): Step[] => (groups.get(key) || []).flatMap(i => {
    const blk = blocks[i];
    if (!key && blk.within) delete blk.within;
    if (key && moduleId) blk.moduleId = moduleId;
    return [blk, ...(blk.options || []).flatMap((_, option) => (blk.type === 'choice' ? list(`${i}:${option}`, blk.moduleId) : []))];
  });
  return list('');
}

/** The same steps with a jump wherever the options of an If begin and end. Jumps set by the author stay. */
export function link(blocks: Step[]): Step[] {
  const keys = blocks.map((_, i) => groupKey(blocks, i));
  if (!keys.some(Boolean)) return blocks;
  const groups = new Map<string, number[]>();
  keys.forEach((key, i) => groups.set(key, [...(groups.get(key) || []), i]));
  const after = (i: number): string => {
    if (position(blocks, blocks[i].next) !== null) return blocks[i].next as string;
    const group = groups.get(keys[i]) as number[];
    const following = group[group.indexOf(i) + 1];
    if (following !== undefined) return blocks[following].id;
    return keys[i] ? after(Number(keys[i].split(':')[0])) : FINISH;
  };
  return blocks.map((blk, i) => {
    const linked = { ...blk, next: after(i) };
    if (blk.type !== 'choice') return linked;
    const branches: Record<string, string> = {};
    (blk.options || []).forEach((_, option) => {
      const first = groups.get(`${i}:${option}`)?.[0];
      if (position(blocks, blk.branches?.[option]) !== null) branches[option] = blk.branches?.[option] as string;
      else if (first !== undefined) branches[option] = blocks[first].id;
    });
    return { ...linked, branches };
  });
}

/** Does the answer decide where people go? */
const decides = (blocks: Step[], i: number) =>
  asks(blocks[i]) && Object.values(blocks[i].branches || {}).some(id => position(blocks, id) !== null);
export const branching = (blocks: Step[], i: number) => decides(link(blocks), i);
export const hasPaths = (source: Step[]) => {
  const blocks = link(source);
  return blocks.some((blk, i) => position(blocks, blk.next) !== null || decides(blocks, i));
};
/** The same steps without paths, for trainings published before paths were checked. */
export const withoutPaths = (blocks: Step[]): Step[] => blocks.map(blk => ({ ...blk, branches: undefined, next: undefined, within: undefined }));

/** The answers that can be jumped from. */
export const branchKeys = (blk: Step): string[] =>
  isExercise(blk) ? ['right', 'wrong'] : asks(blk) ? (blk.options || []).map((_, i) => String(i)) : [];

function chosenKey(blk: Step, answer: Answer | undefined): string | null {
  if (!isExercise(blk)) return typeof answer === 'number' && answer >= 0 && answer < (blk.options || []).length ? String(answer) : null;
  if (answer === WRONG) return 'wrong';
  if (!hasAnswer(blk, answer)) return null;
  return isCorrect(blk, answer) ? 'right' : 'wrong';
}

interface Outcome { keys: string[]; answer?: Answer; target: number }

/** Every way to leave a step. `grouped` treats options that lead to the same place as one. */
function outcomes(blocks: Step[], i: number, grouped = false): Outcome[] {
  const blk = blocks[i];
  const otherwise = onward(blocks, i);
  if (!asks(blk)) return [{ keys: [], target: otherwise }];
  const branched = decides(blocks, i);
  if (!branched && blk.type !== 'choice') return [{ keys: [], answer: answerKey(blk), target: otherwise }];
  const result: Outcome[] = [];
  for (const key of branchKeys(blk)) {
    const right = isExercise(blk) ? key === 'right' : blk.type === 'quiz' && Number(key) === blk.correctIndex;
    const answer = isExercise(blk) ? (right ? answerKey(blk) : WRONG) : Number(key);
    const target = (branched ? position(blocks, blk.branches?.[key]) : null) ?? otherwise;
    const same = grouped && !right && !isExercise(blk) ? result.find(o => o.target === target && o.answer !== blk.correctIndex) : undefined;
    if (same) same.keys.push(key);
    else result.push({ keys: [key], answer, target });
  }
  return result;
}

/** What has to be ticked in a step. */
export function stepChecks(blk: Step): string[] {
  if (blk.type === 'checklist') return (blk.items || []).map((_, i) => `${blk.id}_${i}`);
  return blk.type === 'ack' ? [`ack_${blk.id}`] : [];
}

/** Where the answer in `record` leads from step `i`, or null while it has to be answered first. */
export const nextStep = (blocks: Step[], i: number, record: PlayerRecord) => follow(link(blocks), i, record);

function follow(blocks: Step[], i: number, record: PlayerRecord): number | null {
  if (!decides(blocks, i)) return onward(blocks, i);
  const key = chosenKey(blocks[i], record.quizDraft?.[blocks[i].id]);
  return outcomes(blocks, i).find(outcome => key !== null && outcome.keys.includes(key))?.target ?? null;
}

export interface Walk { steps: number[]; missing: { index: number; reason: Reason; count?: number }[]; finished: boolean }

/** Follows the path the answers lead to, and lists what is still to do on it. */
export function walk(source: Step[], record: PlayerRecord): Walk {
  const blocks = link(source);
  const steps: number[] = [];
  const missing: Walk['missing'] = [];
  let i = 0;
  while (i < blocks.length) {
    if (steps.includes(i)) {
      // The answers lead back to an earlier step: that question has to be answered differently.
      const round = steps.slice(steps.indexOf(i));
      missing.push({ index: [...round].reverse().find(at => decides(blocks, at)) ?? i, reason: 'again' });
      return { steps, missing, finished: false };
    }
    steps.push(i);
    const blk = blocks[i];
    const open = stepChecks(blk).filter(key => !record.checkedBlocks?.[key]).length;
    if (open) missing.push({ index: i, reason: blk.type === 'ack' ? 'ack' : 'check', count: open });
    const answer = record.quizDraft?.[blk.id];
    if (asks(blk) && chosenKey(blk, answer) === null) missing.push({ index: i, reason: 'answer' });
    else if (isQuestion(blk) && !decides(blocks, i) && !isCorrect(blk, answer)) missing.push({ index: i, reason: 'right' });
    const target = follow(blocks, i, record);
    if (target === null) return { steps, missing, finished: false };
    i = target;
  }
  return { steps, missing, finished: true };
}

/** Where people continue after an If, whichever option they took. */
export const afterChoice = (blocks: Step[], i: number) => onward(link(blocks), i);

/** Is everything done in the option that this record has chosen in the If at `choice`? */
export function optionDone(blocks: Step[], choice: number, record: PlayerRecord): boolean {
  const option = record.quizDraft?.[blocks[choice].id];
  const { steps, missing } = walk(blocks, record);
  return typeof option === 'number' && steps.includes(choice) && !missing.some(({ index }) => index === choice || isInside(blocks, index, choice));
}

/** The If whose option ends when someone goes from step `from` to `target`, the nearest first. */
export function endedOption(blocks: Step[], from: number, target: number): Place | undefined {
  return places(blocks, from).find(({ choice, option }) =>
    target > choice && !blocks[choice].once && (target >= blocks.length || !isInside(blocks, target, choice, option)));
}

/* ---- What the security rules accept ---- */

/** Every way from step `start` to step `stop`. Null: too many. */
function ways(blocks: Step[], start: number, stop: number, grouped: boolean): Route[] | null {
  const routes = new Map<string, Route>();
  let work = 0;
  const visit = (i: number, seen: number[], answers: Route['answers'], checks: Route['checks']): boolean => {
    work += 1;
    if (work > 20000) return false;
    if (i === stop) {
      routes.set(JSON.stringify([answers, checks]), { answers, checks });
      return routes.size <= MAX_WAYS;
    }
    if (i >= blocks.length || seen.includes(i)) return true; // going round again: only the last answer counts
    const blk = blocks[i];
    const ticked = { ...checks, ...Object.fromEntries(stepChecks(blk).map(key => [key, true as const])) };
    return outcomes(blocks, i, grouped).every(outcome =>
      visit(outcome.target, [...seen, i], outcome.answer === undefined ? answers : { ...answers, [blk.id]: outcome.answer }, ticked));
  };
  return visit(start, [], {}, {}) ? [...routes.values()] : null;
}

const join = (a: Route, b: Route): Route => ({ answers: { ...a.answers, ...b.answers }, checks: { ...a.checks, ...b.checks } });

export interface Parts { parts: { ways: Route[] }[]; starts: number[]; grouped: boolean }

/** Splits the training at the steps everyone passes, and lists every valid way through each part.
 *  The security rules accept a completion when each of its parts is in the list. Null: too many ways. */
export function trainingParts(source: Step[]): Parts | null {
  const blocks = link(source);
  if (!blocks.length) return { parts: [], starts: [], grouped: false };
  const after = alwaysAfter(blocks);
  const spine = [...after[0]].sort((a, b) => after[b].size - after[a].size);
  for (const grouped of [false, true]) {
    const parts: { start: number; ways: Route[] }[] = [];
    const merge = (at: number) => {
      const [second] = parts.splice(at + 1, 1);
      parts[at].ways = parts[at].ways.flatMap(a => second.ways.map(b => join(a, b)));
    };
    let fits = true;
    for (let n = 0; fits && n < spine.length - 1; n += 1) {
      const found = ways(blocks, spine[n], spine[n + 1], grouped);
      if (!found) { fits = false; break; }
      parts.push({ start: spine[n], ways: found });
      // Where there is only one way, no separate part is needed.
      const last = parts.length - 1;
      if (last && (found.length === 1 || parts[last - 1].ways.length === 1)) merge(last - 1);
    }
    while (fits && parts.length > MAX_PARTS) {
      const sizes = parts.slice(1).map((part, i) => part.ways.length * parts[i].ways.length);
      const smallest = Math.min(...sizes);
      if (smallest > MAX_WAYS) fits = false;
      else merge(sizes.indexOf(smallest));
    }
    if (fits && JSON.stringify(parts).length <= MAX_SIZE) return { parts: parts.map(part => ({ ways: part.ways })), starts: parts.map(part => part.start), grouped };
  }
  return null;
}

/** Does the grading map need parts? Otherwise everyone gives the same answers and ticks. */
export const needsParts = (blocks: Step[]) => hasPaths(blocks) || blocks.some(blk => blk.type === 'choice');

/** The finished path in the form that `trainingParts` lists it. */
export function submission(source: Step[], record: PlayerRecord): Route[] {
  const blocks = link(source);
  const known = trainingParts(source);
  const result: Route[] = [];
  for (const i of walk(blocks, record).steps) {
    const blk = blocks[i];
    if (!result.length || known?.starts.includes(i)) result.push({ answers: {}, checks: {} });
    const part = result[result.length - 1];
    for (const key of stepChecks(blk)) part.checks[key] = true;
    const found = outcomes(blocks, i, known?.grouped);
    const key = asks(blk) ? chosenKey(blk, record.quizDraft?.[blk.id]) : null;
    const way = found.find(outcome => key !== null && outcome.keys.includes(key)) || found[0];
    if (way?.answer !== undefined) part.answers[blk.id] = way.answer;
  }
  return result;
}

/** What is saved when someone finishes: in parts when the grading map has them, otherwise all together. */
export function completion(blocks: Step[], record: PlayerRecord, inParts: boolean) {
  const parts = submission(blocks, record);
  if (inParts && needsParts(blocks)) return { quizDraft: {}, checkedBlocks: {}, parts };
  const { answers, checks } = parts.reduce(join, { answers: {}, checks: {} });
  // The old key has no answers for an If.
  return { quizDraft: Object.fromEntries(Object.entries(answers).filter(([id]) => blocks.some(blk => blk.id === id && isQuestion(blk)))), checkedBlocks: checks };
}

const targets = (blocks: Step[], i: number) => [...new Set(outcomes(blocks, i).map(outcome => outcome.target))];

/** Steps that some path leads to. */
export function reachable(source: Step[]): Set<number> {
  const blocks = link(source);
  const seen = new Set<number>();
  const todo = blocks.length ? [0] : [];
  while (todo.length) {
    const i = todo.pop() as number;
    if (i >= blocks.length || seen.has(i)) continue;
    seen.add(i);
    todo.push(...targets(blocks, i));
  }
  return seen;
}

/** For each step, the steps that every path from it to the end goes through. */
function alwaysAfter(blocks: Step[]): Set<number>[] {
  const all = Array.from({ length: blocks.length + 1 }, (_, i) => i);
  const after = all.map(i => new Set(i === blocks.length ? [i] : all));
  for (let changed = true; changed;) {
    changed = false;
    for (let i = blocks.length - 1; i >= 0; i -= 1) {
      const [first, ...rest] = targets(blocks, i).map(target => after[target]);
      const common = new Set([i, ...[...(first || [])].filter(at => rest.every(other => other.has(at)))]);
      if (common.size !== after[i].size) {
        after[i] = common;
        changed = true;
      }
    }
  }
  return after;
}

export interface TreeNode { index: number; ways?: { keys: string[]; otherwise: boolean; steps: TreeItem[] }[] }
export type TreeItem = TreeNode | { goto: number };

/** The training as nested "if … else if … otherwise" steps. Paths continue together where they meet. */
export function pathTree(source: Step[]): TreeItem[] {
  const blocks = link(source);
  const after = alwaysAfter(blocks);
  const seen = new Set<number>();
  const gather = (start: number, stop: number): TreeItem[] => {
    const items: TreeItem[] = [];
    let i = start;
    while (i !== stop) {
      if (i >= blocks.length || seen.has(i)) return [...items, { goto: i }];
      seen.add(i);
      const node: TreeNode = { index: i };
      items.push(node);
      if (!decides(blocks, i)) {
        i = onward(blocks, i);
        continue;
      }
      // The nearest step that every way out leads to is where they meet again.
      const meet = [...after[i]].filter(at => at !== i).sort((a, b) => after[b].size - after[a].size)[0] ?? blocks.length;
      const groups = new Map<number, string[]>();
      for (const outcome of outcomes(blocks, i)) groups.set(outcome.target, [...(groups.get(outcome.target) || []), ...outcome.keys]);
      node.ways = [...groups]
        .map(([target, keys]) => ({ keys, target, otherwise: keys.every(key => position(blocks, blocks[i].branches?.[key]) === null) }))
        .sort((a, b) => Number(a.otherwise) - Number(b.otherwise))
        .map(({ keys, otherwise, target }) => ({ keys, otherwise, steps: gather(target, meet) }));
      i = meet;
    }
    return items;
  };
  return blocks.length ? gather(0, blocks.length) : [];
}

/** What stops this training from being published. Empty when it is ready. */
export function trainingProblem(source: Step[]): string {
  const blocks = link(source || []);
  for (const [i, blk] of blocks.entries()) {
    const problem = exerciseProblem(blk);
    if (problem) return tr('Step {0} “{1}” is not ready: {2}.', stepLabels(blocks)[i], blk.title || '', problem);
  }
  if (!blocks.length || !needsParts(blocks)) return '';
  const ends = new Set([blocks.length]);
  for (let size = 0; size !== ends.size;) {
    size = ends.size;
    blocks.forEach((_, i) => { if (targets(blocks, i).some(target => ends.has(target))) ends.add(i); });
  }
  const stuck = [...reachable(blocks)].filter(i => !ends.has(i)).sort((a, b) => a - b)[0];
  if (stuck !== undefined) return tr('Step {0} “{1}” is not ready: {2}.', stepLabels(blocks)[stuck], blocks[stuck].title || '', tr('its path goes round in circles and never reaches the end'));
  return trainingParts(blocks) ? '' : tr('This training has too many different paths. Let some of them meet again earlier.');
}

/** Gives copied modules new ids and points their jumps at the copies. */
export function copyModules<M extends { blocks: Step[] }>(modules: M[], newId: () => string): M[] {
  const ids = new Map(modules.flatMap(mod => mod.blocks.map(blk => [blk.id, newId()] as const)));
  const moved = (id: string) => ids.get(id) ?? id;
  return modules.map(mod => ({
    ...mod,
    blocks: mod.blocks.map(source => {
      const blk = JSON.parse(JSON.stringify(source)) as Step;
      blk.id = moved(blk.id);
      if (blk.within) blk.within.choice = moved(blk.within.choice);
      if (blk.next) blk.next = moved(blk.next);
      if (blk.branches) blk.branches = Object.fromEntries(Object.entries(blk.branches).map(([key, id]) => [key, moved(id)]));
      return blk;
    })
  }));
}

/** Removes jumps to a step that is being deleted. */
export function forgetStep(blocks: Step[], id: string): void {
  for (const blk of blocks) {
    if (blk.next === id) delete blk.next;
    for (const [key, target] of Object.entries(blk.branches || {})) if (target === id) delete blk.branches?.[key];
  }
}

/** Removes a step, everything inside it, and the jumps to them. */
export function removeStep(blocks: Step[], i: number): Step[] {
  const gone = blocks.filter((_, at) => at === i || isInside(blocks, at, i));
  const left = blocks.filter(blk => !gone.includes(blk));
  gone.forEach(blk => forgetStep(left, blk.id));
  return left;
}

/** Removes an answer. An option of an If goes together with the steps in it. */
export function dropOption(blocks: Step[], i: number, option: number): Step[] {
  const blk = blocks[i];
  let left = blocks;
  for (const step of blocks.filter((_, at) => isInside(blocks, at, i, option))) {
    if (left.includes(step)) left = removeStep(left, left.indexOf(step));
  }
  if (blk.type === 'choice') {
    for (const step of left) if (step.within?.choice === blk.id && step.within.option > option) step.within.option -= 1;
  }
  removeOption(blk, option);
  return left;
}

/** Copies a step with everything inside it, right after the original. */
export function duplicateStep(blocks: Step[], i: number, newId: () => string): Step[] {
  const [{ blocks: copies }] = copyModules([{ blocks: blocks.filter((_, at) => at === i || isInside(blocks, at, i)) }], newId);
  return arrange([...blocks.slice(0, i + 1), ...copies, ...blocks.slice(i + 1)]);
}

/** Swaps a step with the one before (-1) or after (1) it, together with everything inside. */
export function moveStep(blocks: Step[], i: number, by: number): Step[] {
  const near = siblings(blocks, i);
  const target = near[near.indexOf(i) + by];
  if (target === undefined) return blocks;
  const moved = [...blocks];
  [moved[i], moved[target]] = [moved[target], moved[i]];
  return arrange(moved);
}
