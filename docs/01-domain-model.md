# Worksemble Domain Model

Status: **source-of-truth draft v0.1** · Based on the product-owner brief of 2026-12-22.
Open items are tracked in `05-open-questions.md`. This document set describes the target logic and data structure; it does not describe the current implementation.

---

## 1. Core product principle: Training-first

Worksemble is a **training-first** workforce platform.

- Training is the primary product. Metrics, schedules, chat, spaces and events are supporting modules that make training usable in a real organization.
- Worksemble must be **equally appealing to individual users**, not only organizations. An Individual account is not a reduced product: it gets the same Team / Project / Template / Training structure, just with a single person. An individual can organize information and pass it on to other individuals (training-first).
- Any feature decision should first answer: *does this make creating, assigning, experiencing or tracking training better?*

---

## 2. Top-level hierarchy

```
Team  (the workspace created at signup)
├── Projects                      workstreams; members carry a project role
├── Departments                   function-based organizational units
├── Groups                        cross-functional collections of people
├── Members                       users with a membership in this Team
├── Templates  →  Modules  →  Blocks      training content
├── Trainings                     assigned instances built from templates
├── Goals · Tasks · Events
├── Chatrooms                     direct / group / channel conversations
├── Spaces                        files (Drive-like) + announcements
└── Notifications
```

### Definitions

| Term | Definition | Examples |
|---|---|---|
| **Team** | The workspace created when an account signs up. Top-level container for everything. | "QA team" |
| **Project** | A workstream inside a Team. Members can have a project-specific role. | "Product assurance", "Team collaboration" |
| **Department** | A function-based unit mirroring a real department. Titles, sizes and membership are defined by the admins. | "Accounting", "Data" |
| **Group** | A cross-functional collection created by the owner. Unlike departments, groups mix fields, levels and regions. | "Sophie (HR), Elena (Marketing), Mario (Upper Management), Tania (Interns)" |
| **Member** | A user's membership in a Team (carries department, groups, level, phase, team role). | |
| **Phase** | A workspace-wide progression period, starting from the Team's creation date. Default length **3 months**; owners/admins can make phases longer or shorter to fit the team. | "Phase 1 · Dec 2026 – Mar 2027" |
| **Level** | A **per-user** progression rank. Every new user starts at **Level 1**. Increased by completed tasks, completed trainings and acquired skills. | |

**Hierarchy rule:** Team → Projects and Team → Departments/Groups. Departments and Groups are two *different ways* of grouping the same members: departments by function, groups deliberately across functions.

---

## 3. Entity catalogue

### 3.1 Identity & people

| Entity | Identity | Scope | Purpose | Key fields |
|---|---|---|---|---|
| **User** | `uid` (Firebase Auth) | Global | The person's account and profile. | first/last name, username, email, birth date, gender, photo, nationality, city, title, field, industry, education, interests |
| **Team** | `teamId` | Workspace | The tenant / workspace. | name, accountType (`individual` \| `organization`), industry, timezone, language, createdBy |
| **Membership** | `(teamId, uid)` | Team | Authorizes a user inside a Team and stores team-scoped attributes. | teamRole, departmentId, groupIds[], level, phaseId, status |
| **Department** | `departmentId` | Team | Function-based unit. | name, description, leadId, memberIds[] |
| **Group** | `groupId` | Team | Cross-functional unit. | name, description, createdBy, memberIds[] |
| **Project** | `projectId` | Team | Workstream. | name, description, status, memberEmployeeIds[], memberRoles{empId: Admin/Editor/Viewer}, createdBy |
| **ProjectMembership** | `(projectId, empId)` | Project | Project role of a member (embedded in the Project document in the current schema). | projectRole (Admin / Editor / Viewer) |

### 3.2 Development & training

| Entity | Identity | Scope | Purpose | Key fields |
|---|---|---|---|---|
| **Skill** | `skillId` or catalogue name | Global catalogue + Team customs | Skill taxonomy. | name, isCustom |
| **MemberSkill** | `(memberId, skillId)` | Membership | Acquired skill with proficiency. | level, acquiredAt, source |
| **Certification** | `certificationId` | User | External certification. | name, issuer, date, reference |
| **Goal** | `goalId` | Member | Development goal. | title, projectId?, field, skillIds[], status, due, completedAt |
| **Template** | `templateId` | Team | Reusable training blueprint. | title, industry, summary, modules[], createdBy |
| **Module** | `moduleId` | Template | A chapter inside a template. | title, description, category, order, blocks[], connections |
| **Block** | `blockId` | Module | One content element. | type, payload, order, style, conditions |
| **Training** | `trainingId` | Team | An assigned training instance. | templateId (+ version), title, assignedTo[], dueDate, status |
| **TrainingProgress** | `(trainingId, memberId)` | Member | Per-member progress. | completed, score, per-block state, startedAt, completedAt |
| **Phase** | `phaseId` | Team | Time-boxed progression period. | name, startsAt, endsAt, defaultMonths (3) |
| **LevelRule** | `level` | Team | Thresholds for leveling. | requiredPoints, rewards |

