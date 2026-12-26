/* Scheduled reminders: tasks due soon/overdue, trainings due soon, events happening tomorrow.
 * Deterministic notification document ids make the job idempotent per day.
 */
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions/logger';
import { db, FieldValue, toDateStr, addDaysToDateStr, flushOps } from './admin.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function shortDate(dateStr) {
  return new Date(`${dateStr}T00:00:00.000Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function dueLabel(kind, dueDate, today = toDateStr()) {
  if (dueDate < today) return `Overdue ${kind}`;
  if (dueDate === today) return `${kind[0].toUpperCase()}${kind.slice(1)} due today`;
  return `${kind[0].toUpperCase()}${kind.slice(1)} due ${shortDate(dueDate)}`;
}

async function fetchAllEmployeeIds(orgId) {
  const snap = await db.collection(`organizations/${orgId}/employees`)
    .where('status', 'in', ['Active', 'Onboarding'])
    .limit(500)
    .get();
  return snap.docs.map(d => d.id);
}

export const dailyReminders = onSchedule(
  { schedule: 'every day 07:00', timeZone: 'UTC', region: 'us-central1' },
  async () => {
    const today = toDateStr();
    const soon = addDaysToDateStr(today, 2);
    const tomorrow = addDaysToDateStr(today, 1);

    const orgsSnap = await db.collection('organizations').limit(200).get();
    const summary = { orgs: 0, reminders: 0 };

    for (const orgDoc of orgsSnap.docs) {
      const orgId = orgDoc.id;
      summary.orgs += 1;

      const [tasksSnap, trainingsSnap, eventsSnap] = await Promise.all([
        db.collection(`organizations/${orgId}/tasks`).where('status', 'in', ['todo', 'in_progress']).limit(400).get(),
        db.collection(`organizations/${orgId}/trainings`).where('status', '==', 'published').limit(200).get(),
        db.collection(`organizations/${orgId}/events`).where('date', '==', tomorrow).limit(100).get()
      ]);

      const ops = [];

      /* ---- Tasks due within 2 days (or overdue) ---- */
      for (const doc of tasksSnap.docs) {
        const task = doc.data();
        if (!task.assigneeId || typeof task.deadline !== 'string' || !DATE_RE.test(task.deadline)) continue;
        if (task.deadline > soon) continue;
        ops.push(batch => {
          batch.set(db.doc(`organizations/${orgId}/notifications/rem_task_${doc.id}_${today}`), {
            category: 'Tasks',
            title: `${dueLabel('task', task.deadline, today)}: ${task.title}`,
            detail: 'Open Schedule → Workload to update its status.',
            route: 'workload',
            targetId: doc.id,
            visibleTo: 'employee',
            recipientEmployeeId: task.assigneeId,
            createdAt: FieldValue.serverTimestamp(),
            createdBy: 'system'
          });
        });
      }

      /* ---- Trainings due within 2 days, for assignees who haven't completed them ---- */
      const dueTrainings = trainingsSnap.docs
        .map(doc => ({ id: doc.id, ...doc.data() }))
        .filter(t => typeof t.dueDate === 'string' && DATE_RE.test(t.dueDate) && t.dueDate <= soon);

      if (dueTrainings.length > 0) {
        let allEmployeeIds = null;
        const pairs = [];
        const seen = new Set();

        for (const training of dueTrainings) {
          const assigned = Array.isArray(training.assignedTo) ? training.assignedTo : [];
          let ids = assigned.filter(id => typeof id === 'string' && id !== 'all');
          if (assigned.includes('all')) {
            if (!allEmployeeIds) allEmployeeIds = await fetchAllEmployeeIds(orgId);
            ids = Array.from(new Set([...ids, ...allEmployeeIds]));
          }
          for (const empId of ids) {
            const key = `${empId}|${training.id}`;
            if (seen.has(key)) continue;
            seen.add(key);
            pairs.push({ empId, training });
            if (pairs.length >= 300) break;
          }
          if (pairs.length >= 300) break;
        }

        if (pairs.length > 0) {
          const refs = pairs.map(p => db.doc(`organizations/${orgId}/trainingProgress/${p.empId}/modules/${p.training.id}`));
          const snaps = await db.getAll(...refs);
          pairs.forEach((pair, i) => {
            const done = snaps[i].exists && snaps[i].data().completed === true;
            if (done) return;
            ops.push(batch => {
              batch.set(db.doc(`organizations/${orgId}/notifications/rem_trn_${pair.training.id}_${pair.empId}_${today}`), {
                category: 'Training',
                title: `${dueLabel('training', pair.training.dueDate, today)}: ${pair.training.title}`,
                detail: 'Complete it in Development → Training.',
                route: 'training',
                targetId: pair.training.id,
                visibleTo: 'employee',
                recipientEmployeeId: pair.empId,
                createdAt: FieldValue.serverTimestamp(),
                createdBy: 'system'
              });
            });
          });
        }
      }

      /* ---- Events happening tomorrow ---- */
      for (const doc of eventsSnap.docs) {
        const ev = doc.data();
        const participants = Array.isArray(ev.participants) ? ev.participants : [];
        const timePart = ev.start ? `${ev.start}${ev.end ? `–${ev.end}` : ''}` : '';
        const detail = [timePart, ev.location].filter(Boolean).join(' · ') || 'Open Schedule → Calendar for details.';
        for (const empId of participants) {
          if (typeof empId !== 'string' || empId === 'all') continue;
          ops.push(batch => {
            batch.set(db.doc(`organizations/${orgId}/notifications/rem_evt_${doc.id}_${empId}_${today}`), {
              category: 'Schedule',
              title: `Tomorrow: ${ev.title}`,
              detail,
              route: 'calendar',
              targetId: doc.id,
              visibleTo: 'employee',
              recipientEmployeeId: empId,
              createdAt: FieldValue.serverTimestamp(),
              createdBy: 'system'
            });
          });
        }
      }

      if (ops.length > 0) {
        await flushOps(ops);
        summary.reminders += ops.length;
      }
    }

    logger.info('dailyReminders complete', summary);
    return summary;
  }
);
