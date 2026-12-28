# Training System: Templates, Modules, Blocks & Player

Status: source-of-truth draft v0.1. Companion to `01-domain-model.md`.

---

## 1. Content hierarchy

```
Template  (reusable, owned by a Team)
└── Module  (a chapter, ordered)
    └── Block  (a draggable content element)
```

- A **Training** is an *assignment instance* that uses a Template.
- Modules inside a template are **interconnected**: they have an order and can reference each other (sequencing, prerequisites, branching) – exact semantics open (Q11).
- Templates can be reused across many Trainings.
- **Versioning:** assigning a template snapshots it into the Training. Editing the template afterwards never changes already-assigned Trainings; new Trainings use the updated template once the current ones are completed.
- Predefined templates will be authored by Worksemble later. **For now** the user must create a new template or reuse an existing one.

### Module categories (fixed list)

Onboarding · Customer Service · Sales · Marketing · Administrative · Human Resources · Operational · Supportive · Role-Specific · Compliance · Growth · Custom

### Module fields

| Field | Required | Notes |
|---|---|---|
| `title` | ✓ | |
| `description` | ✓ | |
| `category` | ✓ | one of the 12 above |
| `order` | ✓ | chapter sequence |
| `blocks[]` | ✓ | content |
| `connections[]` | – | links to other modules (branching / prerequisites) |

---

## 2. Block catalogue

All blocks are drag-and-drop and reorderable inside a module.

| Block | Purpose | Core content | Advanced options |
|---|---|---|---|
| **Text** | Rich text | formatted body | font family, size, color, alignment, links, lists, interactions |
| **Step-by-Step** | Reveals text one step at a time | ordered steps[] | next/previous controls, progress |
| **Image** | One or more images + text | images[], caption | slideshow, transitions/effects, alt text |
| **Video** | Video + text | video ref, caption | autoplay, controls, slideshow with other media |
| **Audio** | MP3 + text | audio ref, transcript | upload **or record**, playback speed |
| **Checklist** | Interactive checklist | items[] | required-to-complete flag |
| **Quiz** | Assessment | question, options[], correctIndex | single/multi answer (open), explanation |
| **Select several** (`multi`) | More than one right answer | question, options[], correct[] | explanation |
| **Match pairs** (`match`) | Connect items | question, pairs[{ left, right }] | explanation |
| **Put in order** (`order`) | Arrange steps | question, items[] in the right order | explanation |
| **Type the answer** (`typed`) | Short written answer | question, answers[] (all accepted) | explanation |
| **Choice** (`choice`) | Lets people pick their path | question, options[] | paths |
| **File Reference** | Link to a document | title, url/ref, description | download vs preview |
| **Acknowledgement** | Explicit consent/confirmation | statement | required checkbox |

Every type has its own colour, and steps are numbered 1, 2, 3; steps inside an If carry its number and the option (3A.1). New blocks start empty and show an example in gray, which is never saved; a step nobody wrote in cannot be published.

### Rich text editor requirements (Text block)

Like a word processor / design editor: bold, italic, underline, font family, font size, text color, highlight, alignment, ordered/unordered lists, links, code, blockquote, undo/redo, drag ordering.

---

## 3. Player experience (redesign)

The player must **not** feel like a vertical Google-Forms page.

- **Horizontal experience:** blocks live side by side; the user slides left ⇄ right from block to block.
- **Navigation:** next/previous controls, keyboard arrows, swipe on touch, progress indicator ("block 3 of 12").
- **Zoom:** zoom in / out of block content.
- **Chapters:** modules are chapters; the player shows module progress separately from block progress.
- **Linear dimension:** by default blocks are chronological; each follows the previous.
- **Conditional dimension (branching):** a block can have multiple outcomes. Depending on the user's choice the player continues to different blocks – an `if / else if / else` structure.

```
[Block 1] ──> [Block 2: quiz]
                  ├── correct ──> [Block 3a]
                  └── wrong   ──> [Block 3b: retry]
[Block 3a/3b] ──> [Block 4]
```

- **Time dimension (open semantics, Q12):** blocks may be time-aware – e.g., minimum dwell time before continuing, timed quiz, or time-ordered release. Needs a precise definition.

### Exercises