### 3.3 Collaboration

| Entity | Identity | Scope | Purpose | Key fields |
|---|---|---|---|---|
| **Task** | `taskId` | Team | Assigned work. | title, assigneeId, projectId?, priority, status, deadline, completedAt |
| **Event** | `eventId` | Team | Calendar item. | type, title, date, start, end, location, participants[], recurrence |
| **ChatChannel** | `channelId` | Team | Conversation. | kind (`direct` \| `group` \| `channel`), name, topic, memberIds[] |
| **Message** | `messageId` | Channel | Chat message. | senderId, text, attachments[], replyTo?, reactions[], createdAt |
| **Space** | `spaceId` | Team | File/announcement container. | name, access (`all` \| `leads` \| `department` \| `group` \| `project`) |
| **SpaceItem** | `itemId` | Space | Folder or file entry. | parentId, kind (`folder` \| `file`), name, mime, url/ref |
| **Announcement** | `announcementId` | Space | Addressed announcement. | title, description, attachments[], audience (groups/departments), pinned |
| **Notification** | `notificationId` | Team | User-facing notice. | category, title, detail, route, targetId, visibleTo, recipientId |
| **ReadMarker** | `(notificationId, uid)` | Notification | Read receipt. | readAt |

---

## 4. Relationships (cardinality)

```
User 1 ──< Membership >── 1 Team              (a user may belong to several Teams)
Team 1 ──< Project
Team 1 ──< Department
Team 1 ──< Group
Membership >── 1 Department (primary)          [open: multiple departments?]
Membership >── N Groups
Project 1 ──< ProjectMembership >── 1 User
Team 1 ──< Template 1 ──< Module 1 ──< Block
Template 1 ──< Training 1 ──< TrainingProgress >── 1 Membership
Membership 1 ──< Goal >── N Skill
Membership 1 ──< Task
Team 1 ──< Event >── N participants (member / group / department)
Team 1 ──< ChatChannel 1 ──< Message
Team 1 ──< Space 1 ──< SpaceItem
Space 1 ──< Announcement >── N audience (group / department)
Team 1 ──< Phase 1 ──< LevelRule
```

---

## 5. Roles & authorization (draft)

### Team roles (existing vocabulary)
| Role | Meaning |
|---|---|
| **Owner** | Creator of the Team. Full control, including Groups and Team settings. |
| **Admin** | Manages people, departments, projects, content and settings (HR-private access). |
| **Manager** | Manages content and sees the team; limited admin actions. |
| **Employee** | Consumes assigned training/tasks, uses chat and spaces they can access. |

### Project roles (to confirm)
`Admin`, `Editor`, `Viewer` are proposed. Project roles only apply inside a project.

### Draft permission matrix
| Capability | Owner | Admin | Manager | Employee |
|---|---|---|---|---|
| Team settings, departments, groups | ✓ | ✓ | – | – |
| Create projects / assign project roles | ✓ | ✓ | ? | – |
| Create/edit templates & trainings | ✓ | ✓ | ✓ | – |
| Assign trainings / tasks | ✓ | ✓ | ✓ | – |
| Read all members | ✓ | ✓ | ✓ | ✓ |
| HR-private records | ✓ | ✓ | – | – |
| View own Growth/training | ✓ | ✓ | ✓ | ✓ |

---

## 6. Visibility model

- **Team-wide** – visible to every member (public spaces, org-wide channels).
- **Department / Group scoped** – spaces, announcements, events addressed to a department or group.
- **Project scoped** – project members only (project files, project goals).
- **Private** – own profile fields, own progress, own notifications; HR-private data is owner/admin only.

---

## 7. Naming changes & terminology

| Current | Target |
|---|---|
| "Personnel" tab | **"Members"** tab |
| "Organization" (product language) | **"Team"** (workspace) |
| Organization `departments` / `teams` string arrays | First-class **Department** and **Group** entities |
| "Admin Home" | Keep |
| "Growth" | Keep (skills, goals, milestones, feedback) |

> ✅ Resolved: the workspace is the **Team**; the people tab is **"Members"** (`05-open-questions.md` Q1).

---

## 8. Migration impact (for later implementation)

1. `organizations/{orgId}` → conceptually `teams/{teamId}` (path may stay for migration).
2. `departments` / `teams` arrays → documents with ids, descriptions and members.
3. Add `projects`, `groups`, `phases`, `levelRules` collections.
4. `templates` currently store flat `blocks` → must become `Template → Modules → Blocks`.
5. `employees` currently mixes directory person + membership data → split into User profile (global) and Membership (team-scoped).
6. Skill catalogue must be added (44 predefined + custom).
7. Goal gains `projectId`, `field`, `skillIds[]`.
8. Training player must support horizontal/zoom/branching states.
