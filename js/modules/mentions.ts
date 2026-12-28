/* "@Name" in texts. A mention is saved as plain text, so it stays readable everywhere. No screen code here, so it can be tested on its own. */

export interface Person { id: string; name: string; status?: string }

const escapeHtml = (text: unknown) => String(text ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] as string);

/** Finds "@Name" for these people; the longest name wins, so "@Ann Lee" is not taken for "@Ann". */
function pattern(people: Person[]): RegExp | null {
  const names = [...new Set(people.map(person => person.name.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!names.length) return null;
  const any = names.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return new RegExp(`(^|[^\\p{L}\\p{N}.])@(${any})(?![\\p{L}\\p{N}])`, 'giu');
}

/** Who is mentioned in a text. */
export function mentioned(text: unknown, people: Person[]): Person[] {
  const find = pattern(people);
  if (!find) return [];
  const names = new Set([...String(text ?? '').matchAll(find)].map(match => match[2].toLowerCase()));
  return people.filter(person => names.has(person.name.trim().toLowerCase()));
}

/** A text as safe HTML, with the mentions marked. */
export function markMentions(text: unknown, people: Person[]): string {
  const source = String(text ?? '');
  const find = source.includes('@') ? pattern(people) : null;
  if (!find) return escapeHtml(source);
  let html = '';
  let from = 0;
  for (const match of source.matchAll(find)) {
    html += `${escapeHtml(source.slice(from, match.index) + match[1])}<span class="mention">@${escapeHtml(match[2])}</span>`;
    from = match.index + match[0].length;
  }
  return html + escapeHtml(source.slice(from));
}

/** What someone is typing after an "@", just before the cursor. Null when they are not mentioning anyone. */
export function typedMention(text: string, caret: number): { from: number; query: string } | null {
  const match = /(?:^|[^\p{L}\p{N}.])@([^\n@]{0,40})$/u.exec(text.slice(0, caret));
  return match ? { from: caret - match[1].length - 1, query: match[1] } : null;
}

interface App { Store: { getState(): { employees?: Person[] } } }
/** A text written by people, as safe HTML with the mentions of this workspace marked. */
export const say = (text: unknown): string =>
  markMentions(text, (globalThis as unknown as { window?: { Worksemble?: App } }).window?.Worksemble?.Store?.getState().employees || []);
