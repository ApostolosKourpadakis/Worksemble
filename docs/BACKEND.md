# Worksemble Backend (Firebase — Spark / free plan)

This document describes the multi-tenant backend that powers Worksemble on the **Firebase Spark (free) plan**: Firebase Authentication, Cloud Firestore (rules + indexes) and Hosting. The backend was originally built with Cloud Functions, Cloud Storage and a scheduler; because those require the Blaze plan, they are **not deployed** and their invariants were moved into Firestore Security Rules + guarded client writes.

> **Frontend status:** the app now runs in **live mode** when `.env.local` has the `VITE_FIREBASE_*` values (the hosted build does). Users sign up or sign in with Firebase Authentication; sign-up chooses **Individual** or **Organization**, creates the tenant workspace, owner membership, directory record and `users/{uid}` profile in Cloud Firestore, and lands on a real **Admin Home** with live metrics. `Profile`, `Settings` and the employee home are also live. Modules that have not been wired to Firestore yet show an honest "not connected to Firebase yet" notice in live mode — no sample data is shown. If the Firebase env vars are missing, the app says so and offers the original local demo workspace (`js/store.js`, `localStorage`, Northline sample data) as an explicit choice. Everything below is the backend the app talks to.

---

## 1. Deployment mode: Spark (free plan)

| Service | Spark (live) | Notes |
| --- | --- | --- |
| Firebase Auth (email/password + Google) | **Yes** | Auth accounts are created by the client SDK on sign-up; no Admin SDK. |
| Cloud Firestore + Security Rules + indexes | **Yes** | The authorization boundary and write validator. |
| Firebase Hosting | **Yes** | https://worksemble.web.app |
| Cloud Functions (callables/triggers/scheduler) | No | The code stays in `functions/` + tests stay green; deploy only after a Blaze upgrade. |
| Cloud Storage | No | No bucket exists on Spark; `storage.rules` is kept for a later Blaze upgrade. Training blocks can still reference **external** image/video/audio URLs. |
| Scheduled reminders (`dailyReminders`) | No | Requires Blaze scheduler. |

### How Functions responsibilities moved into rules (Spark mode)

| Was (Blaze) | Now (Spark) |
| --- | --- |
| `createOrganization` callable | Signed-in client batch-writes the org doc and its own `owner` membership (rules validate both + `getAfter` bootstrap check). |
| `provisionEmployeeAccount` callable | Employer creates an **employee record with invite fields**; the invitee (verified email) claims it and creates their own membership. |
| `setMemberRole` / `removeMember` callables | Owner/admin update/delete membership docs directly under escalation guards (nobody edits their own role; admins cannot touch owners/admins). Auth accounts are not disabled by clients. |
| `submitTrainingCompletion` callable | The employee's client writes the completion doc; rules check assignment + compare `quizDraft`/`checkedBlocks` with the employer-only grading map, require `score == 100`, a date string, and `completedAtTs == request.time`. |
| `onTrainingWritten` / `onTaskWritten` triggers | Employers' clients create notifications/activity entries alongside the action (rules: employer-authored, attributed to caller, server timestamp). Employees can self-log training/task/goal activity. |
| `dailyReminders` schedule | Not available on Spark. |

Consequences are listed in §10 (trade-offs).

---

## 2. Project and configuration files

| Item | Value |
| --- | --- |
| Firebase project | `worksemble` |
| Firestore database | `(default)`, location `nam5` (US) |
| Functions region (if later enabled) | `us-central1`, Node 22 |
| Hosting URL | https://worksemble.web.app |
| Web config | `.env.local` (git-ignored; template in `.env.example`) |

| File | Purpose |
| --- | --- |
| `firebase.json` | Firestore rules/indexes, Storage rules, Functions source (`functions/`), Hosting (`dist/`, SPA rewrite), emulator ports |
| `.firebaserc` | Default project alias `worksemble` |
| `firestore.rules` | Multi-tenant Spark-mode rules (the authorization boundary + write validator) |
| `firestore.indexes.json` | 6 composite indexes required by employee-scoped queries |
| `storage.rules` | Cloud Storage rules (inactive until a Blaze upgrade + bucket) |
| `functions/` | Optional Cloud Functions for a later Blaze upgrade (not deployed) |
| `scripts/run-firebase.mjs` | Runs `firebase-tools` with the portable JDK 21 (`tools/jdk/...`) |
| `scripts/seed-firestore.mjs` | Seeds demo org + Auth accounts into emulators or the real project |
| `scripts/test-rules.mjs` | 74 Firestore rules tests (`@firebase/rules-unit-testing`) |
| `scripts/verify-rules.mjs` | 72 static guardrail checks over `firestore.rules` / `storage.rules` |
| `scripts/test-functions.mjs` | 13 end-to-end tests for the optional functions in emulators |
| `scripts/smoke-live.mjs` | 16 live checks against the deployed rules using demo-account ID tokens + Firestore REST |
| `scripts/inspect-project.mjs` | Read-only health check of the real project |

