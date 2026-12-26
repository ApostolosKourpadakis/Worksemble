# People, Profiles, Skills & Progression

Status: source-of-truth draft v0.1. Companion to `01-domain-model.md`.

---

## 1. User data catalogue

The brief defines 23 data points (a–w). Below each is mapped to where it lives, when it is collected and its visibility.

| # | Field | Stored in | Collected at signup | Editable later | Visibility |
|---|---|---|---|---|---|
| a | **First Name** | User profile | ✓ (required) | ✓ | Team |
| b | **Last Name** | User profile | ✓ (required) | ✓ | Team |
| c | **Username** | User profile | ✓ (required) | ✓ | Team |
| d | **Email** | Firebase Auth + profile | ✓ (required) | – (Auth-managed) | Team |
| e | **Password** | **Firebase Auth only** | ✓ (required) | reset via email | Never stored in Firestore |
| f | **Birth Date** | User profile | ✓ (required) | ✓ | Private / limited |
| g | **Gender** | User profile | – | ✓ via profile completion | Private / limited |
| h | **Profile Pic** | User profile | – | ✓ | Team |
| i | **Nationality** | User profile | – | ✓ | Team |
| j | **City of Residence** | User profile | – | ✓ | Team |
| k | **Professional Title** | User profile | – | ✓ | Team |
| l | **Professional Field** | User profile | – | ✓ | Team |
| m | **Industry** | User profile + Team | – | ✓ | Team |
| n | **Department** | Membership | – (assigned by admin/onboarding) | ✓ by admin | Team |
| o | **Project role** | ProjectMembership | – | ✓ by project admin | Project |
| p | **Trainings Completed** | Derived counter | – | – | Team / own |
| q | **Skills** | MemberSkill[] | – | ✓ | Team |
| r | **Certifications** | Certification[] | – | ✓ | Team |
| s | **Tasks Completed** | Derived counter | – | – | Team / own |
| t | **Highest Education Level** | User profile | – | ✓ | Team |
| u | **Degree** | User profile | – | ✓ | Team |
| v | **Field of Study** | User profile | – | ✓ | Team |
| w | **Specialization** | User profile | – | ✓ | Team |
| x | **Interests** | User profile | – | ✓ | Team |

**Password rule:** passwords exist only inside Firebase Authentication. They are never written to Firestore, logs or documentation.

**Derived counters:** "Trainings Completed" and "Tasks Completed" are computed from `TrainingProgress` (completed) and `Task` (done, assignee) so they can never drift. Cached counters may be added later for performance.

---

## 2. Profile completion flow

1. **Signup (required):** First Name, Last Name, Username, Email, Date of Birth, Password, Account Type (Individual / Organization). Organizations also name their Team at signup. Field / professional title / team size move to the completion step.
2. After login, a **banner** invites the user to complete their profile.
3. Clicking the banner opens the **profile completion** page (same route as Profile, in completion mode) where the remaining fields (g, h, i, j, k, l, m, q, r, t, u, v, w, x) are filled.
4. The banner disappears once the completion threshold is met.
5. Admins can see who has an incomplete profile (for onboarding follow-up).

**Open:** the exact threshold that counts as "complete" (see `05-open-questions.md` Q8).

---

## 3. Skills catalogue (44 predefined + Custom)

Skills are selected when completing a profile, creating a Goal or completing a Training. Each acquired skill stores a proficiency level.

1. Marketing
2. Sales
3. Accounting
4. Human Resources
5. Advertising
6. Branding
7. Photoshop
8. Data Analysis
9. Front-end Development
10. Back-end Development
11. Full Stack Development
12. Business Planning
13. Business Intelligence (BI)
14. Communication
15. Graphic Design
16. Research & Development (R&D)
17. Editing
18. Event Planning
19. Microsoft Office Tools
20. AI Tools
21. Product Management
22. Leadership
23. Copywriting
24. IT Operations
25. Logistics Management
26. Social Media Management
27. Negotiations
28. Operations Management
29. Strategy
30. Public Relations
31. Quality Assurance
32. Risk Management
33. Public Speaking
34. Teamwork
35. UI/UX Design
36. Video Production
37. Photography
38. Web Development
39. Creative Writing
40. Content Creation
41. Statistical Analysis
42. Market Research
43. Cross-Cultural Competence
44. Time Management
45. **Custom** (user-defined label)

Rules:
- The catalogue is a shared constant; custom skills are stored per Team (or user) and can be reused by that Team.
- A MemberSkill has `{ skillId | customName, level, source (training / goal / manual), acquiredAt }`.
- Training completion may raise a skill to a minimum level (the current product uses "≥ 80%").

---

## 4. Levels & phases

- Every new user starts at **Level 1** (levels are per user, not per workspace).
- **Phases belong to the workspace/Team**: they start from the Team's creation date and have a default duration of **3 months**. Owners/admins can lengthen or shorten a phase to fit the team's needs.
- Level increases are earned from:
  1. completion of **Tasks** assigned for the phase,
  2. completion of **Trainings** assigned,
  3. **Skills** acquired.
- **Implemented model:** completed training = 10 pts, completed task = 5 pts, acquired skill = 15 pts, completed goal = 20 pts, certification = 20 pts; `level = 1 + floor(points / 100)`. Levels are computed per member from the merged skill set (profile skills mirrored into the member directory + Growth record), so they always match the underlying records.
- **Phases:** computed from the Team's `createdAt` and a `phaseMonths` workspace setting (default 3, editable 1–12 by owners/admins in Settings). The current phase window is shown in Settings.

```
Membership (level 1)
   └── Phase (3 months)
         ├── assigned Tasks    ──> points
         ├── assigned Trainings ──> points
         └── acquired Skills    ──> points
   └── Level up when points ≥ LevelRule[level+1].requiredPoints
```

The exact point values, level cap and what happens to unfinished items at phase end are **open**.

---

## 5. Goals

A Development Goal stores:

| Field | Required | Notes |
|---|---|---|
| `title` | ✓ | e.g., "Master service recovery" |
| `projectId` | – | linked Project, if one exists |
| `field` | – | predefined field list (10–20 options) or Custom |
| `skills[]` | – | skills to be acquired (catalogue names, including custom) |
| `status` | ✓ | In Progress / Completed |
| `due` | – | target date |
| `completedAt` | – | set on completion |

Completing a linked Training auto-completes goals that reference it (existing product behaviour) and awards the linked skills.

Completing a goal grants its `skills` to the member's Growth record at a baseline of **60%**; training completion raises the same skill to at least **80%**. Skills are never removed when a goal is reopened.

**Cross-section sync (implemented):** saving the profile copies `skills` and `certifications` into `organizations/{orgId}/employees/{employeeId}` (rules allow members to update only those two fields on their own directory record). On workspace load the client merges profile skills, directory skills and Growth-record skills (highest level wins) and reconciles the union back into `users/{uid}` and the directory record. Goal and training completions write to Growth; the owner/admin Growth reconciliation mirrors directory skills into Growth, and each member's own boot reconcile copies Growth skills into their profile. The Members table, Growth panel, member profile modal, Add Goal modal and training-builder skill suggestions all read this merged skill set, and `computeMemberLevel` counts its skills along with completed trainings (10), tasks (5), goals (20) and certifications (20).
