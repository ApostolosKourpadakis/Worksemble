/* Training completion (server-graded, cascades into Growth) + assignment notifications. */
import { onCall } from 'firebase-functions/v2/https';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions/logger';
import {
  db, FieldValue, HttpsError,
  requireAuth, requireMember, cleanString, toDateStr, flushOps
} from './admin.js';

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isInteger(value) {
  return typeof value === 'number' && Number.isInteger(value);
}

function employeeRef(orgId, employeeId) {
  return db.doc(`organizations/${orgId}/employees/${employeeId}`);
}

/* ------------------------------------------------------------------ */
/* submitTrainingCompletion                                            */
/* ------------------------------------------------------------------ */

export const submitTrainingCompletion = onCall(async request => {
  const uid = requireAuth(request);
  const data = request.data || {};
  const orgId = cleanString(data.orgId, { min: 1, max: 128, field: 'Organization id' });
  const trainingId = cleanString(data.trainingId, { min: 1, max: 128, field: 'Training id' });

  const member = await requireMember(orgId, uid);
  if (!member.employeeId) {
    throw new HttpsError('failed-precondition', 'Your account is not linked to an employee profile.');
  }
  const empId = member.employeeId;
  const empSnap = await employeeRef(orgId, empId).get();
  if (!empSnap.exists) throw new HttpsError('failed-precondition', 'Your employee profile could not be found.');
  const emp = empSnap.data();

  const trainingRef = db.doc(`organizations/${orgId}/trainings/${trainingId}`);
  const trainingSnap = await trainingRef.get();
  if (!trainingSnap.exists) throw new HttpsError('not-found', 'Training module not found.');
  const training = trainingSnap.data();

  if (training.status !== 'published') {
    throw new HttpsError('failed-precondition', 'This module is still a draft and cannot be completed.');
  }
  const assignedTo = Array.isArray(training.assignedTo) ? training.assignedTo : [];
  if (!assignedTo.includes(empId) && !assignedTo.includes('all')) {
    throw new HttpsError('permission-denied', 'This training is not assigned to you.');
  }

  const blocks = Array.isArray(training.blocks) ? training.blocks : [];
  const checkedInput = isPlainObject(data.checkedBlocks) ? data.checkedBlocks : {};
  const answersInput = isPlainObject(data.answers) ? data.answers : {};

  /* Load the private quiz answer keys (never sent to employees). */
  const keysSnap = await trainingRef.collection('answers').get();
  const answerKeys = {};
  keysSnap.forEach(doc => { answerKeys[doc.id] = doc.data().correctIndex ?? doc.data().answer; });

  /* ---- Server-side grading of every interactive block ---- */
  const checkedBlocks = {};
  const answers = {};
  const missing = [];

  /* A training with paths is graded in parts, each with every valid way through it (see js/modules/paths.ts). */
  const parts = (await trainingRef.collection('grading').doc('current').get()).data()?.parts;
  const inOrder = map => JSON.stringify(Object.entries(map || {}).sort(([a], [b]) => (a < b ? -1 : 1)));
  if (Array.isArray(parts)) {
    const partsInput = Array.isArray(data.parts) ? data.parts : [];
    const taken = parts.map((part, i) => part.ways.find(way =>
      inOrder(way.answers) === inOrder(partsInput[i]?.answers) && inOrder(way.checks) === inOrder(partsInput[i]?.checks)));
    if (partsInput.length === parts.length && taken.every(Boolean)) {
      taken.forEach(way => {
        Object.assign(answers, way.answers);
        Object.assign(checkedBlocks, way.checks);
      });
    } else missing.push('a complete path through the training');
  }

  (Array.isArray(parts) ? [] : blocks).forEach((blk, idx) => {
    const stepLabel = `step ${idx + 1}`;
    const title = blk.title || 'Untitled step';
    if (blk.type === 'checklist') {
      const items = Array.isArray(blk.items) ? blk.items : [];
      for (const key of Object.keys(checkedInput)) {
        if (key.startsWith(`${blk.id}_`) && checkedInput[key] === true) checkedBlocks[key] = true;
      }
      const unchecked = items.filter((_, i) => checkedBlocks[`${blk.id}_${i}`] !== true).length;
      if (unchecked > 0) {
        missing.push(`${unchecked} checklist item${unchecked > 1 ? 's' : ''} in ${stepLabel} “${title}”`);
      }
    } else if (blk.type === 'ack') {
      const key = `ack_${blk.id}`;
      if (checkedInput[key] === true) checkedBlocks[key] = true;
      else missing.push(`acknowledgment in ${stepLabel} “${title}”`);
    } else if (blk.type === 'quiz') {
      const answer = answersInput[blk.id];
      if (!isInteger(answer)) {
        missing.push(`answer to the knowledge check in ${stepLabel} “${title}”`);
        return;
      }
      answers[blk.id] = answer;
      const correct = answerKeys[blk.id];
      if (!isInteger(correct)) {
        logger.error('Quiz answer key missing', { orgId, trainingId, blockId: blk.id });
        throw new HttpsError('failed-precondition', 'This knowledge check has no stored answer key. Ask an administrator to republish the module.');
      }
      if (answer !== correct) missing.push(`correct answer to the knowledge check in ${stepLabel} “${title}”`);
    } else if (['multi', 'match', 'order', 'typed'].includes(blk.type)) {
      // Lists of option numbers, or text. The client sends them in the form answerKey() in exercise-logic.ts stores.
      const correct = answerKeys[blk.id];
      if (correct === undefined || JSON.stringify(answersInput[blk.id]) !== JSON.stringify(correct)) {
        missing.push(`correct answer to the exercise in ${stepLabel} “${title}”`);
      } else answers[blk.id] = correct;
    }
  });

  if (missing.length > 0) {
    throw new HttpsError(
      'failed-precondition',
      `Still needed: ${missing[0]}${missing.length > 1 ? ` (+${missing.length - 1} more)` : ''}.`,
      { missing }
    );
  }

  /* ---- Snapshot of the employee's assigned modules for the progress summary ---- */
  const trainingsCol = db.collection(`organizations/${orgId}/trainings`);
  const [directSnap, allSnap, modulesSnap] = await Promise.all([
    trainingsCol.where('status', '==', 'published').where('assignedTo', 'array-contains', empId).get(),
    trainingsCol.where('status', '==', 'published').where('assignedTo', 'array-contains', 'all').get(),
    db.collection(`organizations/${orgId}/trainingProgress/${empId}/modules`).get()
  ]);
  const assignedIds = new Set();
  directSnap.forEach(d => assignedIds.add(d.id));
  allSnap.forEach(d => assignedIds.add(d.id));
  assignedIds.add(trainingId);
  const completedMap = new Map();
  modulesSnap.forEach(d => completedMap.set(d.id, d.data().completed === true));

  const progressRef = db.doc(`organizations/${orgId}/trainingProgress/${empId}/modules/${trainingId}`);
  const summaryRef = db.doc(`organizations/${orgId}/trainingProgress/${empId}`);
  const growthRef = db.doc(`organizations/${orgId}/growth/${empId}`);
  const activityRef = db.collection(`organizations/${orgId}/activityLog`).doc();
  const notificationRef = db.collection(`organizations/${orgId}/notifications`).doc();

  const result = await db.runTransaction(async txn => {
    const [progressSnap, growthSnap] = await Promise.all([txn.get(progressRef), txn.get(growthRef)]);
    const prev = progressSnap.exists ? progressSnap.data() : null;
    const firstTime = !(prev && prev.completed === true);
    const completedOn = toDateStr();
    const updates = [];

    txn.set(progressRef, {
      completed: true,
      score: 100,
      completedAt: completedOn,
      completedAtTs: FieldValue.serverTimestamp(),
      checkedBlocks,
      quizDraft: answers,
      startedAt: prev?.startedAt || completedOn,
      updatedAt: FieldValue.serverTimestamp()
    });

    /* Progress summary doc (read by dashboards/reporting). */
    completedMap.set(trainingId, true);
    let completedCount = 0;
    assignedIds.forEach(id => { if (completedMap.get(id) === true) completedCount += 1; });
    const totalAssigned = Math.max(assignedIds.size, completedCount, 1);
    txn.set(summaryRef, {
      completedCount,
      totalAssigned,
      pct: Math.round((completedCount / totalAssigned) * 100),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });

    if (firstTime) {
      /* Cascade into Growth: skills, linked goals, milestone. Sensitive notes never live here. */
      const gr = growthSnap.exists ? growthSnap.data() : {};
      const skills = Array.isArray(gr.skills) ? gr.skills.map(s => ({ ...s })) : [];
      const goals = Array.isArray(gr.goals) ? gr.goals.map(g => ({ ...g })) : [];
      const milestones = Array.isArray(gr.milestones) ? [...gr.milestones] : [];
      const feedback = Array.isArray(gr.feedback) ? [...gr.feedback] : [];

      const skillName = String(training.skillName || training.category || '').trim();
      if (skillName) {
        const existing = skills.find(s => String(s.name || '').toLowerCase() === skillName.toLowerCase());
        if (existing) {
          if ((Number(existing.level) || 0) < 80) existing.level = 80;
        } else {
          skills.push({ name: skillName, level: 80 });
        }
        updates.push('skill profile');
      }

      const linkedGoals = goals.filter(g => g.trainingId === trainingId && g.status !== 'Completed');
      linkedGoals.forEach(g => {
        g.status = 'Completed';
        g.completedAt = completedOn;
      });
      if (linkedGoals.length > 0) {
        updates.push(`${linkedGoals.length} linked goal${linkedGoals.length > 1 ? 's' : ''}`);
      }

      const milestone = `Completed “${training.title}”`;
      if (!milestones.includes(milestone)) milestones.push(milestone);

      txn.set(growthRef, {
        skills,
        goals,
        milestones,
        feedback,
        updatedAt: FieldValue.serverTimestamp()
      });

      txn.set(activityRef, {
        empId,
        type: 'training',
        text: `Completed training “${training.title}”`,
        date: completedOn,
        actorUid: uid,
        createdAt: FieldValue.serverTimestamp()
      });
    }

    txn.set(notificationRef, {
      category: 'Training',
      title: `${emp.name || 'An employee'} completed “${training.title}”`,
      detail: firstTime
        ? `Growth profile updated${updates.length ? ` (${updates.join(', ')})` : ''}.`
        : 'Completion confirmation refreshed.',
      route: 'growth',
      targetId: empId,
      visibleTo: 'employer',
      createdAt: FieldValue.serverTimestamp(),
      createdBy: 'system'
    });

    return { firstTime, completedOn, updates };
  });

  return {
    ok: true,
    firstTime: result.firstTime,
    score: 100,
    completedAt: result.completedOn,
    updates: result.updates,
    message: result.firstTime
      ? `Completed “${training.title}”! Growth updated${result.updates.length ? `: ${result.updates.join(' + ')}` : ''}.`
      : `“${training.title}” confirmation refreshed.`
  };
});

