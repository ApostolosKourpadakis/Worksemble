/* Movement and celebrations in the training player.
 *
 * Every action redraws the whole screen, so nothing can be animated in the drawing code. Instead `withEffects` looks at the
 * training before and after an action and plays what fits the difference. Devices set to reduce motion get no movement. */
import { tr } from '../i18n/i18n.ts';
import { cleanLook, score, stepState } from './look.ts';
import type { Attempts, Look } from './look.ts';
import type { PlayerRecord, Step } from './paths.ts';

export interface Playing { blocks: Step[]; look?: unknown }
interface PlayerUi {
  playerIndex?: number;
  playerHistory?: number[];
  playerHub?: unknown;
  playerAttempts?: Attempts;
  playerStreak?: number;
  playerRight?: Record<string, boolean>;
}

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------ transitions ------------------------------ */

function frames(motion: string, side: number): Keyframe[] {
  switch (motion) {
    case 'slide': return [{ transform: `translateX(${side * 70}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }];
    case 'fade': return [{ opacity: 0 }, { opacity: 1 }];
    case 'zoom': return [{ transform: `scale(${side > 0 ? 0.86 : 1.1})`, opacity: 0 }, { transform: 'none', opacity: 1 }];
    case 'flip': return [{ transform: `perspective(1100px) rotateY(${side * 65}deg)`, opacity: 0 }, { transform: 'perspective(1100px) rotateY(0)', opacity: 1 }];
    default: return [];
  }
}

export function playMotion(el: Element | null, motion: string, side = 1): void {
  const steps = frames(motion, side);
  if (el && steps.length && !calm()) el.animate(steps, { duration: motion === 'flip' ? 480 : 340, easing: 'cubic-bezier(.2,.8,.2,1)' });
}

/* ------------------------------ celebrations ------------------------------ */

/** On the page itself, not in the app's screen, so that redrawing does not remove it. */
function layer(): HTMLElement {
  let el = document.getElementById('effects');
  if (!el) {
    el = document.createElement('div');
    el.id = 'effects';
    el.setAttribute('aria-hidden', 'true');
    document.body.append(el);
  }
  return el;
}

const between = (from: number, to: number) => from + Math.random() * (to - from);
const PAPER = ['#2857C5', '#F2C94C', '#E45B55', '#1FA971', '#8B5CF6'];

/** Paper falling after a burst from a point on the screen. */
export function confetti(x = window.innerWidth / 2, y = window.innerHeight * 0.4, pieces = 90): void {
  if (calm()) return;
  const reach = Math.min(window.innerWidth * 0.6, 420) * (pieces > 40 ? 1 : 0.4);
  for (let i = 0; i < pieces; i += 1) {
    const el = document.createElement('i');
    el.className = 'confetti';
    el.style.cssText = `left:${x}px;top:${y}px;background:${PAPER[i % PAPER.length]};${i % 3 ? '' : 'border-radius:50%'}`;
    layer().append(el);
    const across = between(-reach, reach);
    const up = between(-reach, -reach * 0.2);
    const flight = el.animate([
      { transform: 'translate(0,0) rotate(0)', opacity: 1 },
      { transform: `translate(${across * 0.8}px,${up}px) rotate(${between(-360, 360)}deg)`, opacity: 1, offset: 0.35, easing: 'ease-in' },
      { transform: `translate(${across}px,${pieces > 40 ? window.innerHeight * 0.7 : 90}px) rotate(${between(-900, 900)}deg)`, opacity: 0 }
    ], { duration: pieces > 40 ? between(1700, 2900) : between(700, 1100), easing: 'ease-out', fill: 'forwards' });
    flight.onfinish = () => el.remove();
  }
}

/** A short text that rises from the points. */
function rise(text: string, near: Element | null): void {
  const box = near?.getBoundingClientRect();
  const el = document.createElement('span');
  el.className = 'points-rise';
  el.textContent = text;
  layer().append(el);
  const left = box ? box.left + box.width / 2 : window.innerWidth / 2;
  const half = el.offsetWidth / 2 + 8;
  el.style.left = `${Math.min(window.innerWidth - half, Math.max(half, left))}px`;
  el.style.top = `${Math.max(16, (box?.top ?? 120) - 6)}px`;
  if (!calm()) {
    el.animate([{ transform: 'translate(-50%,8px) scale(.7)', opacity: 0 }, { transform: 'translate(-50%,-14px) scale(1.1)', opacity: 1, offset: 0.25 }, { transform: 'translate(-50%,-22px)', opacity: 1, offset: 0.75 }, { transform: 'translate(-50%,-44px)', opacity: 0 }],
      { duration: 1500, easing: 'ease-out', fill: 'forwards' });
  }
  setTimeout(() => el.remove(), 1500);
}

/* ------------------------------ what happened ------------------------------ */

interface Moment { place: string; depth: number; id: string; state: string; answer: string; points: number; progress: string; finish: boolean }

function moment(screen: HTMLElement, ui: PlayerUi, trn: Playing, record: PlayerRecord): Moment {
  const index = Math.min(Number(ui.playerIndex) || 0, trn.blocks.length);
  const blk = trn.blocks[index];
  const checked = !!(blk && ui.playerAttempts?.[blk.id]?.checked);
  return {
    place: `${index}${ui.playerHub ? '+' : ''}`,
    depth: (ui.playerHistory || []).length + (ui.playerHub ? 0.5 : 0),
    id: blk?.id || '',
    state: stepState(blk, record, checked),
    answer: JSON.stringify([blk && record.quizDraft?.[blk.id], checked]),
    points: score(trn.blocks, record, ui.playerAttempts, index).points,
    progress: screen.querySelector<HTMLElement>('[data-player-progress]')?.style.width || '',
    finish: index >= trn.blocks.length
  };
}

let running = false;

/** Runs one action in the player and plays what fits its result. `find` gives the training on screen and its answers. */
export function withEffects(screen: HTMLElement, ui: PlayerUi, find: () => { trn: Playing; record: PlayerRecord; preview: boolean } | null, action: () => void): void {
  const found = running ? null : find();
  if (!found) {
    action();
    return;
  }
  const before = moment(screen, ui, found.trn, found.record);
  running = true;
  try { action(); } finally { running = false; }
  const now = find();
  if (!now) return;
  const after = moment(screen, ui, now.trn, now.record);
  play(screen, ui, before, after, cleanLook(now.trn.look), now.preview);
}

function play(screen: HTMLElement, ui: PlayerUi, before: Moment, after: Moment, look: Look, preview: boolean): void {
  const card = screen.querySelector('.crossroads .player-block-card') || screen.querySelector('.player-slide:not([inert]) .player-block-card');
  const badge = screen.querySelector('[data-points]');

  if (after.place !== before.place) {
    playMotion(card, look.motion, after.depth >= before.depth ? 1 : -1);
    const bar = screen.querySelector<HTMLElement>('[data-player-progress]');
    if (bar && before.progress && !calm()) bar.animate([{ width: before.progress }, { width: bar.style.width }], { duration: 400, easing: 'ease-out' });
    if (after.finish && preview && look.celebrate) confetti();
  } else if (after.id === before.id && after.state && (after.state !== before.state || after.answer !== before.answer)) {
    const first = !ui.playerRight?.[after.id];
    if (after.state === 'wrong') {
      ui.playerStreak = 0;
      if (look.celebrate && !calm()) card?.animate([0, -7, 6, -4, 2, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 340 });
    } else {
      if (after.state === 'right' && first) {
        ui.playerStreak = (ui.playerStreak || 0) + 1;
        (ui.playerRight ||= {})[after.id] = true;
      }
      if (look.celebrate && after.state === 'right' && first) {
        const mark = (card?.querySelector('.answer-feedback') || card)?.getBoundingClientRect();
        if (mark) confetti(mark.left + mark.width / 2, Math.min(mark.top, window.innerHeight - 40), 18);
        const streak = ui.playerStreak || 0;
        if (streak >= 3) rise(tr('{0} right in a row!', streak), card);
      }
    }
  }
  if (look.points && after.points > before.points) {
    rise(`+${after.points - before.points}`, badge);
    if (badge && !calm()) badge.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 380 });
  }
}
