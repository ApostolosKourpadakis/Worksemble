/* The builder's path fields and path map. */
import { tr } from '../i18n/i18n.ts';
import { isExercise } from './exercise-logic.ts';
import { FINISH, afterChoice, asks, branchKeys, branching, hasPaths, isInside, pathTree, places, reachable, stepLabels } from './paths.ts';
import type { Step, TreeItem } from './paths.ts';
import { blockTone } from './blocks.ts';

interface ScreenTools { esc(text: unknown): string; icon(name: string, size: number): string }
const ui = () => (window as unknown as { Worksemble: { UI: ScreenTools } }).Worksemble.UI;
const esc = (text: unknown) => ui().esc(text);
const icon = (name: string, size: number) => ui().icon(name, size);

const stepName = (blocks: Step[], i: number) => (i >= blocks.length ? tr('Finish') : `${stepLabels(blocks)[i]}. ${blocks[i].title || ''}`);

function answerName(blk: Step, key: string): string {
  if (isExercise(blk)) return key === 'right' ? tr('Right answer') : tr('Wrong answer');
  return (blk.options || [])[Number(key)] || tr('Option {0}', Number(key) + 1);
}

/** Moves a step into an option of an If, or back out. Empty when there is nowhere to move it. */
export function placeField(blk: Step, blocks: Step[]): string {
  const i = blocks.findIndex(other => other.id === blk.id);
  const spots = blocks.flatMap((other, at) => (other.type !== 'choice' || at === i || isInside(blocks, at, i) ? []
    : (other.options || []).map((_, option) => ({ value: `${other.id}:${option}`, name: `${stepName(blocks, at)} → ${answerName(other, String(option))}` }))));
  if (!spots.length) return '';
  const now = blk.within ? `${blk.within.choice}:${blk.within.option}` : '';
  return `
    <div class="path-row">
      <span>${tr('This step belongs to')}</span>
      <select class="field" data-place-block="${esc(blk.id)}" aria-label="${tr('This step belongs to')}">
        <option value="">${tr('The main sequence')}</option>
        ${spots.map(spot => `<option value="${esc(spot.value)}" ${spot.value === now ? 'selected' : ''}>${esc(spot.name)}</option>`).join('')}
      </select>
    </div>`;
}

/** What happens after an option's last step, as shown under an If. */
export function continuesWith(blk: Step, blocks: Step[]): string {
  const i = blocks.findIndex(other => other.id === blk.id);
  return stepName(blocks, afterChoice(blocks, i));
}

/** "If … go to …, otherwise …" for one step. `blocks` are all steps in the order people see them. */
export function pathFields(blk: Step, blocks: Step[]): string {
  const i = blocks.findIndex(other => other.id === blk.id);
  const place = placeField(blk, blocks);
  const jumps = Object.keys(blk.branches || {}).length || blk.next;
  // An If holds its steps itself. The fields stay for one that was built with jumps.
  if (blk.type === 'choice' && !jumps) {
    return place && `<details class="path-fields" data-path-fields="${esc(blk.id)}" ${places(blocks, i).length ? 'open' : ''}><summary>${icon('arrowRight', 13)} ${tr('Paths')}</summary>${place}</details>`;
  }
  const select = (name: string, value: string | undefined, label: string, empty: string) => `
    <div class="path-row">
      <span>${esc(label)}</span>
      <select class="field" data-path-block="${esc(blk.id)}" data-path-key="${name}" aria-label="${esc(label)}">
        <option value="">${empty}</option>
        ${blocks.map((other, i) => (other.id === blk.id ? '' : `<option value="${esc(other.id)}" ${value === other.id ? 'selected' : ''}>→ ${esc(stepName(blocks, i))}</option>`)).join('')}
        <option value="${FINISH}" ${value === FINISH ? 'selected' : ''}>→ ${tr('Finish')}</option>
      </select>
    </div>`;
  return `
    <details class="path-fields" data-path-fields="${esc(blk.id)}" ${jumps ? 'open' : ''}>
      <summary>${icon('arrowRight', 13)} ${tr('Paths')}</summary>
      ${place}
      ${asks(blk) ? `
        ${branchKeys(blk).map(key => select(key, blk.branches?.[key], tr('If “{0}”', answerName(blk, key)), tr('Use “Otherwise”'))).join('')}
        ${select('next', blk.next, tr('Otherwise'), tr('Continue in order'))}
        ${blk.type === 'choice' ? '' : `<p>${tr('Without paths, people try again until they are right. With paths, every answer leads on; send people to an earlier step to make them try again.')}</p>`}
      ` : select('next', blk.next, tr('After this step'), tr('Continue in order'))}
    </details>`;
}