- `js/modules/exercise-logic.ts` decides what is right; `js/modules/exercises.ts` draws the exercises and their editor.
- People answer, press **Check answer**, get feedback at once and can try again. After two wrong tries they can see the answer, but still have to give it.
- Typed answers ignore capitals, accents, extra spaces and punctuation at the ends. Identical texts in pairs or steps are interchangeable.
- The finish page lists what is still to do, with a link to each step. An exercise that is not filled in cannot be published.
- When everything is right, the app sends the answers in the form of `answerKey()`, and the Firestore rules compare them with the private grading map. New exercise types need no new rules as long as `answerKey()` returns a number, text or a flat list.

### Paths (if / else if / otherwise)

- `js/modules/paths.ts` holds the logic, `js/modules/path-view.ts` the builder fields and the path map.
- A step stores `branches: { [answer]: stepId }` (option number, or `right` / `wrong` for exercises) and `next: stepId` (“otherwise”, or where any other step continues). `__finish__` ends the training. Without them, steps continue in order.
- **If** (type `choice`) has 2 to 8 options, each with steps of its own. Such a step stores `within: { choice, option }`; the list stays flat, `arrange()` keeps the order and `link()` turns the structure into the jumps above. Ifs can be nested.
- Pressing an option opens its first step. After its last step people choose: go back for another option, or continue after the If. `once: true` on the If turns going back off. Only the steps of the last option are required; someone who finished one option and only looked into another keeps the finished one.
- As soon as one answer of a question has a path, every answer to it is accepted and leads on. To make people try again, send them back to an earlier step: the question is then asked anew.
- Only the steps on the path a person took are required.
- Publishing is refused when a path never reaches the end, or when a part of it has more than 300 different ways through.
- On publishing, the training is split at the steps everyone passes, into at most 12 parts. The private grading map gets `parts: [{ ways: [{ answers, checks }] }]`, and a completion sends `parts: [{ answers, checks }]` instead of `quizDraft` and `checkedBlocks`. The Firestore rules look each part up. `routed: 2` on the training marks this; older published trainings keep requiring every step until they are saved again.

### Look, movement and points

- Every training and template has a `look`: `{ color, icon, motion, celebrate, points }`. `js/modules/look.ts` holds the choices, `cleanLook()` fills in anything missing, and the colors are in `css/modules.css`. The builder shows them under **Look and effects**.
- `js/modules/effects.ts` plays the movement between steps and the celebrations. The whole screen is redrawn on every action, so it compares the training before and after and animates the difference. Devices set to reduce motion get no movement.
- Points: 10 for each right answer, 5 for each finished checklist or confirmation, on the path that was taken. They are worked out from the saved answers and not stored, so they cannot be collected twice. They do not count towards the member level yet.

### Completion & grading

- A training completes when every required block is satisfied: checklists checked, acknowledgements accepted, quiz answered.
- The quiz key is currently validated against a private grading map in Firestore rules (Spark-mode trade-off: answer keys are client-visible; see implementation notes).
- Completion writes: `TrainingProgress.completed`, `score`, `completedAt`, then cascades to Growth (skills, linked goals, milestones) and level points.

---

## 4. Authoring flow

```
Training creation
 ├── pick a predefined Template (none yet)  ──┐
 ├── pick an existing Team Template          ──┤
 └── create a new Template                  ──┘
        └── add Modules (chapters)
              └── add Blocks (drag & drop, reorder)
                    └── edit block content & style
        └── preview as player
        └── assign to members / groups / departments / all
        └── publish (or save draft)
```

- Assignment targets: individual members, Groups, Departments, or the whole Team.
- Due dates per training.
- Publishing generates a notification for the audience.

---

## 5. Implementation notes (Spark)

- Documents store `modules` as the source of truth **and** a flattened `blocks` list, because the current player and the Firestore-rules grading map still read the flat list.
- Legacy documents that only have `blocks` are normalized into a single module at read time (`js/training-model.js`).
- The builder draft keeps blocks flat with a `moduleId`; modules are regrouped when saving.
- Assigning a template deep-clones its modules and blocks with new ids – the snapshot rule from section 1.
- **Player:** slides are rendered horizontally (`playerIndex`), with a visited-slide history (`playerHistory`) so Previous follows branch jumps, and zoom (`playerZoom`, 85–135%). Arrow keys navigate.
- **Branching:** see “Paths” in section 3.