---

## 3. Identity, membership, roles

* **Firebase Auth** provides identity: Email/Password and Google are enabled. Authorized domains: `localhost`, `worksemble.firebaseapp.com`, `worksemble.web.app`.
* **Authorization never uses custom claims.** The source of truth is the membership document `organizations/{orgId}/members/{uid}`. Rules read it on every request, so role changes/removals take effect immediately.
* Custom claims `{ orgs: { [orgId]: role } }` and `users/{uid}.memberships[]` are **informational mirrors** only. Clients may write their own `users/{uid}` profile (see the sign-up flow below); rules never trust either mirror for authorization.
* **Sign-up, profiles and usernames** are described in [07-accounts-and-profiles.md](07-accounts-and-profiles.md). In short: Firebase Auth creates the account, then one atomic batch writes the profile, username reservation, organization, owner membership and directory record.
* **Email verification is non-blocking.** Owner bootstrap and workspace writes do not require `email_verified`; the app shows a resend-verification banner instead. Invitation claiming (below) still requires a verified email.
* **Session resolution:** `js/cloud/workspace.js` finds the user's memberships with a collection-group query (`members.uid == uid`), prefers an owner/admin membership when there are several, loads `users/{uid}` + the organization, and (for non-employee roles) reads the tenant collections needed for the Admin Home dashboard. Employees do not call the employer dashboard queries (rules forbid them); their home shows a live account card and an honest "employee modules not connected yet" notice. A user with only disabled memberships sees a "no active workspace access" screen; a user with no memberships, or with no `users/{uid}` profile, is asked for the missing details first.
* **Client routing & browser history:** the app shell (`js/app.js`) mirrors the active tab and main sub-view into the URL hash (`#/<route>?params`), e.g. `#/training?view=player&id=trn_1&preview=1`, `#/training?view=builder&id=tpl:tpl_1&template=1`, `#/personnel?tab=departments`, `#/chatroom?channel=ch_2`, `#/space?space=…&folder=…`, `#/growth?emp=emp_2`, `#/calendar?view=week`. Tab and sub-view changes call `history.pushState`, and Back/Forward restore the route and sub-view without a page reload (player starts at slide 1; builder drafts are kept in memory for the live session, or rebuilt from the template/training on reload). A reload re-hydrates the route from the hash after workspace load (demo mode applies it on boot). Filters and search boxes stay in memory and do not add history entries. Entries carry `{ worksemble: true, s }` where `s` is a `sessionStorage` nonce rotated on sign-out; Back/Forward into a previous workspace session's entries is ignored, and sign-out clears the hash. No Firestore rules or schema are involved.
* A member doc: `uid`, `email`, `displayName`, `role`, `employeeId` (nullable), `status` (`active` | `disabled`), `createdAt`, `updatedAt`, `createdBy`.
* `employeeId` links the sign-in to an employee record. Accounts without an employee link (for example an owner who only administers) have `employeeId: null` / field absent; rules use `memberData.get('employeeId', null)` and never dereference null.
* Rules allow membership only when `status == 'active'`.

### Role matrix

| Role | Intended persona | Summary |
| --- | --- | --- |
| `owner` | Organization owner | Everything `admin` can do, plus granting/changing `admin`/`owner` roles, adding admins, removing admins. Cannot change their own role/status. |
| `admin` | HR / workspace administrator | Organization settings, employees, invite fields, HR-private records, all content. Cannot touch owners/admins or grant admin/owner. |
| `manager` | Employer experience (team lead, trainer) | Content, growth, schedules, spaces, channels, tasks, monitoring, employer-authored notifications. No HR-private records, no member/role management, no invite fields. |
| `employee` | Staff member | Own progress/growth/tasks, assigned published trainings, accessible spaces/channels, own notifications; self-logs training/task/goal activity. |

### What each role can do (enforced in `firestore.rules`)

