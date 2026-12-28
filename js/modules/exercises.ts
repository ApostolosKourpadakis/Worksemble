/* Exercises in the training player (select several, match, put in order, type) and their editor. */
import { tr } from '../i18n/i18n.ts';
import { hasAnswer, isCorrect, shuffled } from './exercise-logic.ts';
import type { Answer, Exercise } from './exercise-logic.ts';
import { say } from './mentions.ts';
import { optionLetter } from './paths.ts';
import type { Step } from './paths.ts';

/** What happened to a question in this sitting. It is not saved. */
export interface Attempt { checked?: boolean; tries?: number; shown?: boolean; hint?: boolean; leadsOn?: boolean; side?: string; pick?: number }

interface ScreenTools { esc(text: unknown): string; icon(name: string, size: number): string }
const ui = () => (window as unknown as { Worksemble: { UI: ScreenTools } }).Worksemble.UI;
const esc = (text: unknown) => ui().esc(text);
const icon = (name: string, size: number) => ui().icon(name, size);
export const MAX_OPTIONS = 8;

export const EXERCISE_TYPES = [
  { type: 'multi', label: tr('Select Several'), icon: 'checkCircle', desc: tr('A question with more than one right answer') },
  { type: 'match', label: tr('Match Pairs'), icon: 'link', desc: tr('Connect each item with its partner') },
  { type: 'order', label: tr('Put in Order'), icon: 'list', desc: tr('Arrange steps in the right sequence') },
  { type: 'typed', label: tr('Type the Answer'), icon: 'edit', desc: tr('A short written answer, checked right away') }
];

export function defaultExercise(type: string): Partial<Exercise> | null {
  switch (type) {
    case 'multi':
      return { title: tr('Select every right answer'), question: tr('Which of these should you do before opening?'), options: [tr('Check the equipment'), tr('Skip the safety check'), tr('Read the handoff notes')], correct: [0, 2], explanation: '' };
    case 'match':
      return { title: tr('Match the pairs'), question: tr('Who do you contact in each case?'), pairs: [{ left: tr('Equipment fault'), right: tr('Maintenance') }, { left: tr('Unhappy customer'), right: tr('Team lead') }, { left: tr('Missing delivery'), right: tr('Supplier') }], explanation: '' };
    case 'order':
      return { title: tr('Put the steps in order'), question: tr('What is the right order?'), items: [tr('Prepare the station'), tr('Do the task'), tr('Check the result')], explanation: '' };
    case 'typed':
      return { title: tr('Type the answer'), question: tr('Which word completes the sentence? “Safety comes …”'), answers: [tr('first')], explanation: '' };
    default:
      return null;
  }
}

/* ------------------------------ player ------------------------------ */

const numbers = (answer: Answer | undefined): number[] => (Array.isArray(answer) ? answer : []);
const mark = (right: boolean) => (right ? 'correct' : 'wrong');

/** A button that changes the answer. `key` finds it again after the screen is redrawn. */
const choice = (blk: Exercise, does: string, index: number, html: string, { cls = '', attrs = '', locked = false } = {}) => `
  <button type="button" class="quiz-choice ${cls}" data-action="player-exercise" data-block="${esc(blk.id)}" data-does="${does}" data-index="${index}" data-key="${esc(blk.id)}-${does}-${index}" ${attrs} ${locked ? 'disabled' : ''}>${html}</button>`;

function multiView(blk: Exercise, answer: Answer | undefined, checked: boolean, locked: boolean) {
  const picked = numbers(answer);
  return `
    <p class="exercise-hint">${tr('Select all that apply')}</p>
    ${(blk.options || []).map((option, i) => {
      const on = picked.includes(i);
      return choice(blk, 'toggle', i, `<span class="exercise-box">${on ? icon('check', 13) : ''}</span><span class="grow">${say(option)}</span>`, {
        cls: on ? (checked ? mark((blk.correct || []).includes(i)) : 'selected') : '', attrs: `role="checkbox" aria-checked="${on}"`, locked
      });
    }).join('')}`;
}

