# Collaboration Modules: Team, Projects, Chatroom, Space, Events, Goals, Tasks, Notifications

Status: source-of-truth draft v0.1. Companion to `01-domain-model.md`.

---

## 1. Members tab (renamed from "Personnel")

The "Personnel" tab is renamed **"Members"**. It is the people-and-structure hub of the workspace.

From this tab a user (owner/admin, permission-gated) can:

- **add users** (invite / create member),
- **add departments** (function-based units),
- **add groups** (cross-functional units),
- manage **projects** and project members/roles (Q20).

Suggested views inside the tab:

| View | Content |
|---|---|
| Members | directory (name, title, department, groups, level, status) |
| Departments | department cards with members and lead |
| Groups | group cards with mixed members |
| Projects | project list with members and roles |

---

## 2. Projects

- Many Projects can exist inside one Team.
- Examples: "Product assurance", "Team collaboration".
- A member can be part of several projects with a per-project role (`Admin`, `Editor`, `Viewer`, … – Q5).
- Projects can own Goals, Tasks, Trainings, Events and Space items.

---

## 3. Chatroom

Conversation types:

| Type | Description |
|---|---|
| **Direct message** | 1:1 between two members. |
| **Group chat** | Ad-hoc multi-person conversation. |
| **Channel** | Persistent topic-based conversation (org-wide or department/group scoped). |

Modern messaging features expected:

- Text messages with emojis
- File and image attachments
- Replies / threads
- Reactions
- Mentions (`@user`, `@group`)
- Read receipts
- Typing indicators
- Edit / delete own messages
- Search in conversation
- Pinned messages
- Unread badges and notification preferences

**Implemented now:** direct messages, group chats, team channels, replies, message search, pinning (owners/admins/managers), deleting own messages (admins can delete any) and attachment name references.
**Not implemented yet (needs a realtime presence/reaction design):** reactions, read receipts, typing indicators, message editing, threads.
*(Media uploads are limited by the Spark plan – no Cloud Storage; see `06-media-storage-options.md`.)*

---

## 4. Space

Space is the knowledge and file hub.

### 4.1 Files (Google-Drive-like)

- Folder / file tree with nested folders.
- Each item has a name, type, owner, updated date and an access scope.
- Actions: open, rename, move, delete (permission-gated).
- Access scopes: Team-wide, Department, Group, Project, or Leads only.

### 4.2 Announcements

Announcements are structured posts (not chat messages) with:

| Field | Required |
|---|---|
| Title | ✓ |
| Description / body | ✓ |
| Attached files[] | – |
| Audience: groups and/or departments | ✓ (default: all) |
| Pinned | – |

Publishing an announcement produces a **notification** for the addressed audience.

**Implemented now:** nested folders per Space (`spaces/{spaceId}/folders`, files carry `folderId`), breadcrumb navigation, create/delete folders, file index entries inside folders, and announcements with attached file references plus group/department addressing. File *contents* still cannot be uploaded on the Spark plan (see `06-media-storage-options.md`).

---

## 5. Events

Event types (fixed list + custom):

1. Group Meetings
2. Department Meetings
3. Training Sessions
4. Deadlines
5. Workshops
6. Feedback
7. In-person events
8. Custom

Event fields: title, type, date, start, end, location, participants (members / groups / departments), description, recurrence (one-time / repeating), project link (optional).

Events appear in the Calendar and can notify participants. Owners, admins and managers can edit them; participants are told.

- **Colour:** one of nine, or automatic from the event type.
- **Location:** a saved location, or another place chosen on a map (OpenStreetMap, free, no key). Owners and admins keep the saved locations in Settings (`organizations.settings.locations`, up to 50). The map looks up an address only when someone presses *Search* or moves the pin.
- **Online link:** pasted, or made with *Create link* (a hard to guess Jitsi Meet room; the first person to open it signs in there).

---

## 6. Goals & Tasks

- **Goals** belong to a member and may link a Project, a Field and Skills to acquire (see `02-people-profile-and-skills.md`).
- **Tasks** are assigned work with assignee, project, priority, status (`todo` → `in_progress` → `done`), deadline and completion date.
- Completed tasks and completed trainings feed **Level** progression.

---

## 7. Notifications

Single Notification Center fed by:

- Training assigned / published / completed
- Goal and feedback updates
- Task assigned / completed
- Announcements published to an audience
- Event created / changed
- Level-up / phase changes
- Mentions

**Mentions:** "@Name" in chat, training blocks, events, tasks, notes and announcements. It is saved as plain text and marked when shown. Only people who can open the place are told. Employees can only send this notice to people in the same chat (`isChatMention` in `firestore.rules`).

Each notification has a category, title, detail and a route target. Read state is per user. Preferences can mute categories.