| Area | Employer (`owner`/`admin`/`manager`) | Employee | Admin-only (`owner`/`admin`) |
| --- | --- | --- | --- |
| Organization doc | read | read (members only) | update whitelist (`name`, `industry`, `timezone`, `language`, `departments`, `teams`, `teamSize`, `settings`, `updatedAt`); create by any signed-in user who becomes creator, with optional `accountType` (`individual`/`organization`, immutable afterwards) and `teamSize` (≤ 40 chars) |
| Members | read + list | read self only | writes via escalation guards: owner manages anyone else; admin only manager/employee; nobody edits/deletes self |
| Employees directory | read; edit profile fields (no `authUid`, `email`, invite fields); **managers** cannot edit email/invite fields | read all; edit own `phone`, `location`, `avatarTone`, `skills`, `certifications`, `updatedAt` | create, delete, change email/invite fields; invitee may link own `authUid` |
| `hrPrivate/{employeeId}` | — | — | read/write (compensation notes, etc.) |
| Growth | read/write | read own | delete denied to everyone |
| Trainings + answers + grading | read/write; delete | read only published modules assigned to `their employeeId` or `all`; delete denied | delete |
| Templates | read/write/delete | no access | — |
| Training progress | read all | read own; draft create/update; completion create/update under grading rules | — (summary is `allow write: if false`) |
| Activity log | read all; append with any allowed type | read own; self-log `training`/`task`/`goal` only | — |
| Spaces (+ announcements, docs, notes) | full access (all spaces) | spaces with `access: 'all'`, or `department`/`team` matching their employee record; notes in accessible spaces | delete spaces/announcements/docs/notes |
| Channels + messages | read/post in all (sender employee id `null` allowed) | `isOrgWide == true` or `memberEmployeeIds` contains their employee id; post as themselves only | delete channels; delete any message |
| Events | read/write | read | delete |
| Tasks | read/write | read own; update only `status`, `completedAt`, `updatedAt` | delete |
| Notifications | read all; create targeted/all | read `visibleTo == 'all'` or targeted to their employee id; create only a mention for someone in the same chat; own read markers | — |
| Invites (`invites/{code}`) | — | get one by its code (public; holds the workspace name, role and the invited name) | list, create, delete; never updated |
| Join requests (`joinRequests/{uid}`) | — | create with a valid workspace link code, read and delete own | read, accept, delete |
| `inviteCodes/{code}` | — | get one by its code; never listed | created and deleted only together with the invitation |
| `users/{uid}` | — | self get/create/update. Create requires every registration field, the caller's own email and a username reservation; update excludes `email` and `accountType` | — |
| `usernames/{name}` | — | get one name (public, holds no personal data); create/delete only together with a matching change to one's own profile; never listed or updated | — |

---

## 4. Firestore data model

```
users/{uid}                                  private profile (see 07-accounts-and-profiles.md)
usernames/{lowercase username}               { createdAt } unique username reservation
organizations/{orgId}                        { name, industry, timezone, language, departments[], teams[], settings, accountType?, teamSize?, createdBy, createdAt, updatedAt }
  members/{uid}                              authorization source of truth
  employees/{employeeId}                     directory profile / pending invitation
  hrPrivate/{employeeId}                     compensationNote etc. (owner/admin only)
  growth/{employeeId}                        skills[], goals[], milestones[], feedback[]
  trainings/{trainingId}                     module (NO answer keys, NO grading map)
    answers/{blockId}                        { correctIndex } employer-only quiz keys
    grading/current                          { answers: {blockId: index}, checks: {key: true} } employer-only
  templates/{templateId}                     reusable library templates (employer-only)
  trainingProgress/{employeeId}              summary { completedCount, totalAssigned, pct }
    modules/{trainingId}                     { completed, score, completedAt, [completedAtTs], checkedBlocks, quizDraft, startedAt }
  activityLog/{entryId}                      { empId, type, text, date, actorUid, createdAt }
  spaces/{spaceId}                           { name, description, access, accessValue, createdBy, createdAt }
    announcements/{id}                       { title, body, author, authorUid, date, pinned, createdAt }
    docs/{id}                                { title, folder, format, updated, authorUid, createdAt }
    notes/{id}                               { title, body, author, authorUid, createdAt, updatedAt }
  channels/{channelId}                       { name, kind, topic, isOrgWide, isDirect, peerId, memberEmployeeIds, createdBy, createdAt }
    messages/{messageId}                     { senderUid, senderEmployeeId, senderName, senderRole, text, attachment, createdAt }
  events/{eventId}                           { title, type, date, start, end, location, place?, link?, color?, recurrence, participants[], description }
  tasks/{taskId}                             { title, description, assigneeId, team, priority, status, deadline, completedAt }
  notifications/{notificationId}             { category, title, detail, route, targetId, visibleTo, recipientEmployeeId?, createdAt, createdBy }
    reads/{uid}                              { readAt } per-user marker (self-only)
  invites/{code}                             { kind: 'person'|'team', orgName, role, employeeId, name, auto?, createdBy, createdAt, expiresAt }
  joinRequests/{uid}                         { uid, email, displayName, code, createdAt }
inviteCodes/{code}                           { orgId } which organization a typed code belongs to
```

