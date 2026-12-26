/* Worksemble Cloud Functions entry point (2nd gen, Node 22, us-central1).
 *
 * Callables:
 *   createOrganization, provisionEmployeeAccount, setMemberRole, removeMember,
 *   submitTrainingCompletion
 * Triggers:
 *   onTrainingWritten (publish/assign notifications), onTaskWritten (assignment/completion)
 * Scheduled:
 *   dailyReminders
 */
export { createOrganization, provisionEmployeeAccount, setMemberRole, removeMember } from './src/orgs.js';
export { submitTrainingCompletion, onTrainingWritten } from './src/training.js';
export { onTaskWritten } from './src/tasks.js';
export { dailyReminders } from './src/reminders.js';
