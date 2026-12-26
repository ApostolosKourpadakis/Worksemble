# Open Questions

Status: partially answered. Each question still has a **recommended default** so implementation can continue.

**Answers received (2026-12-22):**
- **Q1 – naming:** the workspace is the **Team**; the old "Personnel" tab is renamed **"Members"**.
- **Q8 – signup fields:** First Name, Last Name, Username, Password, Email, Date of Birth, Account Type. Everything else is filled later from the profile-completion banner.
- **Q11 – levels/phases:** levels are assigned individually per user (starting at 1); phases belong to the workspace starting from its creation date, and admins can adjust phase length.
- **Q14 – template versioning:** assigned trainings are snapshots – editing a template never affects them; new trainings pick up the new template version.
- **Q18 – media:** research free storage options first before deciding on a paid plan (see `06-media-storage-options.md`).

---

## A. Team & hierarchy

**Q1. "Team" naming collision.** "Team" is the workspace, but the people tab is also renamed "Team". Should the UI call the workspace "Team" and the tab "Team" (with subtitle "Members, departments & groups"), or keep "Workspace" for the tenant and "Team" only for the tab?
→ *Recommended:* workspace = "Team", tab = "Team" (subtitle clarifies), since the brief defines both that way.

**Q2. Can one user belong to multiple Teams?** The current membership model allows it.
→ *Recommended:* yes, a user can be a member of several Teams (switch workspace), each with its own level/phase.

**Q3. Department membership: one or many?** Can a member be in more than one department (e.g., 80% Accounting, 20% Data)?
→ *Recommended:* one primary department per Team membership, plus optional secondary departments later.

**Q4. Groups: who creates them and how many per user?** The brief says groups are organized by the owner.
→ *Recommended:* owner (and admin?) creates groups; a member can belong to many groups.

**Q5. Project roles.** Which roles exist and who can assign them? Proposed: `Admin`, `Editor`, `Viewer`.
→ *Recommended:* Project Admin / Editor / Viewer, assigned by Team owners/admins and Project Admins.

**Q6. Can a Project span Teams?** e.g., a client project shared by two workspace Teams.
→ *Recommended:* no for v1; a project belongs to exactly one Team.

**Q7. Can Groups or Departments be members of a Project?** Or only individual users?
→ *Recommended:* individuals for v1; groups/departments can be assigned *training* and *events*, but not project membership.

**Q20. Is Project management done from the Team tab?** The brief lists users, departments and groups there but not projects.
→ *Recommended:* yes, add a Projects view to the Team tab.

---

## B. Profiles & skills

**Q8. Which fields are strictly required at signup, and what counts as a "complete" profile later?**
→ *Recommended:* signup = first/last name, username, email, birth date, password. Complete later = profile pic, gender, nationality, city, professional title, field, industry, at least 3 skills, education level. Banner hides at that point.

**Q9. Skill proficiency scale.** How is a skill level expressed?
→ *Recommended:* 0–100 (matches the current product's "≥ 80" rule); display as Beginner/Intermediate/Advanced/Expert.

**Q10. Certifications structure.** Name + issuer + date + optional file/link? Can admins add certifications on behalf of a member?
→ *Recommended:* `{ name, issuer, issuedAt, referenceUrl?, addedBy }`; the member adds them, admins can too.

**Q10b. Username uniqueness.** Global or per Team?
→ *Recommended:* global uniqueness on signup (case-insensitive), checked before creating the account.

---

## C. Levels & phases

**Q11. Level/phase scope.** Is level per Team membership or global per user? Who owns a phase (member or whole Team)?
→ *Recommended:* level per Team membership; phases defined by the Team but tracked per member.

**Q12. Leveling formula.** How many points do tasks/trainings/skills give, and what are the thresholds?
→ *Recommended:* start simple – training completed = 10 pts, task completed = 5 pts, skill acquired = 15 pts; level N requires `N × 100` cumulative points (tunable in `LevelRule`).

**Q13. What happens to unfinished tasks/trainings when a phase ends?**
→ *Recommended:* they carry over to the next phase; the phase snapshot records what was completed.

---

## D. Training system

**Q14. Template versioning.** If a Template is edited after a Training was assigned, should existing Trainings change?
→ *Recommended:* snapshot the template into the Training at assignment time (existing assignments stay stable); new assignments use the new version.

**Q15. "Interconnected modules".** Does it mean simple ordering, prerequisites, or branching between modules?
→ *Recommended:* ordered chapters for v1; module-level branching later.

**Q16. Player time dimension.** What exactly should time do?
→ *Recommended:* per-block minimum dwell time (optional) and optional timed quizzes for v1; release schedules later.

**Q17. Multi-answer quizzes?** Single choice only, or multiple choice too?
→ *Recommended:* support both; `correctIndexes[]`.

**Q18. Media storage.** On the free Spark plan there is no Cloud Storage. How should images/video/audio/attachments be stored until Blaze?
→ *Recommended:* store external URLs and file-name references now; enable real uploads when Cloud Storage is available. Audio recording can produce a local blob that needs storage – defer until then.

**Q19. Predefined templates.** Who authors them and in which industry categories?
→ *Recommended:* Worksemble authors a starter set per industry; they appear in a "Worksemble Library" section of Templates.

---

## E. Collaboration

**Q21. Chat feature priority.** Which of the modern chat features are must-have for v1?
→ *Recommended v1:* attachments, replies, reactions, mentions, read receipts, unread badges. Later: typing indicators, threads, search, pinned messages.

**Q22. Announcement audience.** Can an announcement target multiple groups *and* departments at once?
→ *Recommended:* yes – a list of targets; empty list = everyone.

**Q23. Event participants.** Can a Group or Department be invited as a whole?
→ *Recommended:* yes – participants may be members, groups or departments.

**Q24. Goal "Field" list.** The brief says 10–20 predefined fields. The current app has 12 industry-style options (`Technology & Software`, `Retail & Commercial`, …). Reuse or redefine?
→ *Recommended:* define a dedicated list of ~16 professional fields (Finance, Marketing, Engineering, HR, Design, Data & Analytics, Operations, Sales, Legal, Product, Research, Education, Healthcare, Customer Success, IT, Other/Custom).

**Q25. Space file model.** Real uploaded files vs indexed references?
→ *Recommended:* same answer as Q18 – metadata + URL references on Spark, real files with Blaze.
