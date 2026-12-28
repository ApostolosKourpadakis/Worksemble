# Languages

Worksemble works in English (default) and Greek. People choose the language on the sign-in screen or in Settings. The choice is kept on that device, so members of one workspace can each use their own language.

## What is translated

| Text | In the code | Example |
| --- | --- | --- |
| Interface text | `tr('Step {0} of {1}', 2, 5)` | Βήμα 2 από 5 |
| Fixed values, always **stored in English** | `trv(task.status)` | Σε εξέλιξη |
| Notifications and activity, stored in English | `trs(notification.title)` | Νέα εκπαίδευση: … |

The English text is the key. Greek is in `js/i18n/el.ts` and is downloaded only when it is chosen.

Anything people write themselves (training content, names, departments, messages) is never translated. The demo's sample content stays in English.

## Adding or changing text

1. Write the English text inside `tr('…')`. Use `{0}`, `{1}` for changing parts, and escape people's own text as usual: `tr('Hi {0}', esc(name))`.
2. Add the same key with its Greek text to `ui` in `js/i18n/el.ts`.
3. Run `npm run test:i18n`. It lists missing, unused and mismatched texts.

Give every `<option>` an English `value`, so that the same data is saved in both languages.

## Adding a language

Add it to `LANGUAGES` and `loadLanguage` in `js/i18n/i18n.ts`, set its date format in `locale`, and copy `el.ts`.
