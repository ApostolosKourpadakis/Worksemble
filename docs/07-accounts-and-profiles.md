# Accounts and profiles

How registration, login and user profiles work, and what was wrong before.

## What was broken

1. **No login at all in a fresh clone.** `.env.local` is git-ignored, so a new clone has no Firebase settings. The app then silently opened the sample-data demo, with no sign-up or sign-in. It now shows a setup notice, and Vite prints a warning.
2. **Accounts could be left half-created.** The organization, directory record and profile were saved in separate steps, so a failure in between left an account without a profile, and nothing repaired it. Everything is now one atomic write, and a missing profile is requested at the next login.
3. **Usernames were not unique.**
4. **The recovery form skipped date of birth and separate first and last names.**
5. **The app said a verification email had been sent, but it never was.**
6. **A failed sign-out could hang** on "Signing out...", and a workspace that finished loading after sign-out could reopen.
7. **Failed profile saves discarded what had been typed**, and owners' name changes were lost on reload.

## Registration

Required: first name, last name, username, password, email, date of birth and account type. Organization accounts also name their organization.

1. The form is validated and the username checked before any account exists.
2. Firebase Authentication creates the account. The password goes there and nowhere else.
3. One batch writes the five documents below. Either all exist or none do.
4. Firebase sends a verification email. It does not block access.

If step 3 fails, the retry button or the next login finishes the setup without creating a second account.

## Data structure

| Document | Holds | Who can read it |
| --- | --- | --- |
| `users/{uid}` | Private profile | Only that person |
| `usernames/{lowercase name}` | `createdAt` only | Anyone, one name at a time (needed before sign-up) |
| `organizations/{orgId}` | Organization or personal workspace | Its members |
| `organizations/{orgId}/members/{uid}` | Role and status; decides all permissions | That person and employers |
| `organizations/{orgId}/employees/{employeeId}` | Directory entry: name, work email, title, department, team, picture, skills, certifications | Its members |

Three things are kept separate:

- **Account type** (`users.accountType`): individual or organization. Permanent, and grants nothing.
- **Membership** (`members/{uid}`): one per organization, so a person can belong to several.
- **Role** (`members.role`): owner, admin, manager or employee, separately in each organization.

`users.memberships` is a convenience copy. Security rules never trust it.

### Where each profile field lives

| Field | Location |
| --- | --- |
| Name, username, email, date of birth, account type | `users/{uid}` |
| Gender, nationality, city | `users/{uid}` |
| Professional title, professional field, industry (stored as `field`) | `users/{uid}` |
| Education level, degree, field of study, specialization, interests | `users/{uid}` |
| Picture, skills, certifications | `users/{uid}`, copied to `employees/{employeeId}` for colleagues |
| Department | `employees/{employeeId}`. Employers can change their own; employees cannot, because it controls access to spaces |
| Project role | `projects/{projectId}.memberRoles` |
| Trainings completed | `trainingProgress/{employeeId}/modules` |
| Tasks completed | `tasks` with status `done` |

The last three are read from their own records and shown under "Work record".

Pictures are cropped and shrunk to 192 px in the browser and stored in the document, because Cloud Storage needs a paid plan.

## Unique usernames

A username is reserved by `usernames/{lowercase name}`. The rules accept a profile only if the reservation is created in the same write, so two people submitting at once cannot both succeed. Renaming releases the old name. Accounts from before this change reserve their username at the next login; if someone else already has it, they choose another when they next save their profile.

## Profile completion

The rules are in `js/cloud/profile-model.ts`. A profile is complete when these 14 fields are filled in: first name, last name, username, date of birth, gender ("Prefer not to say" counts), picture, nationality, city, professional title, professional field, industry, at least one skill, education level and at least one interest. New accounts start at 29%.

Degree, field of study, specialization and certifications do not count, because not everyone has them. Department and work records do not count, because the organization owns them.

The banner appears on the home page until the profile is complete. Dismissing it hides it for seven days on that device.
