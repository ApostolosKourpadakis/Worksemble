/* Interface language. English is the default and lives in the code; Greek is in el.ts.
 *
 *   tr('Step {0} of {1}', i, n)  interface text
 *   trv(value)                   fixed values that are stored in English (statuses, categories, roles, skills)
 *   trs(text)                    notifications and activity that Worksemble stored in English
 *
 * Text written by people (messages, training content, names) must never go through these.
 */
export type Language = 'en' | 'el';
export interface Dictionary { ui: Record<string, string>; values: Record<string, string>; stored: Record<string, string> }

export const LANGUAGES: readonly { code: Language; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'el', label: 'Ελληνικά' }
];
const STORAGE_KEY = 'worksemble-language';

let language: Language = 'en';
let dictionary: Dictionary | null = null;
let storedPatterns: { pattern: RegExp; text: string }[] = [];

const fill = (text: string, args: unknown[]) => text.replace(/\{(\d+)\}/g, (_, index) => String(args[Number(index)] ?? ''));

export const getLanguage = (): Language => language;
/** For dates and times. English keeps the format it always had. */
export const locale = (): string => (language === 'el' ? 'el-GR' : 'en-US');

export function tr(text: string, ...args: unknown[]): string {
  return fill(dictionary?.ui[text] ?? text, args);
}

export function trv<T>(value: T): T | string {
  return typeof value === 'string' && dictionary && Object.hasOwn(dictionary.values, value) ? dictionary.values[value] : value;
}

/** Notices store dates as "Dec 28", so that every reader can see them in their own language. */
const showDate = (text: string) => (/^[A-Z][a-z]{2} \d{1,2}$/.test(text) && Date.parse(`${text} 2024`)
  ? new Date(`${text} 2024`).toLocaleDateString(locale(), { month: 'short', day: 'numeric' })
  : text);

export function trs(text: string): string {
  for (const { pattern, text: translated } of storedPatterns) {
    const match = pattern.exec(text);
    if (match) return fill(translated, match.slice(1).map(showDate));
  }
  return text;
}

export function useDictionary(code: Language, words: Dictionary | null): void {
  language = code;
  dictionary = words;
  storedPatterns = Object.entries(words?.stored || {}).map(([key, text]) => ({
    pattern: new RegExp(`^${key.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d+\}/g, '([^]*?)')}$`),
    text
  }));
}

/** Runs before the rest of the app loads, so every module sees the chosen language. */
export async function loadLanguage(): Promise<void> {
  let saved: string | null = null;
  try { saved = localStorage.getItem(STORAGE_KEY); } catch { /* storage is blocked: use English */ }
  if (saved === 'el') useDictionary('el', (await import('./el.ts')).default);
  document.documentElement.lang = language;
}

/** Saves the choice on this device and reloads, because some texts are read only once at startup. */
export function setLanguage(code: Language): void {
  try { localStorage.setItem(STORAGE_KEY, code); } catch { return; }
  location.reload();
}

export function languagePicker(id: string): string {
  const options = LANGUAGES.map(l => `<option value="${l.code}" lang="${l.code}" ${l.code === language ? 'selected' : ''}>${l.label}</option>`).join('');
  return `<select id="${id}" class="field language-picker" data-action="change-language" aria-label="${tr('Language')}">${options}</select>`;
}