function matchView(blk: Exercise, answer: Answer | undefined, attempt: Attempt, checked: boolean, locked: boolean) {
  const pairs = blk.pairs || [];
  const picks = pairs.map((_, i) => numbers(answer)[i] ?? -1);
  const button = (side: 'left' | 'right', i: number) => {
    const left = side === 'left' ? i : picks.indexOf(i);
    const paired = left >= 0 && picks[left] >= 0;
    const active = attempt.side === side && attempt.pick === i;
    const right = paired && pairs[picks[left]].right === pairs[left].right;
    return choice(blk, side, i, `<span class="step-badge">${paired ? left + 1 : ''}</span><span class="grow">${say(pairs[i][side])}</span>`, {
      cls: active ? 'selected' : paired ? (checked ? mark(right) : 'paired') : '', attrs: `aria-pressed="${active || paired}"`, locked
    });
  };
  return `
    <p class="exercise-hint">${tr('Tap an item, then tap its partner. Tap a pair again to separate it.')}</p>
    <div class="exercise-match">
      <div>${pairs.map((_, i) => button('left', i)).join('')}</div>
      <div>${shuffled(pairs.length, blk.id).map(i => button('right', i)).join('')}</div>
    </div>`;
}

function orderView(blk: Exercise, answer: Answer | undefined, checked: boolean, locked: boolean) {
  const items = blk.items || [];
  const placed = numbers(answer).filter(i => i < items.length);
  const left = shuffled(items.length, blk.id).filter(i => !placed.includes(i));
  return `
    <p class="exercise-hint">${tr('Tap the steps in the right order. Tap a placed step to take it back.')}</p>
    <div class="exercise-order">
      ${placed.map((i, place) => choice(blk, 'unplace', i, `<span class="step-badge">${place + 1}</span><span class="grow">${say(items[i])}</span>`, { cls: checked ? mark(items[i] === items[place]) : 'selected', locked })).join('')
        || `<span class="exercise-empty">${tr('Your order appears here')}</span>`}
    </div>
    ${left.map(i => choice(blk, 'place', i, `<span class="grow">${say(items[i])}</span>`, { locked })).join('')}`;
}

function typedView(blk: Exercise, answer: Answer | undefined, checked: boolean, right: boolean, locked: boolean) {
  return `
    <input class="field exercise-input ${checked ? mark(right) : ''}" data-exercise-text="${esc(blk.id)}" data-key="${esc(blk.id)}-text" value="${esc(typeof answer === 'string' ? answer : '')}"
      maxlength="200" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${tr('Type your answer')}" aria-label="${tr('Your answer')}" ${locked ? 'disabled' : ''}>`;
}

function solution(blk: Exercise): string {
  const lines = blk.type === 'multi' ? (blk.correct || []).map(i => (blk.options || [])[i])
    : blk.type === 'match' ? (blk.pairs || []).map(pair => `${pair.left} → ${pair.right}`)
      : blk.type === 'order' ? (blk.items || []).map((item, i) => `${i + 1}. ${item}`)
        : [(blk.answers || [])[0]];
  return lines.map(line => `<div>${say(line)}</div>`).join('');
}

/** Tells people how they did. Also used by the single-answer quiz. */
export function feedback(blk: Exercise, right: boolean, attempt: Attempt = {}): string {
  return `
    <div class="answer-feedback ${mark(right)}" role="status">
      ${icon(right ? 'checkCircle' : 'rotate', 20)}
      <div class="grow">
        <strong>${right ? tr('Correct!') : attempt.leadsOn ? tr('Not quite. Continue to see what comes next, or try again.') : tr('Not quite. Have another try.')}</strong>
        ${right && blk.explanation ? `<div>${say(blk.explanation)}</div>` : ''}
        ${!right && attempt.shown ? `<div class="exercise-solution"><strong>${tr('The right answer')}</strong>${solution(blk)}</div>` : ''}
      </div>
      ${!right && !attempt.shown && (attempt.tries || 0) >= 2 ? `<button type="button" class="btn sm secondary" data-action="player-exercise" data-block="${esc(blk.id)}" data-does="show" data-key="${esc(blk.id)}-show">${tr('Show the answer')}</button>` : ''}
    </div>`;
}