/* ------------------------------------------------------------------ */
/* onTrainingWritten — notify employees when a module is published /  */
/* newly assigned to them (never for drafts).                          */
/* ------------------------------------------------------------------ */

export const onTrainingWritten = onDocumentWritten(
  { document: 'organizations/{orgId}/trainings/{trainingId}', region: 'us-central1' },
  async event => {
    const before = event.data?.before?.exists ? event.data.before.data() : null;
    const after = event.data?.after?.exists ? event.data.after.data() : null;
    if (!after || after.status !== 'published') return;

    const { orgId, trainingId } = event.params;
    const wasPublished = before?.status === 'published';
    const previousAssigned = new Set(wasPublished && Array.isArray(before.assignedTo) ? before.assignedTo : []);
    const nextAssigned = (Array.isArray(after.assignedTo) ? after.assignedTo : []).filter(id => typeof id === 'string');
    const newlyAssigned = nextAssigned.filter(id => !previousAssigned.has(id));
    if (newlyAssigned.length === 0) return;

    const title = after.title || 'Training module';
    const dueDate = after.dueDate || null;
    const today = toDateStr();
    const ops = [];

    const specificIds = newlyAssigned.filter(id => id !== 'all');
    const existingEmpIds = new Set();
    if (specificIds.length > 0) {
      const refs = specificIds.slice(0, 300).map(id => employeeRef(orgId, id));
      const snaps = await db.getAll(...refs);
      snaps.forEach(s => { if (s.exists) existingEmpIds.add(s.id); });
    }

    if (newlyAssigned.includes('all')) {
      ops.push(batch => {
        batch.set(db.doc(`organizations/${orgId}/notifications/trn_${trainingId}_all`), {
          category: 'Training',
          title: `New training published: ${title}`,
          detail: dueDate ? `Available to all employees · due ${dueDate}.` : 'Available to all employees.',
          route: 'training',
          targetId: trainingId,
          visibleTo: 'all',
          createdAt: FieldValue.serverTimestamp(),
          createdBy: 'system'
        });
      });
      ops.push(batch => {
        batch.set(db.doc(`organizations/${orgId}/activityLog/trn_assign_${trainingId}_all`), {
          empId: null,
          type: 'training',
          text: `Assigned training “${title}” to all employees`,
          date: today,
          actorUid: 'system',
          createdAt: FieldValue.serverTimestamp()
        });
      });
    }

    for (const empId of existingEmpIds) {
      ops.push(batch => {
        batch.set(db.doc(`organizations/${orgId}/notifications/trn_${trainingId}_${empId}`), {
          category: 'Training',
          title: `New training assigned: ${title}`,
          detail: dueDate ? `Due ${dueDate}. Open Development → Training to start.` : 'Open Development → Training to start.',
          route: 'training',
          targetId: trainingId,
          visibleTo: 'employee',
          recipientEmployeeId: empId,
          createdAt: FieldValue.serverTimestamp(),
          createdBy: 'system'
        });
      });
      ops.push(batch => {
        batch.set(db.doc(`organizations/${orgId}/activityLog/trn_assign_${trainingId}_${empId}`), {
          empId,
          type: 'training',
          text: `Assigned training “${title}”`,
          date: today,
          actorUid: 'system',
          createdAt: FieldValue.serverTimestamp()
        });
      });
    }

    await flushOps(ops);
    logger.info('onTrainingWritten queued notifications', { orgId, trainingId, ops: ops.length });
  }
);
