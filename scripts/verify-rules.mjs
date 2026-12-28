/* Static guardrail audit of firestore.rules and storage.rules (Spark / free-plan mode).
 *
 * These checks are not a replacement for the emulator test suites
 * (npm run test:rules); they catch accidental regressions such as a blanket
 * `allow read: if true`, an unguarded client write, answer keys or HR notes that are
 * no longer employer-gated, or a missing invite/claim constraint.
 *
 * Run with: npm run verify:rules
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const firestoreRules = stripComments(fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8'));
const storageRules = stripComments(fs.readFileSync(path.join(root, 'storage.rules'), 'utf8'));

function stripComments(text) {
  return text.replace(/\/\/[^\n]*/g, '');
}

/** Inner text of the brace block that opens at `openBraceIndex`. */
function blockAt(text, openBraceIndex) {
  let depth = 0;
  for (let i = openBraceIndex; i < text.length; i++) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(openBraceIndex + 1, i);
    }
  }
  return null;
}

/** Finds `match /<pattern> ... {` blocks in text. */
function matchBlocks(text) {
  const out = [];
  const re = /match\s+\/([^\s]+)\s*\{/g;
  let m;
  while ((m = re.exec(text))) {
    const open = m.index + m[0].length - 1; // trailing `{` of the match header
    const inner = blockAt(text, open);
    if (inner === null) continue;
    out.push({ pattern: m[1], body: inner, start: m.index, open, end: open + inner.length + 2 });
  }
  return out;
}

function findBlock(blocks, pattern) {
  return blocks.find(b => b.pattern === pattern) || null;
}

function childPatterns(body) {
  const patterns = [];
  let i = 0;
  while (i < body.length) {
    const idx = body.indexOf('match /', i);
    if (idx === -1) break;
    const rest = body.slice(idx);
    const m = rest.match(/^match\s+\/([^\s]+)\s*\{/);
    if (!m) { i = idx + 6; continue; }
    const open = idx + m[0].length - 1;
    const inner = blockAt(body, open);
    if (inner === null) break;
    patterns.push(m[1]);
    i = open + inner.length + 2;
  }
  return patterns;
}

function hasAll(text, snippets) {
  return snippets.every(s => text.includes(s));
}

const results = [];
function check(group, name, ok, detail = '') {
  results.push({ group, name, ok: Boolean(ok), detail });
}

/* ------------------------------------------------------------------ */
/* Firestore rules                                                     */
/* ------------------------------------------------------------------ */

const fsBlocks = matchBlocks(firestoreRules);
const orgMatch = firestoreRules.match(/match\s+\/organizations\/\{orgId\}\s*\{/);
if (!orgMatch) {
  console.error('Could not locate organizations/{orgId} block in firestore.rules');
  process.exit(1);
}
const orgOpen = orgMatch.index + orgMatch[0].length - 1;
const orgBody = blockAt(firestoreRules, orgOpen);
const orgBlocks = matchBlocks(orgBody);

/* Blanket access */
const unconditional = [...firestoreRules.matchAll(/allow\s+[a-z,\s]+:\s*if\s+true\s*;/g)].map(m => m[0].trim());
// Public reads, one document at a time, needed before an account exists: a username reservation (no personal data)
// and an invitation, which only someone who knows its code can find.
const publicUsernameGet = (firestoreRules.match(/match\s+\/usernames\/\{name\}\s*\{\s*allow get: if true;/g) || []).length;
const publicCodeGets = (firestoreRules.match(/match\s+\/(invites|inviteCodes)\/\{code\}\s*\{\s*allow get: if true;/g) || []).length;
check('blanket', 'firestore.rules contains no unconditional `allow ... if true` (except username availability and invitation codes)',
  publicUsernameGet === 1 && publicCodeGets === 2 && unconditional.length === 3 && unconditional.every(rule => rule === 'allow get: if true;'), unconditional.join(' ; '));

const signedInOnly = [...firestoreRules.matchAll(/allow\s+[a-z,\s]+:\s*if\s+(request\.auth\s*!=\s*null|signedIn\(\))\s*;/g)].map(m => m[0].trim());
check('blanket', 'no rule allows access based only on being signed in', signedInOnly.length === 0, signedInOnly.join(' ; '));

const claimGrant = /request\.auth\.token(?:\.get\(['"](?:orgs?|roles?|admin|permissions?)['"]|\.(?:orgs?|roles?|admin|permissions?)\b)/.test(firestoreRules);
check('blanket', 'authorization never relies on custom role claims (membership docs are the source of truth)', !claimGrant);
check('blanket', 'identity-token use is limited to verified email for invitations', !/request\.auth\.token\.(?!email\b|email_verified\b|get\('email_verified')/.test(firestoreRules));
check('blanket', 'no catch-all `match /{document=**}` allow rule', !/match\s+\/\{document=\*\*\}/.test(firestoreRules));

/* Organizations + members */
check('org', 'organizations: signed-in users can create (Spark mode) with owner + validation',
  /allow\s+create:\s*if\s+signedIn\(\)[\s\S]*?createdBy\s*==\s*request\.auth\.uid[\s\S]*?name\s+is\s+string[\s\S]*?departments\s+is\s+list[\s\S]*?settings\s+is\s+map/.test(orgBody));
check('org', 'organizations: optional accountType and teamSize are validated on create',
  /'accountType'\s+in\s+request\.resource\.data[\s\S]*?in\s+\['individual',\s*'organization'\][\s\S]*?'teamSize'\s+in\s+request\.resource\.data[\s\S]*?is\s+string/.test(orgBody));
check('org', 'organizations: list and delete are denied', /allow\s+list:\s*if\s+false\s*;/.test(orgBody) && /allow\s+delete:\s*if\s+false\s*;/.test(orgBody));
check('org', 'organizations: update is admin-only over a fixed field whitelist',
  /allow\s+update:\s*if\s+isAdmin\(orgId\)[\s\S]*?hasOnly\(\[[^\]]*'name'[^\]]*'departments'[^\]]*'settings'[^\]]*'updatedAt'/.test(orgBody));

const membersBlock = findBlock(orgBlocks, 'members/{uid}');
check('org', 'members: read is self or employer', Boolean(membersBlock) && /allow\s+get:\s*if\s+isSelf\(uid\)\s*\|\|\s*isEmployer\(orgId\)/.test(membersBlock.body));
check('org', 'members: list is employer-only', Boolean(membersBlock) && /allow\s+list:\s*if\s+isEmployer\(orgId\)/.test(membersBlock.body));
check('org', 'members: writes go through guarded create/update/delete helpers (no blanket write)',
  Boolean(membersBlock) && !/allow\s+write\s*:/.test(membersBlock.body)
  && /allow\s+create:\s*if\s+canCreateMember\(orgId,\s*uid\)/.test(membersBlock.body)
  && /allow\s+update:\s*if\s+canUpdateMember\(orgId,\s*uid\)/.test(membersBlock.body)
  && /allow\s+delete:\s*if\s+canDeleteMember\(orgId,\s*uid\)/.test(membersBlock.body));

const expectedChildren = [
  'departments/{departmentId}', 'groups/{groupId}', 'projects/{projectId}',
  'members/{uid}', 'employees/{employeeId}', 'hrPrivate/{employeeId}', 'growth/{employeeId}',
  'trainingProgress/{employeeId}', 'trainings/{trainingId}', 'templates/{templateId}', 'activityLog/{entryId}',
  'spaces/{spaceId}', 'channels/{channelId}', 'events/{eventId}', 'tasks/{taskId}',
  'notifications/{notificationId}', 'invites/{code}', 'joinRequests/{uid}'
];
const actualChildren = childPatterns(orgBody);
const missingChildren = expectedChildren.filter(p => !actualChildren.includes(p));
const extraChildren = actualChildren.filter(p => !expectedChildren.includes(p));
check('org', 'every organization subcollection has an explicit rule block', missingChildren.length === 0 && extraChildren.length === 0,
  missingChildren.length ? `missing: ${missingChildren.join(', ')}` : extraChildren.length ? `unexpected: ${extraChildren.join(', ')}` : '');

/* Member management helpers (escalation guards) */
check('guards', 'member bootstrap: only the org creator may add themselves as the first owner',
  /let\s+bootstrap\s*=\s*isSelf\(uid\)[\s\S]*?role\s*==\s*'owner'[\s\S]*?getAfter\(orgRef\(orgId\)\)\.data\.createdBy\s*==\s*request\.auth\.uid/.test(firestoreRules));
check('guards', 'member staff adds: owner any role, admin only manager/employee, never self',
  /let\s+staff\s*=\s*\(isOwner\(orgId\)\s*\|\|\s*\(isAdmin\(orgId\)\s*&&\s*request\.resource\.data\.role\s+in\s+\['manager',\s*'employee'\]\)\)[\s\S]*?uid\s*!=\s*request\.auth\.uid/.test(firestoreRules));
check('guards', 'member invites: verified email + pending + invitedRole + linked authUid required',
  /let\s+claim\s*=\s*isSelf\(uid\)[\s\S]*?hasVerifiedEmail\(\)[\s\S]*?data\.authUid\s*==\s*uid[\s\S]*?data\.email\s*==\s*request\.resource\.data\.email[\s\S]*?get\('invitedRole',\s*null\)\s*==\s*request\.resource\.data\.role[\s\S]*?get\('inviteStatus',\s*null\)\s*==\s*'pending'/.test(firestoreRules));
check('guards', 'member updates: owner manages others; admin only manager/employee; nobody changes own role',
  /function canUpdateMember[\s\S]*?let\s+owner\s*=\s*isOwner\(orgId\)\s*&&\s*uid\s*!=\s*request\.auth\.uid[\s\S]*?let\s+admin\s*=\s*isAdmin\(orgId\)\s*&&\s*!isOwner\(orgId\)[\s\S]*?uid\s*!=\s*request\.auth\.uid[\s\S]*?resource\.data\.role\s+in\s+\['manager',\s*'employee'\][\s\S]*?request\.resource\.data\.role\s+in\s+\['manager',\s*'employee'\]/.test(firestoreRules));
check('guards', 'member deletes: owner deletes anyone else; admin only manager/employee; self-delete denied',
  /function canDeleteMember[\s\S]*?uid\s*!=\s*request\.auth\.uid[\s\S]*?isOwner\(orgId\)[\s\S]*?isAdmin\(orgId\)\s*&&\s*!isOwner\(orgId\)\s*&&\s*resource\.data\.role\s+in\s+\['manager',\s*'employee'\]/.test(firestoreRules));

/* Employees */
const empBlock = findBlock(orgBlocks, 'employees/{employeeId}');
const empUpdate = empBlock?.body.split('allow update:')[1]?.split('allow delete:')[0] || '';
check('employees', 'employees: create/delete restricted to admins (plus the founding owner and people entering through an open link)', Boolean(empBlock) && /allow\s+create:\s*if\s+\(isAdmin\(orgId\)\s*\|\|\s*isFoundingOwnerRecord\(orgId,\s*employeeId\)\s*\|\|\s*bringsEmployeeRecord\(orgId,\s*employeeId\)\)/.test(empBlock.body)
  && /function\s+isFoundingOwnerRecord[\s\S]*?!exists\(orgRef\(orgId\)\)[\s\S]*?createdBy\s*==\s*request\.auth\.uid[\s\S]*?role\s*==\s*'owner'/.test(firestoreRules)
  && /allow\s+delete:\s*if\s+isAdmin\(orgId\)/.test(empBlock.body));
check('employees', 'employees: self-service update limited to contact details, picture, skills and certifications', Boolean(empBlock) && /isMyEmployee\(orgId,\s*employeeId\)[\s\S]*?hasOnly\(\[\s*'phone',\s*'location',\s*'avatarTone',\s*'photoURL',\s*'skills',\s*'certifications',\s*'updatedAt'\s*\]\)/.test(empBlock.body));
const managerWhitelist = empUpdate.match(/isEmployer\(orgId\)[\s\S]*?hasOnly\(\[([^\]]*)\]\)/)?.[1] || '';
check('employees', 'employees: managers cannot change authUid, email or invite fields', Boolean(empBlock) && managerWhitelist.length > 0
  && !['authUid', 'email', 'invitedRole', 'inviteStatus'].some(f => managerWhitelist.includes(`'${f}'`)));
check('employees', 'employees: invitee link requires verified email, pending invite and inviteStatus pending',
  Boolean(empBlock) && /hasVerifiedEmail\(\)[\s\S]*?get\('authUid',\s*null\)\s*==\s*null[\s\S]*?get\('inviteStatus',\s*null\)\s*==\s*'pending'[\s\S]*?request\.resource\.data\.authUid\s*==\s*request\.auth\.uid[\s\S]*?hasOnly\(\['authUid',\s*'updatedAt'\]\)/.test(empBlock.body));

/* HR private */
const hrBlock = findBlock(orgBlocks, 'hrPrivate/{employeeId}');
check('hr', 'hrPrivate: read/write strictly owner/admin', Boolean(hrBlock) && /allow\s+read,\s*write:\s*if\s+isAdmin\(orgId\)\s*;/.test(hrBlock.body));
check('hr', 'growth records never reference compensation notes in rules or docs', !/compensation/i.test(orgBlocks.find(b => b.pattern === 'growth/{employeeId}')?.body || ''));

/* Trainings + answer keys + grading + templates */
const trnBlock = findBlock(orgBlocks, 'trainings/{trainingId}');
const trnOwnRules = trnBlock ? trnBlock.body.split('match /answers/')[0] : '';
check('training', 'trainings: employee reads require published status + assignment (or all)', Boolean(trnBlock) && /resource\.data\.status\s*==\s*'published'/.test(trnOwnRules)
  && /'all'\s+in\s+resource\.data\.assignedTo/.test(trnOwnRules) && /myEmpId\(orgId\)\s+in\s+resource\.data\.assignedTo/.test(trnOwnRules));
check('training', 'trainings: employee reads cannot reach drafts/archived', Boolean(trnBlock) && !/allow\s+(get|list|read)[^;]*?if\s+isMember\(orgId\)\s*;/.test(trnOwnRules));
check('training', 'trainings: create/update are employer-only with shape validation', Boolean(trnBlock) && /allow\s+create,\s*update:\s*if\s+isEmployer\(orgId\)/.test(trnOwnRules)
  && /request\.resource\.data\.status\s+in\s+\['draft',\s*'published',\s*'archived'\]/.test(trnOwnRules) && /request\.resource\.data\.blocks\s+is\s+list/.test(trnOwnRules));
check('training', 'trainings: delete is admin-only', Boolean(trnBlock) && /allow\s+delete:\s*if\s+isAdmin\(orgId\)/.test(trnOwnRules));
const answersBlock = trnBlock ? findBlock(matchBlocks(trnBlock.body), 'answers/{blockId}') : null;
check('training', 'trainings/answers: quiz answer keys are employer-only (read+write)', Boolean(answersBlock) && /allow\s+read,\s*write:\s*if\s+isEmployer\(orgId\)\s*;/.test(answersBlock.body));
check('training', 'trainings: no rule grants employees read access to answer keys', Boolean(answersBlock) && !/isMember\(orgId\)/.test(answersBlock.body));
const gradingBlock = trnBlock ? findBlock(matchBlocks(trnBlock.body), 'grading/{gradingId}') : null;
check('training', 'trainings/grading/current: private grading map is employer-only', Boolean(gradingBlock) && /allow\s+read,\s*write:\s*if\s+isEmployer\(orgId\)\s*;/.test(gradingBlock.body)
  && /trainingId\)\/grading\/current/.test(firestoreRules));
check('training', 'grading validation compares submissions against the private grading map',
  /function gradingMatches[\s\S]*?submitted\.quizDraft\s*==\s*get\(gradingRef\(orgId,\s*trainingId\)\)\.data\.get\('answers',\s*\{\}\)[\s\S]*?submitted\.checkedBlocks\s*==\s*get\(gradingRef\(orgId,\s*trainingId\)\)\.data\.get\('checks',\s*\{\}\)/.test(firestoreRules));

const tplBlock = findBlock(orgBlocks, 'templates/{templateId}');
check('training', 'templates: employer-only for read and write', Boolean(tplBlock) && hasAll(tplBlock.body, ['allow read: if isEmployer(orgId)', 'allow create, update, delete: if isEmployer(orgId)']));

/* Training progress */
const progBlock = findBlock(orgBlocks, 'trainingProgress/{employeeId}');
check('progress', 'trainingProgress summary: clients cannot write', Boolean(progBlock) && /allow\s+write:\s*if\s+false\s*;/.test(progBlock.body.split('match /modules/')[0]));
const modulesBlock = progBlock ? findBlock(matchBlocks(progBlock.body), 'modules/{trainingId}') : null;
check('progress', 'trainingProgress modules: draft create requires completed == false and null score/date', Boolean(modulesBlock)
  && /function validDraftProgress[\s\S]*?completed\s*==\s*false[\s\S]*?score\s*==\s*null[\s\S]*?completedAt\s*==\s*null/.test(firestoreRules));
check('progress', 'trainingProgress modules: completion is rule-graded (score 100, server time, assigned training, grading match)', Boolean(modulesBlock)
  && /function validCompletion[\s\S]*?completed\s*==\s*true[\s\S]*?score\s*==\s*100[\s\S]*?completedAtTs',\s*null\)\s*==\s*request\.time[\s\S]*?trainingIsAssigned\(orgId,\s*trainingId\)[\s\S]*?gradingMatches\(orgId,\s*trainingId,\s*request\.resource\.data\)/.test(firestoreRules));
check('progress', 'trainingProgress modules: completed records are immutable to clients', Boolean(modulesBlock) && /allow\s+update:[\s\S]*?resource\.data\.completed\s*!=\s*true[\s\S]*?request\.resource\.data\.startedAt\s*==\s*resource\.data\.startedAt/.test(modulesBlock.body));
check('progress', 'trainingProgress modules: clients can never delete', Boolean(modulesBlock) && /allow\s+delete:\s*if\s+false\s*;/.test(modulesBlock.body));

/* Activity log */
const actBlock = findBlock(orgBlocks, 'activityLog/{entryId}');
check('activity', 'activityLog: immutable (no update/delete)', Boolean(actBlock) && /allow\s+update,\s*delete:\s*if\s+false\s*;/.test(actBlock.body));
check('activity', 'activityLog: employer entries require actorUid + allowed type; employee entries self-log only training/task/goal',
  Boolean(actBlock) && /isEmployer\(orgId\)[\s\S]*?actorUid\s*==\s*request\.auth\.uid[\s\S]*?type\s+in\s+\['training',\s*'task',\s*'goal',\s*'feedback',\s*'team',\s*'system'\]/.test(actBlock.body)
  && /myEmpId\(orgId\)\s*!=\s*null[\s\S]*?empId\s*==\s*myEmpId\(orgId\)[\s\S]*?actorUid\s*==\s*request\.auth\.uid[\s\S]*?type\s+in\s+\['training',\s*'task',\s*'goal'\]/.test(actBlock.body)
  && /createdAt\s*==\s*request\.time/.test(actBlock.body));

/* Spaces */
const spacesBlock = findBlock(orgBlocks, 'spaces/{spaceId}');
check('spaces', 'spaces: list/get follow access rules (not a blanket member read)', Boolean(spacesBlock)
  && /canSeeSpaceData\(orgId,\s*resource\.data\)/.test(spacesBlock.body.split('match /announcements/')[0] || '')
  && /myDeptIs\(orgId,\s*resource\.data\.accessValue\)/.test(spacesBlock.body) && /myTeamIs\(orgId,\s*resource\.data\.accessValue\)/.test(spacesBlock.body));
check('spaces', 'spaces: create/update employer-only, delete admin-only', Boolean(spacesBlock)
  && /allow\s+create,\s*update:\s*if\s+isEmployer\(orgId\)[\s\S]*?access\s+in\s+\['all',\s*'leads',\s*'department',\s*'team'\]/.test(spacesBlock.body.split('match /announcements/')[0] || '')
  && /allow\s+delete:\s*if\s+isAdmin\(orgId\)/.test(spacesBlock.body.split('match /announcements/')[0] || ''));
const notesBlock = spacesBlock ? findBlock(matchBlocks(spacesBlock.body), 'notes/{noteId}') : null;
check('spaces', 'notes: space members may write; only author or admin may edit/delete',
  Boolean(notesBlock) && /allow\s+create:\s*if\s+canAccessSpace\(orgId,\s*spaceId\)/.test(notesBlock.body)
  && /allow\s+update:\s*if\s+canAccessSpace\(orgId,\s*spaceId\)[\s\S]*?isEmployer\(orgId\)\s*\|\|\s*request\.auth\.uid\s*==\s*resource\.data\.authorUid/.test(notesBlock.body)
  && /allow\s+delete:\s*if\s+isAdmin\(orgId\)\s*\|\|\s*\(canAccessSpace\(orgId,\s*spaceId\)\s*&&\s*request\.auth\.uid\s*==\s*resource\.data\.authorUid\)/.test(notesBlock.body));

/* Channels + messages */
const channelsBlock = findBlock(orgBlocks, 'channels/{channelId}');
const channelOwnRules = channelsBlock ? channelsBlock.body.split('match /messages/')[0] : '';
check('chat', 'channels: employee access via isOrgWide or memberEmployeeIds only', Boolean(channelsBlock) && /resource\.data\.isOrgWide\s*==\s*true/.test(channelOwnRules) && /myEmpId\(orgId\)\s+in\s+resource\.data\.memberEmployeeIds/.test(channelOwnRules));
check('chat', 'channels: create/update employer-only, delete admin-only', Boolean(channelsBlock) && /allow\s+create,\s*update:\s*if\s+isEmployer\(orgId\)/.test(channelOwnRules) && /allow\s+delete:\s*if\s+isAdmin\(orgId\)/.test(channelOwnRules));
const msgBlock = channelsBlock ? findBlock(matchBlocks(channelsBlock.body), 'messages/{messageId}') : null;
check('chat', 'messages: sender uid must equal auth uid', Boolean(msgBlock) && /senderUid\s*==\s*request\.auth\.uid/.test(msgBlock.body));
check('chat', 'messages: sender employee id must be own link or null for employers', Boolean(msgBlock) && /senderEmployeeId\s*==\s*myEmpId\(orgId\)/.test(msgBlock.body) && /isEmployer\(orgId\)\s*&&\s*request\.resource\.data\.senderEmployeeId\s*==\s*null/.test(msgBlock.body));
check('chat', 'messages: immutable (update denied); delete own or admin', Boolean(msgBlock) && /allow\s+update:\s*if\s+false\s*;/.test(msgBlock.body) && /allow\s+delete:[\s\S]*?resource\.data\.senderUid\s*==\s*request\.auth\.uid\s*\|\|\s*isAdmin\(orgId\)/.test(msgBlock.body));

/* Events + tasks */
const eventsBlock = findBlock(orgBlocks, 'events/{eventId}');
check('events', 'events: read for members, writes employer-only, end > start enforced', Boolean(eventsBlock) && /allow\s+read:\s*if\s+isMember\(orgId\)\s*;/.test(eventsBlock.body) && /allow\s+create,\s*update:\s*if\s+isEmployer\(orgId\)/.test(eventsBlock.body) && /request\.resource\.data\.end\s*>\s*request\.resource\.data\.start/.test(eventsBlock.body));

const tasksBlock = findBlock(orgBlocks, 'tasks/{taskId}');
check('tasks', 'tasks: reads limited to employers or the assignee', Boolean(tasksBlock) && /resource\.data\.assigneeId\s*==\s*myEmpId\(orgId\)/.test(tasksBlock.body));
check('tasks', 'tasks: assignee updates limited to status/completedAt/updatedAt on own task', Boolean(tasksBlock) && /affectedKeys\(\)\.hasOnly\(\['status',\s*'completedAt',\s*'updatedAt'\]\)/.test(tasksBlock.body));
check('tasks', 'tasks: only employers create, only admins delete', Boolean(tasksBlock) && /allow\s+create:\s*if\s+isEmployer\(orgId\)/.test(tasksBlock.body) && /allow\s+delete:\s*if\s+isAdmin\(orgId\)/.test(tasksBlock.body));

/* Notifications */
const ntfBlock = findBlock(orgBlocks, 'notifications/{notificationId}');
const ntfOwn = ntfBlock ? ntfBlock.body.split('match /reads/')[0] : '';
check('notifications', 'notifications: employee visibility limited to all / targeted recipient', Boolean(ntfBlock) && /resource\.data\.visibleTo\s*==\s*'all'/.test(ntfOwn) && /resource\.data\.visibleTo\s*==\s*'employee'[\s\S]*?resource\.data\.recipientEmployeeId\s*==\s*myEmpId\(orgId\)/.test(ntfOwn));
check('notifications', 'notifications: created by employers, or by employees for a mention in their chat; attributed to the caller at server time', Boolean(ntfBlock)
  && /allow\s+create:\s*if\s+\(isEmployer\(orgId\)\s*\|\|\s*isChatMention\(orgId\)\)/.test(ntfOwn)
  && /function\s+isChatMention[\s\S]*?category\s*==\s*'Mention'[\s\S]*?visibleTo\s*==\s*'employee'[\s\S]*?canAccessChannel\(orgId,\s*d\.targetId\)/.test(firestoreRules) && /createdBy\s*==\s*request\.auth\.uid/.test(ntfOwn) && /createdAt\s*==\s*request\.time/.test(ntfOwn));
check('notifications', 'notifications: immutable and not client-deletable', Boolean(ntfBlock) && /allow\s+update,\s*delete:\s*if\s+false\s*;/.test(ntfOwn));
const readsBlock = ntfBlock ? findBlock(matchBlocks(ntfBlock.body), 'reads/{uid}') : null;
check('notifications', 'notifications/reads: self-only markers with readAt == request.time', Boolean(readsBlock) && /allow\s+create,\s*update:\s*if\s+isSelf\(uid\)[\s\S]*?readAt\s*==\s*request\.time/.test(readsBlock.body));

/* Invites + users */
const invitesBlock = findBlock(orgBlocks, 'invites/{code}');
check('invites', 'invites: only admins list and create them, nobody changes them', Boolean(invitesBlock)
  && /allow\s+list:\s*if\s+isAdmin\(orgId\)\s*;/.test(invitesBlock.body)
  && /allow\s+create:\s*if\s+isAdmin\(orgId\)\s*&&\s*validInvite\(orgId,\s*code\)\s*;/.test(invitesBlock.body)
  && /allow\s+update:\s*if\s+false\s*;/.test(invitesBlock.body));
check('invites', 'an open workspace link gives only the employee role and a new, unassigned record',
  /let\s+link\s*=\s*isSelf\(uid\)[\s\S]*?role\s*==\s*'employee'[\s\S]*?kind\s*==\s*'team'[\s\S]*?get\('auto',\s*false\)\s*==\s*true[\s\S]*?expiresAt\s*>\s*request\.time[\s\S]*?!exists\(employeeRef/.test(firestoreRules)
  && /function\s+bringsEmployeeRecord[\s\S]*?department\s*==\s*'Unassigned'[\s\S]*?team\s*==\s*''[\s\S]*?roleLevel\s*==\s*'Employee'/.test(firestoreRules));
const codesBlock = findBlock(fsBlocks, 'inviteCodes/{code}');
check('invites', 'inviteCodes: never listed or changed, created by admins only', Boolean(codesBlock)
  && /allow\s+list:\s*if\s+false\s*;/.test(codesBlock.body) && /allow\s+update:\s*if\s+false\s*;/.test(codesBlock.body)
  && /allow\s+create:[^;]*isAdmin\(request\.resource\.data\.orgId\)/.test(codesBlock.body));
const requestsBlock = findBlock(orgBlocks, 'joinRequests/{uid}');
check('invites', 'joinRequests: own request only, with a valid team code; admins read them', Boolean(requestsBlock)
  && /allow\s+list:\s*if\s+isAdmin\(orgId\)\s*;/.test(requestsBlock.body) && /allow\s+update:\s*if\s+false\s*;/.test(requestsBlock.body)
  && /allow\s+create:\s*if\s+isSelf\(uid\)[^;]*kind\s*==\s*'team'[^;]*expiresAt\s*>\s*request\.time/.test(requestsBlock.body));

const usersBlock = findBlock(fsBlocks, 'users/{uid}');
const usersCreate = (usersBlock?.body.match(/allow\s+create:[\s\S]*?;/) || [''])[0];
const usersUpdate = (usersBlock?.body.match(/allow\s+update:[\s\S]*?;/) || [''])[0];
check('users', 'users: self-only get, no list, no delete', Boolean(usersBlock) && /allow\s+get:\s*if\s+isSelf\(uid\)\s*;/.test(usersBlock.body) && /allow\s+list:\s*if\s+false\s*;/.test(usersBlock.body) && /allow\s+delete:\s*if\s+false\s*;/.test(usersBlock.body));
check('users', 'users: profile fields are validated; accountType is an enum with bounded sizes',
  /function\s+validUserProfileFields\(\)[\s\S]*?accountType\s+in\s+\['individual',\s*'organization'\][\s\S]*?teamSize\.size\(\)\s*<=\s*40[\s\S]*?organizationName\.size\(\)\s*<=\s*100/.test(firestoreRules));
check('users', 'users: update whitelist allows profile fields, excludes email/accountType and caps memberships',
  Boolean(usersBlock)
  && /hasOnly\(\[[\s\S]*?'username'[\s\S]*?'roleTitle'[\s\S]*?'memberships',\s*'pendingJoin',\s*'updatedAt'[\s\S]*?\]\)/.test(usersUpdate)
  && !/'email'/.test(usersUpdate) && !/'accountType'/.test(usersUpdate)
  && /request\.resource\.data\.email\s*==\s*resource\.data\.email/.test(usersUpdate)
  && /memberships\.size\(\)\s*<=\s*10/.test(usersUpdate)
  && /validUserProfileFields\(\)/.test(usersUpdate));
check('users', 'users: create is self-only with bounded profile fields and no role/org-membership fields',
  Boolean(usersBlock)
  && /allow\s+create:\s*if\s+isSelf\(uid\)/.test(usersCreate)
  && /keys\(\)\.hasAll\(\['email',\s*'createdAt',\s*'firstName',\s*'lastName',\s*'username',\s*'usernameLower',\s*'birthDate',\s*'accountType'\]\)/.test(usersCreate)
  && /claimsUsername\(\)/.test(usersCreate)
  && /'username'[\s\S]*?'accountType'[\s\S]*?'teamSize'[\s\S]*?'memberships'/.test(usersCreate)
  && /validUserProfileFields\(\)/.test(usersCreate)
  && !/'role'/.test(usersCreate));

const usernamesBlock = findBlock(fsBlocks, 'usernames/{name}');
check('users', 'usernames: never listed or updated; create and delete require profile ownership',
  Boolean(usernamesBlock)
  && /allow\s+list:\s*if\s+false\s*;/.test(usernamesBlock.body)
  && /allow\s+update:\s*if\s+false\s*;/.test(usernamesBlock.body)
  && /allow\s+create:[^;]*hasOnly\(\['createdAt'\]\)[^;]*getAfter\(userRef\(request\.auth\.uid\)\)/.test(usernamesBlock.body)
  && /allow\s+delete:[^;]*get\(userRef\(request\.auth\.uid\)\)/.test(usernamesBlock.body));

/* Collection-group discovery */
check('discovery', 'collection-group members list is self-only', /match\s+\/\{path=\*\*\}\/members\/\{uid\}\s*\{[\s\S]*?resource\.data\.uid\s*==\s*request\.auth\.uid/.test(firestoreRules));
check('discovery', 'collection-group employees list requires verified email matching the record', /match\s+\/\{path=\*\*\}\/employees\/\{employeeId\}\s*\{[\s\S]*?hasVerifiedEmail\(\)[\s\S]*?resource\.data\.email\s*==\s*request\.auth\.token\.email/.test(firestoreRules));

/* Membership gates used by the helpers */
check('helpers', 'membership check requires status == active', /get\(memberRef\(orgId\)\)\.data\.status\s*==\s*'active'/.test(firestoreRules));
check('helpers', 'isEmployer includes owner/admin/manager; isAdmin only owner/admin', /roleOf\(orgId\)\s+in\s+\['owner',\s*'admin',\s*'manager'\]/.test(firestoreRules) && /roleOf\(orgId\)\s+in\s+\['owner',\s*'admin'\]/.test(firestoreRules));

/* ------------------------------------------------------------------ */
/* Storage rules (not active on Spark; kept for a later Blaze upgrade) */
/* ------------------------------------------------------------------ */

const storageUnconditional = [...storageRules.matchAll(/allow\s+[a-z,\s]+:\s*if\s+true\s*;/g)].map(m => m[0].trim());
check('storage', 'storage.rules contains no unconditional `allow ... if true`', storageUnconditional.length === 0, storageUnconditional.join(' ; '));

const mediaBlock = findBlock(matchBlocks(storageRules), 'organizations/{orgId}/media/{trainingId}/{fileName}');
check('storage', 'media: reads require active membership', Boolean(mediaBlock) && /allow\s+read:\s*if\s+isActiveMember\(orgId\)\s*;/.test(mediaBlock.body));
check('storage', 'media: writes require employer role + size cap + allowed media type', Boolean(mediaBlock) && /allow\s+create,\s*update:\s*if\s+isEmployer\(orgId\)[\s\S]*?request\.resource\.size\s*<\s*50\s*\*\s*1024\s*\*\s*1024[\s\S]*?isAllowedMedia\(request\.resource\.contentType\)/.test(mediaBlock.body));
check('storage', 'media: delete restricted to employers', Boolean(mediaBlock) && /allow\s+delete:\s*if\s+isEmployer\(orgId\)\s*;/.test(mediaBlock.body));

const avatarBlock = findBlock(matchBlocks(storageRules), 'organizations/{orgId}/avatars/{employeeId}/{fileName}');
check('storage', 'avatars: active members only, image types only, 3 MB cap', Boolean(avatarBlock) && /allow\s+write:\s*if\s+isActiveMember\(orgId\)[\s\S]*?request\.resource\.size\s*<\s*3\s*\*\s*1024\s*\*\s*1024[\s\S]*?contentType\.matches\('image\/\.\*'\)/.test(avatarBlock.body));
check('storage', 'storage helpers verify membership document status is active', /members\/\$\(request\.auth\.uid\)/.test(storageRules) && /status\s*==\s*'active'/.test(storageRules));
check('storage', 'storage helpers never use custom claims', !/request\.auth\.token/.test(storageRules));

/* ------------------------------------------------------------------ */

const icon = ok => ok ? 'PASS' : 'FAIL';
let lastGroup = '';
let failed = 0;
for (const r of results) {
  if (r.group !== lastGroup) {
    console.log(`\n${r.group}`);
    lastGroup = r.group;
  }
  if (!r.ok) failed += 1;
  console.log(`  ${icon(r.ok)}  ${r.name}${r.ok || !r.detail ? '' : `\n        ${r.detail}`}`);
}
console.log(`\n${results.length - failed}/${results.length} rule guardrail checks passed.`);
process.exit(failed > 0 ? 1 : 0);
