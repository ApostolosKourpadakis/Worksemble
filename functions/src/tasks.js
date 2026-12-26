/* Task triggers: cross-module activity log + targeted notifications. */
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions/logger';
import { db, FieldValue, toDateStr, flushOps } from './admin.js';

const PRIORITY_LABELS = { low: 'Low', normal: 'Normal', medium: 'Medium', high: 'High' };

export const onTaskWritten = onDocumentWritten(
  { document: 'organizations/{orgId}/tasks/{taskId}', region: 'us-central1' },
  async event => {
    const before = event.data?.before?.exists ? event.data.before.data() : null;
    const after = event.data?.after?.exists ? event.data.after.data() : null;
    if (!after) return;

    const { orgId, taskId } = event.params;
    const today = toDateStr();
    const title = after.title || 'Task';
    const assigneeId = after.assigneeId || null;
    const ops = [];

    const assigneeChanged = Boolean(assigneeId) && before?.assigneeId !== assigneeId;

    /* New assignment: log it and notify the assignee (skip when the task arrives already done). */
    if (assigneeChanged && after.status !== 'done') {
      ops.push(batch => {
        batch.set(db.doc(`organizations/${orgId}/activityLog/task_assign_${taskId}_${assigneeId}`), {
          empId: assigneeId,
          type: 'task',
          text: `Assigned task “${title}”`,
          date: today,
          actorUid: 'system',
          createdAt: FieldValue.serverTimestamp()
        });
        batch.set(db.doc(`organizations/${orgId}/notifications/task_${taskId}_${assigneeId}`), {
          category: 'Tasks',
          title: `New task assigned: ${title}`,
          detail: `${PRIORITY_LABELS[after.priority] || 'Normal'} priority · due ${after.deadline || '—'}`,
          route: 'workload',
          targetId: taskId,
          visibleTo: 'employee',
          recipientEmployeeId: assigneeId,
          createdAt: FieldValue.serverTimestamp(),
          createdBy: 'system'
        });
      });
    }

    /* Completion transition: activity entry for the assignee + employer notification. */
    const becameDone = (!before || before.status !== 'done') && after.status === 'done';
    if (becameDone) {
      let assigneeName = 'A team member';
      if (assigneeId) {
        const empSnap = await db.doc(`organizations/${orgId}/employees/${assigneeId}`).get();
        if (empSnap.exists) assigneeName = empSnap.data().name || assigneeName;
      }
      ops.push(batch => {
        batch.set(db.doc(`organizations/${orgId}/activityLog/task_complete_${taskId}`), {
          empId: assigneeId,
          type: 'task',
          text: `Completed task “${title}”`,
          date: today,
          actorUid: 'system',
          createdAt: FieldValue.serverTimestamp()
        });
        batch.set(db.doc(`organizations/${orgId}/notifications/task_done_${taskId}`), {
          category: 'Tasks',
          title: `Task completed: ${title}`,
          detail: `Completed by ${assigneeName}.`,
          route: 'workload',
          targetId: taskId,
          visibleTo: 'employer',
          createdAt: FieldValue.serverTimestamp(),
          createdBy: 'system'
        });
      });
    }

    if (ops.length === 0) return;
    await flushOps(ops);
    logger.info('onTaskWritten queued writes', { orgId, taskId, ops: ops.length });
  }
);
