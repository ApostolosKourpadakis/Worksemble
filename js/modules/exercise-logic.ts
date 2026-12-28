/* What counts as a right answer. No screen code here, so it can be tested on its own. */
import { tr } from '../i18n/i18n.ts';

export interface Pair { left: string; right: string }
export interface Exercise {
  id: string;
  type: string;
  title?: string;
  question?: string;
  explanation?: string;
  options?: string[]; // quiz, multi, choice
  correctIndex?: number; // quiz
  correct?: number[]; // multi
  branches?: Record<string, string>; // see paths.ts
  pairs?: Pair[]; // match
  items?: string[]; // order: stored in the right order
  answers?: string[]; // typed: every accepted answer
}
/** quiz: option. multi: options. match: the right side chosen for each left side (-1: none yet). order: items. typed: text. */
export type Answer = number | number[] | string;

export const EXERCISES = ['multi', 'match', 'order', 'typed'];
export const isExercise = (blk: { type: string }) => EXERCISES.includes(blk.type);
export const isQuestion = (blk: { type: string }) => blk.type === 'quiz' || isExercise(blk);

/** Ignores capitals, accents, extra spaces and punctuation at the ends: "Στάση!" matches "στάση". */
export function plainText(value: unknown): string {
  const text = String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ς/g, 'σ').replace(/\s+/g, ' ').trim();
  return text.replace(/^[.,;:!?·"'«»“”‘’\s]+|[.,;:!?·"'«»“”‘’\s]+$/g, '') || text;
}

const list = (value: Answer | undefined): number[] => (Array.isArray(value) ? value : []);
const count = (items: unknown[] | undefined) => (items || []).map((_, i) => i);
const sameTexts = (picked: number[], texts: string[]) =>
  picked.length === texts.length && new Set(picked).size === texts.length && picked.every((pick, i) => texts[pick] === texts[i]);

/** The answer the workspace's private answer key stores. The security rules require exactly this value. */
export function answerKey(blk: Exercise): Answer | undefined {
  switch (blk.type) {
    case 'quiz': return blk.correctIndex;
    case 'multi': return [...(blk.correct || [])].sort((a, b) => a - b);
    case 'match': return count(blk.pairs);
    case 'order': return count(blk.items);
    case 'typed': return plainText((blk.answers || [])[0]);
    default: return undefined;
  }
}

export function hasAnswer(blk: Exercise, answer: Answer | undefined): boolean {
  switch (blk.type) {
    case 'quiz': return typeof answer === 'number';
    case 'multi': return list(answer).length > 0;
    case 'match': return list(answer).length === (blk.pairs || []).length && list(answer).every(pick => pick >= 0);
    case 'order': return list(answer).length === (blk.items || []).length;
    default: return plainText(answer) !== '';
  }
}

export function isCorrect(blk: Exercise, answer: Answer | undefined): boolean {
  if (!hasAnswer(blk, answer)) return false;
  switch (blk.type) {
    case 'quiz': return answer === blk.correctIndex;
    case 'multi': return String([...list(answer)].sort((a, b) => a - b)) === String(answerKey(blk));
    // Two identical texts are interchangeable.
    case 'match': return sameTexts(list(answer), (blk.pairs || []).map(pair => pair.right));
    case 'order': return sameTexts(list(answer), blk.items || []);
    default: return (blk.answers || []).some(accepted => plainText(accepted) === plainText(answer));
  }
}

/** Mixed up, but the same way every time, and never in the right order. */
export function shuffled(length: number, seed: string): number[] {
  const order = Array.from({ length }, (_, i) => i);
  let state = 7;
  for (const char of seed) state = (state * 31 + char.charCodeAt(0)) >>> 0;
  for (let i = length - 1; i > 0; i -= 1) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    const j = (state >>> 16) % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  if (order.every((value, i) => value === i)) order.push(...order.splice(0, 1));
  return order;
}

/** Removes an option and keeps the right answers and jumps attached to the options they belong to. */
export function removeOption(blk: Exercise, index: number): void {
  const moved = (i: number) => (i > index ? i - 1 : i);
  blk.options = (blk.options || []).filter((_, i) => i !== index);
  if (blk.correct) blk.correct = blk.correct.filter(i => i !== index).map(moved);
  if (typeof blk.correctIndex === 'number') blk.correctIndex = blk.correctIndex === index ? 0 : moved(blk.correctIndex);
  if (blk.branches) {
    blk.branches = Object.fromEntries(Object.entries(blk.branches)
      .filter(([i]) => Number(i) !== index).map(([i, target]) => [String(moved(Number(i))), target]));
  }
}

/** What still has to be filled in before people can answer it. Empty when it is ready. */
export function exerciseProblem(blk: Exercise): string {
  const blank = (texts: string[]) => texts.some(text => !String(text || '').trim());
  switch (blk.type) {
    case 'choice':
    case 'multi':
      if ((blk.options || []).length < 2) return tr('add at least two options');
      if (blank(blk.options || [])) return tr('fill in or remove the empty options');
      return blk.type === 'choice' || (blk.correct || []).length ? '' : tr('mark at least one right answer');
    case 'match':
      if ((blk.pairs || []).length < 2) return tr('add at least two pairs');
      return blank((blk.pairs || []).flatMap(pair => [pair.left, pair.right])) ? tr('fill in or remove the empty pairs') : '';
    case 'order':
      return new Set(blk.items || []).size < 2 ? tr('add at least two different steps') : '';
    case 'typed':
      return plainText((blk.answers || [])[0]) ? '' : tr('add at least one accepted answer');
    default:
      return '';
  }
}