export function exerciseView(blk: Exercise, answer: Answer | undefined, attempt: Attempt = {}, locked = false): string {
  const checked = locked || !!attempt.checked;
  const right = isCorrect(blk, answer);
  const body = blk.type === 'multi' ? multiView(blk, answer, checked, locked)
    : blk.type === 'match' ? matchView(blk, answer, attempt, checked, locked)
      : blk.type === 'order' ? orderView(blk, answer, checked, locked)
        : typedView(blk, answer, checked, right, locked);
  return `
    <div class="exercise" role="group" aria-label="${esc(blk.question || blk.title)}">
      <p class="exercise-question">${say(blk.question)}</p>
      ${body}
      ${checked ? feedback(blk, right, attempt) : ''}
      ${attempt.hint && !checked ? `<p class="exercise-hint is-error" role="status">${tr('Finish your answer first.')}</p>` : ''}
      ${checked ? '' : `<button type="button" class="btn exercise-check" data-action="player-exercise" data-block="${esc(blk.id)}" data-does="check" data-key="${esc(blk.id)}-check">${tr('Check answer')}</button>`}
    </div>`;
}

/** Applies one tap. Returns the new answer; `attempt` is updated in place. */
export function answerExercise(blk: Exercise, answer: Answer | undefined, attempt: Attempt, does: string, index: number): Answer | undefined {
  if (does === 'show') {
    attempt.shown = true;
    return answer;
  }
  if (does === 'check') {
    attempt.hint = !hasAnswer(blk, answer);
    if (!attempt.hint) {
      attempt.checked = true;
      if (!isCorrect(blk, answer)) attempt.tries = (attempt.tries || 0) + 1;
    }
    return answer;
  }
  attempt.checked = false;
  attempt.hint = false;
  const current = numbers(answer);
  if (does === 'toggle') return current.includes(index) ? current.filter(i => i !== index) : [...current, index].sort((a, b) => a - b);
  if (does === 'place') return current.includes(index) ? current : [...current, index];
  if (does === 'unplace') return current.filter(i => i !== index);

  // Match: a second tap on the other side makes a pair.
  const picks = (blk.pairs || []).map((_, i) => current[i] ?? -1);
  const pairedLeft = does === 'left' ? (picks[index] >= 0 ? index : -1) : picks.indexOf(index);
  const waiting = attempt.side && attempt.side !== does ? attempt.pick : undefined;
  if (pairedLeft >= 0) {
    picks[pairedLeft] = -1;
    if (waiting === undefined) {
      attempt.side = undefined;
      return picks;
    }
  }
  if (waiting === undefined) {
    const again = attempt.side === does && attempt.pick === index;
    attempt.side = again ? undefined : does;
    attempt.pick = index;
    return picks;
  }
  picks[does === 'left' ? index : waiting] = does === 'left' ? waiting : index;
  attempt.side = undefined;
  return picks;
}

/* ------------------------------ editor ------------------------------ */

const field = (label: string, control: string) => `<div class="field-block" style="margin-bottom:10px"><label class="field-label">${label}</label>${control}</div>`;
const input = (idx: number, attrs: string, value: unknown, placeholder = '') =>
  `<input class="field" data-block-idx="${idx}" ${attrs} value="${esc(value || '')}" placeholder="${placeholder}" aria-label="${placeholder}">`;
const lines = (idx: number, name: string, values: string[] | undefined, example: string[] = []) =>
  `<textarea class="field" style="min-height:76px" data-block-idx="${idx}" data-block-field="${name}" placeholder="${esc(example.join('\n'))}">${esc((values || []).join('\n'))}</textarea>`;

export const removeRow = (idx: number, index: number, what: string, few: boolean) =>
  `<button type="button" class="icon-btn" data-action="builder-remove-row" data-idx="${idx}" data-row="${index}" title="${what}" aria-label="${what}" ${few ? 'disabled' : ''}>${icon('trash', 14)}</button>`;
export const addRow = (idx: number, count: number, label: string) =>
  `<button type="button" class="btn sm secondary" data-action="builder-add-row" data-idx="${idx}" ${count >= MAX_OPTIONS ? 'disabled' : ''}>${icon('plus', 13)} ${label}</button>`;
export const explanationField = (blk: Exercise, idx: number) =>
  `<div style="margin-top:12px">${field(tr('Explanation (optional) — shown after the right answer'), input(idx, 'data-block-field="explanation" maxlength="500"', blk.explanation, tr('Why is this right?')))}</div>`;

