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
| **File Reference** | Link to a document | title, url/ref, description | download vs preview |
| **Acknowledgement** | Explicit consent/confirmation | statement | required checkbox |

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
- **Branching:** stored per quiz block as `branches: { [optionIndex]: targetBlockId }`. When the picked answer has a target, Next jumps to that block instead of the next slide. Edited in the builder under each quiz block.
