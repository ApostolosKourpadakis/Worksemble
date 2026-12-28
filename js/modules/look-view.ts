/* Screens for the look of a training: its picture on cards, the settings in the builder, and the finish. */
import { tr } from '../i18n/i18n.ts';
import { cleanLook, COLORS, ICONS, MOTIONS } from './look.ts';
import type { Score } from './look.ts';

interface ScreenTools { esc(text: unknown): string; icon(name: string, size: number): string }
const ui = () => (window as unknown as { Worksemble: { UI: ScreenTools } }).Worksemble.UI;
const esc = (text: unknown) => ui().esc(text);
const icon = (name: string, size: number) => ui().icon(name, size);

/** Gives an element the colour of the training. */
export const lookClass = (trn: { look?: unknown }) => `look-${cleanLook(trn.look).color}`;
/** The training's icon on its colour. */
export const lookMark = (trn: { look?: unknown }, size = 40) =>
  `<span class="look-mark ${lookClass(trn)}" style="width:${size}px;height:${size}px">${icon(cleanLook(trn.look).icon, Math.round(size / 2))}</span>`;

export const pointsBadge = (points: number) =>
  `<span class="badge yellow" data-points>${icon('award', 13)} ${points === 1 ? tr('{0} point', points) : tr('{0} points', points)}</span>`;

export function lookEditor(draft: { look?: unknown; title?: string }): string {
  const look = cleanLook(draft.look);
  const pick = (key: string, value: string, on: boolean, html: string, cls = 'pill-btn', label = '') =>
    `<button type="button" class="${cls} ${on ? 'active' : ''}" data-action="builder-look" data-look="${key}" data-value="${value}" aria-pressed="${on}" ${label ? `aria-label="${label}" title="${label}"` : ''}>${html}</button>`;
  const onOff = (key: 'celebrate' | 'points', title: string, text: string) => `
    <label class="checklist-item">
      <input type="checkbox" data-look-switch="${key}" ${look[key] ? 'checked' : ''}>
      <span><strong>${title}</strong><small class="look-hint">${text}</small></span>
    </label>`;
  return `
    <div class="card look-editor">
      <div class="card-head">
        <div>
          <h3>${tr('Look and effects')}</h3>
          <p>${tr('Give this training its own character. You see it all in the preview.')}</p>
        </div>
      </div>
      <div class="look-columns">
        <div>
          <span class="field-label" id="look-color">${tr('Color')}</span>
          <div class="look-row" role="group" aria-labelledby="look-color">
            ${COLORS.map(color => pick('color', color.id, look.color === color.id, look.color === color.id ? icon('check', 15) : '', `look-swatch look-${color.id}`, color.label)).join('')}
          </div>
          <span class="field-label" id="look-icon">${tr('Icon')}</span>
          <div class="look-row" role="group" aria-labelledby="look-icon">
            ${ICONS.map(item => pick('icon', item.id, look.icon === item.id, icon(item.id, 17), 'look-icon', item.label)).join('')}
          </div>
          <span class="field-label" id="look-motion">${tr('Between steps')}</span>
          <div class="look-row" role="group" aria-labelledby="look-motion">
            ${MOTIONS.map(motion => pick('motion', motion.id, look.motion === motion.id, motion.label)).join('')}
          </div>
        </div>
        <div class="look-sample ${lookClass(draft)}" data-look-sample>
          ${lookMark(draft, 46)}
          <strong>${esc(draft.title || tr('Untitled Module'))}</strong>
          <span class="look-sample-bar"><span></span></span>
        </div>
      </div>
      ${onOff('celebrate', tr('Celebrations'), tr('Confetti for right answers and for finishing, and a small shake for a wrong one.'))}
      ${onOff('points', tr('Points while learning'), tr('10 points for each right answer, 5 for each finished checklist or confirmation.'))}
    </div>`;
}

export interface Finished extends Score { title: string; look?: unknown; nextId?: string; nextTitle?: string }

/** Shown once, right after a training is completed. */
export function finishedModal(done: Finished): string {
  const look = cleanLook(done.look);
  const fact = (value: string, label: string) => `<div><strong>${value}</strong><small>${label}</small></div>`;
  return `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal finished ${lookClass(done)}" role="dialog" aria-modal="true" aria-labelledby="finished-title">
        <span class="finished-mark">${icon('award', 40)}</span>
        <h2 id="finished-title">${tr('Well done!')}</h2>
        <p>${tr('You completed “{0}”.', esc(done.title))}</p>
        ${look.points || done.questions ? `
          <div class="finished-facts">
            ${look.points ? fact(String(done.points), tr('points')) : ''}
            ${done.questions ? fact(tr('{0} of {1}', done.right, done.questions), tr('right answers')) : ''}
          </div>` : ''}
        <div class="finished-actions">
          ${done.nextId ? `<button type="button" class="btn full" data-action="start-training" data-id="${esc(done.nextId)}">${tr('Next: {0}', esc(done.nextTitle))} ${icon('arrowRight', 15)}</button>` : ''}
          <button type="button" class="btn secondary full" data-action="close-modal">${tr('Back to my trainings')}</button>
        </div>
      </div>
    </div>`;
}