### Conventions

* **Dates** such as `deadline`, `date`, `completedAt` (progress/activity) are plain `YYYY-MM-DD` strings. Firestore `Timestamp` is used for `createdAt`/`updatedAt` (`request.time` / `serverTimestamp()`), `completedAtTs`, message and notification timestamps.
* **Employee-scoped docs** use the employee id as doc id (`growth/{employeeId}`, `trainingProgress/{employeeId}`, `hrPrivate/{employeeId}`) so "own record" checks are `myEmpId(orgId) == employeeId`.
* **`growth` never contains compensation notes** — the prototype's `adminCompensationNote` is seeded into `hrPrivate/{employeeId}`.
* **Notifications**: `visibleTo` ∈ `all` (every active member), `employer` (owner/admin/manager), `employee` (requires `recipientEmployeeId`). Read state lives in `notifications/{id}/reads/{uid}`; set `readAt: serverTimestamp()` (rules require `readAt == request.time`).
* **Spaces**: `access` ∈ `all | department | team | leads`; `accessValue` is the department/team name for the middle two; `leads` is employer-only (employers see every space).
* **Channels**: `isOrgWide` channels are visible to all members; otherwise only employee ids in `memberEmployeeIds`. Direct messages are channels with `kind: 'Direct Message'`, `peerId`, and explicit `memberEmployeeIds`.

---

## 5. Security rules notes (`firestore.rules`)

Default deny. Key helpers:

* `isMember(orgId)` — signed in and `members/{uid}.status == 'active'`.
* `myEmpId(orgId)` — `memberData.get('employeeId', null)`; `hasEmpLink(orgId)`, `isMyEmployee(orgId, employeeId)`.
* `isEmployer(orgId)` — role in `owner|admin|manager`; `isAdmin(orgId)` — owner/admin; `isOwner(orgId)` — owner.
* `isOrgCreator(orgId)` — `organizations/{orgId}.createdBy == auth.uid` (lets the creator read the org before the first membership exists).
* `canSeeSpaceData` / `canAccessSpace`, `canAccessChannel`.
* `trainingIsAssigned`, `gradingMatches`, `validProgressShape`, `validDraftProgress`, `validCompletion`.
* `canCreateMember` (bootstrap | staff | code | invited claim), `canUpdateMember`, `canDeleteMember`.

### Membership write guards

| Path | Who | Rules summary |
| --- | --- | --- |
| create (bootstrap) | org creator for self | role `owner`, `getAfter(organizations/{orgId}).createdBy == uid`, doc `createdBy == uid`, status active |
| create (staff) | owner / admin | only for someone with a join request, with the same email; owner may add any role; admin only `manager`/`employee`; target uid ≠ caller |
| create (code) | holder of a personal code, for self | role and `employeeId` exactly as in the unexpired invitation, email from the login; the code is deleted and the employee record linked in the same write |
| create (claim) | verified invitee for self | `email_verified`, role ∈ `manager|employee`, `employeeId` exists, employee `authUid == uid`, employee `email == member.email == token.email`, employee `invitedRole == role`, employee `inviteStatus == 'pending'` |
| update | owner / admin | owner edits anyone else; admin only `manager`/`employee` (and cannot grant admin/owner); **never self**; `uid`/`email` immutable |
| delete | owner / admin | owner deletes anyone else; admin only `manager`/`employee`; never self |

### Joining with a code

