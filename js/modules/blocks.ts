/* How blocks look in the builder: a colour per type, and example texts shown in gray. No screen code here, so it can be tested on its own. */
import { tr } from '../i18n/i18n.ts';
import { asks, stepLabels } from './paths.ts';
import type { Step } from './paths.ts';

/** One colour per block type. The colours themselves are in css/modules.css (`.tone-…`). */
const TONES: Record<string, string> = {
  text: 'blue', steps: 'cyan', image: 'violet', video: 'red', audio: 'orange', checklist: 'green', quiz: 'yellow', multi: 'olive',
  match: 'teal', order: 'indigo', typed: 'brown', choice: 'pink', attachment: 'gray', ack: 'purple'
};
export const blockTone = (type: string) => `tone-${TONES[type] || 'blue'}`;

/** Turns example content into empty fields. The example stays visible in gray until someone types. */
export function emptied<T extends object>(example: T): T {
  return Object.fromEntries(Object.entries(example).map(([key, value]) => {
    if (typeof value === 'string') return [key, ''];
    if (key === 'options') return [key, value.map(() => '')];
    if (key === 'pairs') return [key, value.map(() => ({ left: '', right: '' }))];
    if (key === 'items' || key === 'answers') return [key, []];
    return [key, value];
  })) as T;
}

type Block = Step & { body?: string; mediaMeta?: string; media?: unknown };
const filled = (...texts: (string | undefined)[]) => texts.some(text => String(text || '').trim());

function isEmpty(blk: Block): boolean {
  if (asks(blk)) return !filled(blk.question, blk.title) || (blk.type === 'quiz' && !(blk.options || []).every(option => filled(option)));
  if (['steps', 'checklist'].includes(blk.type)) return !(blk.items || []).length;
  return !filled(blk.body, blk.mediaMeta) && !blk.media;
}

/** Why a training cannot be published yet: nobody wrote anything in one of its steps. */
export function emptyStep(blocks: Block[], typeName: (type: string) => string): string {
  const i = blocks.findIndex(isEmpty);
  return i < 0 ? '' : tr('Step {0} ({1}) is still empty. Fill it in or delete it.', stepLabels(blocks)[i], typeName(blocks[i].type));
}