/** An If: every option with the steps it opens. `inside(option)` draws those steps. */
export function choiceEditor(blk: Step, idx: number, types: { type: string; label: string }[], next: string, inside: (option: number) => string, example: Partial<Step>): string {
  const options = blk.options || [];
  return field(tr('Question'), input(idx, 'data-block-field="question"', blk.question, esc(example.question))) + `
    <label class="field-label">${tr('Options (2 to 8). Each one opens its own steps')}</label>
    ${options.map((option, i) => `
      <section class="if-option" data-if-option="${i}" aria-label="${tr('Option {0}', i + 1)}">
        <div class="row">
          <span class="path-if"><span class="option-letter">${optionLetter(i)}</span><strong>${tr('If')}</strong></span>
          ${input(idx, `data-block-opt="${i}"`, option, esc(example.options?.[i]) || tr('Option {0}', i + 1))}
          ${removeRow(idx, i, tr('Remove option {0}', i + 1), options.length <= 2)}
        </div>
        ${inside(i) || `<p class="path-tip">${tr('No steps yet: this option goes straight on.')}</p>`}
        <select class="field if-add" data-action="builder-add-inside" data-id="${esc(blk.id)}" data-option="${i}" aria-label="${tr('Add a step to option {0}', i + 1)}">
          <option value="">${tr('+ Add a step to this option…')}</option>
          ${types.map(({ type, label }) => `<option value="${type}">${label}</option>`).join('')}
        </select>
      </section>`).join('')}
    ${addRow(idx, options.length, tr('Add option'))}
    <label class="if-once"><input type="checkbox" data-action="builder-if-back" data-idx="${idx}" ${blk.once ? '' : 'checked'}> <span>${tr('After an option, let people go back and open another one')}</span></label>
    <p class="path-tip">${tr('After an option, the training continues with:')} <strong data-continues="${esc(blk.id)}">${esc(next)}</strong></p>`;
}

export function exerciseEditor(blk: Exercise, idx: number): string {
  const options = blk.options || [];
  const pairs = blk.pairs || [];
  const example = defaultExercise(blk.type) || {};
  const body = blk.type === 'multi' ? `
      <label class="field-label">${tr('Options (tick every right answer)')}</label>
      ${options.map((option, i) => `
        <div class="row" style="margin-bottom:7px">
          <input type="checkbox" ${(blk.correct || []).includes(i) ? 'checked' : ''} data-action="builder-multi-correct" data-idx="${idx}" data-opt="${i}" aria-label="${tr('Mark option {0} as correct', i + 1)}">
          ${input(idx, `data-block-opt="${i}"`, option, esc(example.options?.[i]) || tr('Option {0}', i + 1))}
          ${removeRow(idx, i, tr('Remove option {0}', i + 1), options.length <= 2)}
        </div>`).join('')}
      ${addRow(idx, options.length, tr('Add option'))}`
    : blk.type === 'match' ? `
      <label class="field-label">${tr('Pairs (the right side is mixed up for employees)')}</label>
      ${pairs.map((pair, i) => `
        <div class="row" style="margin-bottom:7px">
          ${input(idx, `data-pair="${i}" data-side="left"`, pair.left, esc(example.pairs?.[i]?.left) || tr('Item {0}', i + 1))}
          ${input(idx, `data-pair="${i}" data-side="right"`, pair.right, esc(example.pairs?.[i]?.right) || tr('Partner {0}', i + 1))}
          ${removeRow(idx, i, tr('Remove pair {0}', i + 1), pairs.length <= 2)}
        </div>`).join('')}
      ${addRow(idx, pairs.length, tr('Add pair'))}`
      : blk.type === 'order' ? field(tr('Steps in the right order, one per line (mixed up for employees)'), lines(idx, 'itemsText', blk.items, example.items))
        : field(tr('Accepted answers, one per line (capitals, accents and end punctuation are ignored)'), lines(idx, 'answersText', blk.answers, example.answers));
  return field(tr('Question'), input(idx, 'data-block-field="question"', blk.question, esc(example.question))) + body + explanationField(blk, idx);
}