/** Shows changed names in the path fields and map without redrawing the field someone is typing in. */
export function refreshPaths(root: HTMLElement, blocks: Step[]): void {
  const map = root.querySelector('[data-path-map]');
  if (map) map.innerHTML = pathMap(blocks);
  root.querySelectorAll<HTMLDetailsElement>('[data-path-fields]').forEach(old => {
    const blk = blocks.find(step => step.id === old.dataset.pathFields);
    if (!blk) return;
    const { open } = old;
    old.insertAdjacentHTML('afterend', pathFields(blk, blocks));
    (old.nextElementSibling as HTMLDetailsElement).open = open;
    old.remove();
  });
  root.querySelectorAll<HTMLElement>('[data-continues]').forEach(el => {
    const blk = blocks.find(step => step.id === el.dataset.continues);
    if (blk) el.textContent = continuesWith(blk, blocks);
  });
}

/** The whole training as an "if … else if … otherwise" tree. */
export function pathMap(blocks: Step[]): string {
  if (!hasPaths(blocks)) {
    return blocks.length ? `<p class="path-tip">${icon('arrowRight', 14)} ${tr('Steps are shown in order. Add an “If” to give people 2 to 8 options, each with steps of its own.')}</p>` : '';
  }
  const labels = stepLabels(blocks);
  const step = (i: number, cls = '') => `<button type="button" class="path-step ${blockTone(blocks[i].type)} ${cls}" data-action="builder-show-block" data-id="${esc(blocks[i].id)}"><span class="step-badge">${labels[i]}</span><span>${esc(blocks[i].title)}</span></button>`;
  const items = (list: TreeItem[]): string => `<ul>${list.map(item => {
    if ('goto' in item) return `<li class="path-goto">${icon(item.goto >= blocks.length ? 'check' : 'arrowRight', 12)} ${item.goto >= blocks.length ? tr('Finish') : tr('Go to {0}', esc(stepName(blocks, item.goto)))}</li>`;
    const blk = blocks[item.index];
    return `<li>${step(item.index, branching(blocks, item.index) ? 'is-question' : '')}${(item.ways || []).map((way, n) => `
      <div class="path-way">
        <span class="path-if"><strong>${way.otherwise ? tr('Otherwise') : n ? tr('Else if') : tr('If')}</strong> ${way.keys.map(key => `“${esc(answerName(blk, key))}”`).join(` ${tr('or')} `)}</span>
        ${way.steps.length ? items(way.steps) : `<ul><li class="path-goto">${icon('arrowDown', 12)} ${tr('Continues below')}</li></ul>`}
      </div>`).join('')}</li>`;
  }).join('')}</ul>`;
  const reached = reachable(blocks);
  const lost = blocks.map((_, i) => i).filter(i => !reached.has(i));
  return `
    <div class="card path-map">
      <strong>${tr('Path map')}</strong>
      ${items(pathTree(blocks))}
      ${lost.length ? `<div class="path-lost"><span>${tr('No path leads to these steps:')}</span>${lost.map(i => step(i)).join('')}</div>` : ''}
    </div>`;
}
