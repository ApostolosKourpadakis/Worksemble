/* The look of a training, and the points people collect while they learn. No screen code here, so it can be tested on its own. */
import { tr } from '../i18n/i18n.ts';
import { isCorrect, isExercise, isQuestion } from './exercise-logic.ts';
import { stepChecks, walk } from './paths.ts';
import type { PlayerRecord, Step } from './paths.ts';

export interface Look { color: string; icon: string; motion: string; celebrate: boolean; points: boolean }

/** The colours themselves are in css/modules.css (`.look-…`). */
export const COLORS = [
  { id: 'blue', label: tr('Blue') }, { id: 'teal', label: tr('Teal') }, { id: 'green', label: tr('Green') },
  { id: 'purple', label: tr('Purple') }, { id: 'pink', label: tr('Pink') }, { id: 'orange', label: tr('Orange') }
];
/** Names from js/icons.js. */
export const ICONS = [
  { id: 'training', label: tr('Learning') }, { id: 'shield', label: tr('Safety') }, { id: 'personnel', label: tr('People') },
  { id: 'chatroom', label: tr('Communication') }, { id: 'building', label: tr('Workplace') }, { id: 'settings', label: tr('Equipment') },
  { id: 'growth', label: tr('Growth') }, { id: 'award', label: tr('Award') }
];
export const MOTIONS = [
  { id: 'slide', label: tr('Slide') }, { id: 'fade', label: tr('Fade') }, { id: 'zoom', label: tr('Zoom') },
  { id: 'flip', label: tr('Flip') }, { id: 'none', label: tr('None') }
];

const known = (list: { id: string }[], id: unknown) => (list.some(item => item.id === id) ? id as string : list[0].id);

/** A complete, valid look. Trainings saved before looks existed get the standard one. */
export function cleanLook(value: unknown): Look {
  const look = (value && typeof value === 'object' ? value : {}) as Partial<Look>;
  return { color: known(COLORS, look.color), icon: known(ICONS, look.icon), motion: known(MOTIONS, look.motion), celebrate: look.celebrate !== false, points: look.points !== false };
}

export const POINTS = { right: 10, done: 5 };

export type Attempts = Record<string, { checked?: boolean } | undefined>;

/** How the answer to a step stands: '' while it is open. An exercise only counts once it has been checked. */
export function stepState(blk: Step | undefined, record: PlayerRecord, checked: boolean): '' | 'right' | 'wrong' | 'done' {
  if (!blk) return '';
  if (isQuestion(blk)) {
    const answer = record.quizDraft?.[blk.id];
    if (answer === undefined || (isExercise(blk) && !checked)) return '';
    return isCorrect(blk, answer) ? 'right' : 'wrong';
  }
  const checks = stepChecks(blk);
  return checks.length && checks.every(key => record.checkedBlocks?.[key]) ? 'done' : '';
}

export interface Score { points: number; right: number; questions: number }

/** Points on the path taken so far. They follow from the saved answers, so they cannot be collected twice.
 *  `current` is the step on screen: its points must not give away an answer that was not checked yet. */
export function score(blocks: Step[], record: PlayerRecord, attempts: Attempts = {}, current = -1): Score {
  const result = { points: 0, right: 0, questions: 0 };
  for (const i of walk(blocks, record).steps) {
    const state = stepState(blocks[i], record, i !== current || !!attempts[blocks[i].id]?.checked);
    if (isQuestion(blocks[i])) result.questions += 1;
    if (state === 'right') {
      result.right += 1;
      result.points += POINTS.right;
    } else if (state === 'done') result.points += POINTS.done;
  }
  return result;
}