This is what the app uses. The steps for people are in [Accounts and profiles](07-accounts-and-profiles.md#joining-a-workspace); the code is in `js/cloud/joining.ts`. A person must not be a member already, and nobody can be added without having used a code.

### Invitation by verified email (rules only; the app has no screen for it)

1. Owner/admin creates `employees/{employeeId}` with at least `name`, `title`, `department`, `team`, `roleLevel`, `email`, `status` (`Invited`), `invitedRole` (`manager` or `employee`), `inviteStatus: 'pending'`, and optionally `orgName` (so the invitee can display the org before membership). `authUid` must be absent/null.
2. The invitee signs up (email/password or Google) and verifies their email. With email/password, send the verification email and call `user.getIdToken(true)` (or reload) after verification so the `email_verified` claim is present.
3. Client discovery (collection-group queries):
   * `collectionGroup('employees').where('email', '==', auth.token.email)` — rules allow this only for verified emails; results include the doc path (`organizations/{orgId}/employees/{employeeId}`) and `orgName`.
   * `collectionGroup('members').where('uid', '==', auth.uid)` — the organizations the user already belongs to.
4. Invitee updates their own employee doc: `{ authUid: uid, updatedAt: serverTimestamp() }` (rules require pending invite, verified email match, no existing `authUid`).
5. Invitee creates `organizations/{orgId}/members/{uid}` with `role = invitedRole`, `employeeId`, `status: 'active'`, `createdAt/updatedAt: serverTimestamp()`, `createdBy: uid`. The role must equal `invitedRole`.
6. Invitee creates/updates `users/{uid}` (`displayName`, optional `photoURL`, `memberships: [{ orgId, role }]`, `updatedAt`).

> `manager` invitees can claim only `manager` invitations; an invitee cannot upgrade their role. Changing an invited role is admin-only. Removing a member = delete (or `status: 'disabled'`) their membership doc; to re-invite a removed member later, an admin clears `authUid` and resets `inviteStatus: 'pending'` (optionally `invitedRole`) on the employee record so the invitee can claim again.

### Training completion (replaces `submitTrainingCompletion`)

* When an employer saves a training, the **client** must:
  1. Strip `correctIndex` from every quiz block before writing `trainings/{trainingId}`;
  2. Write `trainings/{trainingId}/answers/{blockId}` = `{ correctIndex }` for each quiz;
  3. Write `trainings/{trainingId}/grading/current` = `{ answers: { [blockId]: correctIndex }, checks: { [key]: true } }`, where `checks` contains `${blockId}_${index}` for every checklist item and `ack_${blockId}` for every acknowledgment block.
  A module without a grading document is treated by the rules as having no quiz/check/ack requirements.
* The employee player creates `trainingProgress/{employeeId}/modules/{trainingId}` as a draft:
  `{ completed: false, score: null, completedAt: null, checkedBlocks: {}, quizDraft: {}, startedAt: '<YYYY-MM-DD>' }`.
  Drafts may be updated while `completed != true`, keeping `startedAt` unchanged.
* On submit, the client sets `completed: true`, `score: 100`, `completedAt: 'YYYY-MM-DD'`, `completedAtTs: serverTimestamp()`, `quizDraft: { [blockId]: selectedIndex }`, `checkedBlocks: { checks + acks the user actually completed }`. Rules verify the module is `published` and assigned to the employee (or `all`), and that `quizDraft` equals the grading map's `answers` and `checkedBlocks` equals its `checks`. Completed records are immutable; delete is denied.
* The `trainingProgress/{employeeId}` summary doc is not client-writable; compute counts (`completedCount`, `totalAssigned`, `pct`) client-side from the modules when rendering dashboards.

### Employee list-query constraints (rules are **not** filters)

| Collection | Employee query constraints |
| --- | --- |
| `trainings` | `where('status', '==', 'published')` + `where('assignedTo', 'array-contains', myEmployeeId)` **and/or** `where('assignedTo', 'array-contains', 'all')` — two queries merged client-side |
| `tasks` | `where('assigneeId', '==', myEmployeeId)` |
| `activityLog` | `where('empId', '==', myEmployeeId)` |
| `notifications` | `where('visibleTo', '==', 'all')` and `where('visibleTo', '==', 'employee').where('recipientEmployeeId', '==', myEmployeeId)` — merge + sort desc |
| `spaces` | `where('access', '==', 'all')`, `where('access', '==', 'department').where('accessValue', '==', dept)`, `where('access', '==', 'team').where('accessValue', '==', team)` — merge |
| `channels` | `where('isOrgWide', '==', true)` and `where('memberEmployeeIds', 'array-contains', myEmployeeId)` — merge |
| `members` (own orgs) | collection group: `collectionGroup('members').where('uid', '==', auth.uid)` |
| `employees` (invitations) | collection group: `collectionGroup('employees').where('email', '==', auth.token.email)` with verified email |
| Employer roles | Queries without employee constraints are allowed (rules check `isEmployer(orgId)`), e.g. `trainings`, `tasks`, `activityLog`, `spaces`, `channels`, `notifications`. |

Single-field indexes are **not** automatically available to collection-group queries. `firestore.indexes.json` therefore declares `fieldOverrides` for `members.uid` and `employees.email` (ASC + DESC, each with `COLLECTION` and `COLLECTION_GROUP` scope). New indexes take a couple of minutes to build (`state=CREATING` → `READY`).

### Storage rules (inactive on Spark)

`storage.rules` is kept for a later Blaze upgrade: media under `organizations/{orgId}/media/{trainingId}/{fileName}` (active-member read, employer write, < 50 MB, image/video/audio/PDF), avatars under `organizations/{orgId}/avatars/{employeeId}/{fileName}` (active member, image only, < 3 MB).

---

## 6. Composite indexes (`firestore.indexes.json`)

| Collection | Fields |
| --- | --- |
| `trainings` | `status` ASC, `assignedTo` CONTAINS |
| `tasks` | `assigneeId` ASC, `deadline` ASC |
| `activityLog` | `empId` ASC, `createdAt` DESC |
| `notifications` | `visibleTo` ASC, `createdAt` DESC |
| `notifications` | `visibleTo` ASC, `recipientEmployeeId` ASC, `createdAt` DESC |
| `events` | `date` ASC, `start` ASC |

Single-field field overrides (collection-group discovery):

| Collection | Field | Indexes |
| --- | --- | --- |
| `members` | `uid` | ASC + DESC for `COLLECTION` and `COLLECTION_GROUP` |
| `employees` | `email` | ASC + DESC for `COLLECTION` and `COLLECTION_GROUP` |

---

## 7. Optional Cloud Functions (Blaze only — not deployed)

The `functions/` codebase is kept and tested so it can be deployed if the project later upgrades to Blaze:

* Callables: `createOrganization`, `provisionEmployeeAccount`, `setMemberRole`, `removeMember`, `submitTrainingCompletion`.
* Triggers: `onTrainingWritten`, `onTaskWritten`.
* Scheduled: `dailyReminders` (daily 07:00 UTC).

They run with the Admin SDK (bypass rules) and are compatible with the current rules, but they are **inactive** on Spark. `npm run test:functions` still runs them in local emulators (13/13 passing) as a regression suite for the future upgrade.

---

## 8. Local development and tests

```powershell
npm install                       # root tooling + app deps (functions deps live in functions/)
npm run dev                       # Vite dev server
npm run build                     # production bundle into dist/

npm run emulators                 # Auth, Firestore, Functions, Hosting, Storage, UI on :4000
npm run seed:emulator             # seed demo org + demo accounts into emulators
npm run typecheck                 # TypeScript
npm run lint                      # ESLint
npm run test:profile              # profile validation and completion unit tests
npm run test:e2e                  # browser tests for accounts and profiles (emulators + Edge/Chrome)
npm run test:pwa                  # production build as an installable app: icons, caching, offline start, updates
npm run test:rules                # 80 Firestore rules tests (one-shot firestore emulator)
npm run test:functions            # 13 optional function tests (auth + firestore + functions emulators)
npm run verify:rules              # 73 static guardrail checks
npm run smoke:live                # 16 live checks against deployed rules (demo sign-in + Firestore REST)
node scripts/inspect-project.mjs  # read-only health check of the real project
```

Emulator ports: Auth `9099`, Functions `5001`, Firestore `8080`, Hosting `5000`, Storage `9199`, UI `4000`.
Emulator project ids: `demo-worksemble` (dev) and `demo-worksemble-test` (tests) — isolated from the real project.

Last verified locally (all passing):

* `npm run test:rules` → **80/80**
* `npm run verify:rules` → **73/73**
* `npm run test:e2e` → **6/6** scenarios, `npm run test:profile` → **10/10**
* `npm run test:functions` → **13/13** (optional functions; not deployed)
* `npm run smoke:live` → **16/16** (deployed rules, 2026-12-27)
* `npm run build` → succeeds
* Earlier browser checks (headless Edge against the live project): organization sign-up, individual sign-up, Auth-only account onboarding, seeded owner login + live Admin Home metrics, seeded employee login, sign-out/sign-in, refresh, verification banner, placeholders, mobile layout, and demo-mode fallback (no Firebase env) all ran without console errors.

`scripts/run-firebase.mjs` automatically uses the portable JDK in `tools/jdk/` (git-ignored).

---

## 9. Seeding

`scripts/seed-firestore.mjs` loads the prototype seed from `js/store.js` (Node `vm` sandbox), reshapes it into the multi-tenant schema, strips quiz `correctIndex` values out of `trainings.blocks` into `answers/{blockId}`, writes the private `grading/current` map, moves `adminCompensationNote` into `hrPrivate/`, adds space `access`/`accessValue` and channel `isOrgWide`/`memberEmployeeIds`, and nests messages under channels.

```powershell
npm run seed:emulator                                          # emulator (fresh; clears org_northline + demo Auth users)
npm run seed:remote                                            # real project: docs + Auth accounts + demo memberships
npm run seed:remote -- --skip-users                            # docs only
node scripts/seed-firestore.mjs --project worksemble --with-demo-users
```

`seed:remote` uses CLI OAuth (`scripts/lib/google-api.mjs`), the Firestore REST API and the Identity Toolkit REST API with the web API key from `.env.local` — so it works on the Spark plan without Cloud Functions. The seeder is equivalent to the Admin SDK, so it writes memberships directly rather than going through invitations.

Demo accounts for `org_northline` (the shared password is `WORKSEMBLE_DEMO_PASSWORD` in the owner's untracked `.env.local`; `node scripts/rotate-demo-password.mjs` changes it):

| Email | Role | Employee link |
| --- | --- | --- |
| `alex.morgan@northline.demo` | `owner` | `admin_1` |
| `sofia.l@northline.demo` | `admin` | `emp_3` |
| `elena.vance@northline.demo` | `manager` | `emp_1` |
| `marcus.reed@northline.demo` | `employee` | `emp_2` |
| `daniel.o@northline.demo` | `employee` | `emp_4` |
| `claire.b@northline.demo` | `employee` | `emp_5` |
| `lucas.m@northline.demo` | `employee` | `emp_6` |

> The demo accounts share one password. Use them only for testing; delete/disable them before any real use.

---

## 10. Spark-mode trade-offs and known limitations

1. **No Cloud Functions / triggers / scheduler on Spark.**
   * Notifications and activity entries are **client-authored**: the employer client writes assignment/completion notifications and activity alongside the action; employees self-log training/task/goal activity.
   * Publishing a training, assigning a task or completing a task cannot notify someone who is offline until a client writes it. The employer client should reconcile/emit notifications for completed items when it loads (e.g. task `status == 'done'` without a completion notification).
2. **Training completion → Growth cascade is not automatic.** Growth is employer-written (`allow create, update: if isEmployer`). In Spark mode the employer client applies the cascade (raise the training's skill to at least 80, complete linked goals, add the milestone, write activity) when it sees a first-time completion (for example during employer boot/sync or from the Training/Growth screens). The function version of this cascade remains available after a Blaze upgrade.
3. **No email or admin account provisioning.** No temporary passwords are generated; new hires join with an invitation code (§5), which the owner or admin sends themselves. Firebase Auth's own verification/reset emails are used (default templates; no custom SMTP).
4. **No Auth account disabling on removal.** Removing a membership immediately cuts all Firestore access (membership doc is the source of truth), but the Auth account itself stays active. Deleting the membership is sufficient; a disabled membership doc also works.
5. **No Cloud Storage.** Uploads (training media, avatars) are unavailable on Spark (no bucket). Trainings can reference external HTTPS media URLs in blocks; `storage.rules` is ready for a Blaze upgrade.
6. **No daily reminders** (scheduler is Blaze-only).
7. **Grading map maintenance.** Saving a module must keep `answers/` and `grading/current` in sync with `blocks` on the client (Spark mode has no trigger to derive them). If an employer edits a quiz block/checklist after seeding, the grading map must be rewritten or completions will be judged against stale data.
8. **No rate limiting / App Check enforcement.** Rules limit shapes/roles but not request volume. `maxInstances: 10` applies only when functions are eventually deployed.
9. **Seeded demo state** includes demo accounts with a known password, and the seed bypasses the invitation flow.
10. **The frontend is partially migrated to Firestore.** Live: Authentication, sign-up/onboarding, session resolution, the **Admin Home** dashboard (team, training completion, tasks, events, departments, recent activity/notices), Profile, Settings and the employee home, plus email verification/password-reset helpers. Not yet migrated: Growth, Templates, Training builder/player, Personnel, Chatroom, Space, Calendar/Events/Workload, Business Metrics, Reporting, Notification Center and member management — in live mode these routes render a notice instead of demo data. Next steps: Firestore-backed module stores and actions, invitation claiming UI, admin member management, and employer-client reconciliation for the Spark trade-offs above.
11. **Git**: the workspace is not yet a git repository. `.gitignore` excludes `.env.local`, `tools/`, `.emulator-data/`, `dist/`, logs and `node_modules`.

---

## 11. Deployment runbook

### Live on Spark

```powershell
npm run test:rules            # 80/80
npm run verify:rules          # 73/73
npm run deploy:rules          # firestore.rules + firestore.indexes.json
npm run deploy:hosting        # build + dist/ to https://worksemble.web.app
npm run seed:remote           # demo org + 7 demo accounts (optional, demo only)
npm run smoke:live            # 16/16 live rules checks with the demo accounts
node scripts/inspect-project.mjs
```

Deployed state (Spark): Hosting serves https://worksemble.web.app (live auth/onboarding/Admin Home build); `firestore.rules` released with profile/org sign-up validation; 6 composite indexes + 2 collection-group field overrides READY; `organizations/org_northline` seeded with 126 docs and 7 Auth accounts; no Functions, no Storage bucket, billing disabled (Spark).

> Deploy rules and hosting **together** (`npm run deploy`). Sign-up needs matching versions: the new app writes `usernames/`, which older rules deny, and the new rules require fields that older builds do not send.

`npm run deploy` now deploys only Hosting + Firestore rules/indexes (Spark-safe). `deploy:storage` and `deploy:functions` are for a future Blaze upgrade.

### Installable app (PWA)

`vite-plugin-pwa` (configured in `vite.config.js`) generates the manifest and service worker; `js/pwa.js` handles installing and updating. Only the build's own files are cached, so the app opens offline but workspace data needs a connection. New versions wait until the person chooses "Update now". Icons are drawn from the sidebar logo by `npm run icons`. Never delete `sw.js` from hosting: installed apps would keep the old version.

### If the project later upgrades to Blaze

1. Upgrade to Blaze and set a budget alert.
2. Enable Cloud Storage (Build → Storage → Get started → Production mode → `nam5`).
3. `npm run deploy:storage` then `npm run deploy:functions`.
4. Optionally switch callers to the callables/triggers; the Spark rules remain compatible.

Free-tier budget reminders: Firestore 1 GiB storage, 50k reads / 20k writes / 20k deletes per day; Auth email/password + Google free; Hosting 10 GB stored / 360 MB per day; Functions (only if deployed) 2M invocations / 400k GB-s / 200k CPU-s per month.

---

## 12. Troubleshooting

* **No sign-up or sign-in, "Firebase is not connected"** — `.env.local` is missing from the folder you started Vite in. It is git-ignored, so every clone needs its own copy.
* **"We couldn't check that username"** — the deployed rules predate `usernames/`. Run `npm run deploy:rules`.
* **`firebase` CLI Java errors** — use `node scripts/run-firebase.mjs …` (or `npm run firebase -- …`); it injects `tools/jdk/jdk-21.0.13.1+2`.
* **Functions emulator / tests** — `test:functions` starts Auth + Firestore + Functions emulators; triggers do not fire if only Firestore runs. On Spark they are never deployed to the real project.
* **Permission denied in the browser console** — confirm an `active` membership doc exists. Errors mentioning failed preconditions usually mean a list query is missing a constraint from §5 (rules are not filters).
* **Training completion denied** — check the module is `published` and assigned to the employee (or `all`); `quizDraft`/`checkedBlocks` must match `grading/current`; `completedAtTs` must be `serverTimestamp()`; `startedAt` must be unchanged; `score` must be `100`.
* **Invitation claim denied** — the email must be verified **and** refreshed into the token (`getIdToken(true)`), `inviteStatus` must be `'pending'`, `authUid` must be null, `invitedRole` must equal the requested membership role, and `user.email` must equal the employee record email.
* **`deleteDoc`/`write` in rules tests** — document paths must have an even number of segments (a document inside a subcollection, e.g. `grading/current`, not `grading`).
* **PowerShell** — native stderr appears as `NativeCommandError` noise; redirect with `2>&1 | Out-String` or capture to a file.
