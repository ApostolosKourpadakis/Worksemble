/* Worksemble frontend entry point: the language first, then the app. */
import { loadLanguage, locale, tr } from './i18n/i18n.ts';

loadLanguage()
  .catch(err => console.error('[Worksemble] Could not load the language, using English:', err))
  .then(() => {
    // For store.js and training-model.js, which also run outside the browser.
    window.Worksemble = { locale: locale(), moduleTitle: n => tr('Module {0}', n) };
    return import('./start.js');
  });
