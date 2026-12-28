/* Worksemble Development Module: Growth, Templates, Training (Modular Builder & Player) */
import { mediaSlot, uploader } from '../cloud/media.ts';
import { tr, trv, trs } from '../i18n/i18n.ts';
import { isCorrect, isExercise } from './exercise-logic.ts';
import { arrange, branching, copyModules, hasPaths, isInside, link, places, siblings, stepLabels, walk, withoutPaths } from './paths.ts';
import { blockTone, emptied } from './blocks.ts';
import { say } from './mentions.ts';
import { choiceField } from './suggest.ts';
import { cleanLook, score } from './look.ts';
import { lookClass, lookEditor, lookMark, pointsBadge } from './look-view.ts';
import { continuesWith, pathFields, pathMap } from './path-view.ts';
import { EXERCISE_TYPES, addRow, choiceEditor, defaultExercise, exerciseEditor, exerciseView, explanationField, feedback, removeRow } from './exercises.ts';

window.Worksemble = window.Worksemble || {};

window.Worksemble.Development = (() => {
  const { Store, UI } = window.Worksemble;
  const { esc, icon, avatar, pageHeader, kpiCard } = UI;
  const TrainingModel = window.Worksemble.TrainingModel;

  const CATEGORIES = ['Onboarding', 'Operations', 'Customer Experience', 'Compliance', 'Role-Specific', 'Administrative'];
  const INDUSTRIES = ['Cross-Industry', 'Hospitality & Food Service', 'Retail & Commercial', 'Office & Services'];
  const LEGACY_CATEGORY_MAP = {
    'Onboarding Process': 'Onboarding',
    'Operational Procedure': 'Operations',
    'Role-Specific Training': 'Role-Specific',
    'Administrative Procedure': 'Administrative'
  };

  function normalizeCategory(value) {
    if (CATEGORIES.includes(value)) return value;
    return LEGACY_CATEGORY_MAP[value] || CATEGORIES[0];
  }

  function normalizeIndustry(value) {
    return INDUSTRIES.includes(value) ? value : 'Cross-Industry';
  }

  const LOG_META = {
    training: { icon: 'training', label: tr('Training'), cls: 'blue' },
    task: { icon: 'workload', label: tr('Task'), cls: 'yellow' },
    goal: { icon: 'growth', label: tr('Goal'), cls: 'blue' },
    feedback: { icon: 'profile', label: tr('Feedback'), cls: 'yellow' },
    team: { icon: 'space', label: tr('Team'), cls: 'blue' }
  };

  const BLOCK_TYPES = [
    { type: 'text', label: tr('Formatted Text'), icon: 'text', desc: tr('Instructions, policy explanation, or context') },
    { type: 'steps', label: tr('Step-by-Step Guide'), icon: 'list', desc: tr('Numbered operational sequence') },
    { type: 'image', label: tr('Image / Visual'), icon: 'image', desc: tr('Photo or visual station diagram') },
    { type: 'video', label: tr('Video Clip'), icon: 'video', desc: tr('Short walkthrough demonstration') },
    { type: 'audio', label: tr('Audio Recording'), icon: 'audio', desc: tr('Voice coaching or call sample') },
    { type: 'checklist', label: tr('Interactive Checklist'), icon: 'checklist', desc: tr('Actionable items employee checks off') },
    { type: 'quiz', label: tr('Quiz Assessment'), icon: 'quiz', desc: tr('Multiple-choice knowledge check') },
    ...EXERCISE_TYPES,
    { type: 'choice', label: tr('If: choose a path'), icon: 'arrowRight', desc: tr('2 to 8 options. Each one opens its own steps') },
    { type: 'attachment', label: tr('File / Reference Link'), icon: 'link', desc: tr('Attached SOP document or resource') },
    { type: 'ack', label: tr('Acknowledgment Step'), icon: 'shield', desc: tr('Confirmation checkbox sign-off') }
  ];

  const typeName = type => (BLOCK_TYPES.find(b => b.type === type) || BLOCK_TYPES[0]).label;

  /** A new block is empty. Its example is only shown in gray inside the fields. */
  const createDefaultBlock = type => ({ id: Store.uid('blk'), type, section: '', ...emptied(exampleBlock(type)) });

  function exampleBlock(type) {
    const base = {};
    switch (type) {
      case 'text':
        return { ...base, title: tr('Key Procedure Overview'), body: tr('Write clear, concise instructions for your team.') };
      case 'steps':
        return { ...base, title: tr('Standard Sequence'), items: [tr('Prepare station and tools'), tr('Execute core step safely'), tr('Verify quality and log handoff')] };
      case 'image':
        return { ...base, title: tr('Visual Reference Layout'), body: tr('Describe what employees should verify in the visual demo.'), mediaMeta: tr('Visual Diagram · Demo Placeholder') };
      case 'video':
        return { ...base, title: tr('Walkthrough Video'), body: tr('Short video demonstration (02:00).'), mediaMeta: tr('Video Demo · 02:00') };
      case 'audio':
        return { ...base, title: tr('Audio Coaching Clip'), body: tr('Sample scenario recording for frontline communication.'), mediaMeta: tr('Audio Clip · 01:30') };
      case 'checklist':
        return { ...base, title: tr('Interactive Verification Checklist'), items: [tr('Inspect required equipment'), tr('Confirm safety guidelines'), tr('Notify Team Lead if anything is missing')] };
      case 'quiz':
        return { ...base, title: tr('Knowledge Check'), question: tr('What is the correct next step when an exception occurs?'), options: [tr('Proceed without recording'), tr('Follow documented escalation procedure'), tr('Leave for next shift')], correctIndex: 1 };
      case 'choice':
        return { ...base, title: tr('Your choice'), question: tr('What would you like to do next?'), options: [tr('Learn the basics first'), tr('Go straight to practice')] };
      case 'attachment':
        return { ...base, title: tr('Reference Document'), body: tr('Attach quick-reference sheet or external SOP link.'), mediaMeta: tr('Reference PDF · Demo Attachment') };
      case 'ack':
        return { ...base, title: tr('Completion Confirmation'), body: tr('I confirm that I have read and understood all steps in this module.') };
      default:
        return { ...base, ...(defaultExercise(type) || { title: tr('Content Block'), body: '' }) };
    }
  }

  /* ------------------------------------------------------------------ */
  /* Modules: a template/training is a list of chapters, each with blocks */
  /* ------------------------------------------------------------------ */

  /** Normalizes anything into a builder draft: modules metadata + a flat block list carrying moduleId. */
  function normalizeDraft(entity) {
    const modules = TrainingModel.normalizeModules(entity);
    const blocks = arrange(modules.flatMap(m => m.blocks.map(blk => ({ ...blk, moduleId: m.id }))));
    return {
      ...entity,
      assignedTo: Array.isArray(entity && entity.assignedTo) ? entity.assignedTo : [],
      modules: modules.map(m => ({ id: m.id, title: m.title, description: m.description, category: m.category, order: m.order })),
      blocks
    };
  }

  /** Groups a builder draft's flat blocks back into ordered modules (strips the helper moduleId). */
  function draftModulesWithBlocks(draft) {
    const source = draft || {};
    const modules = (source.modules || []).map((m, i) => ({
      id: m.id,
      title: m.title || tr('Module {0}', i + 1),
      description: m.description || '',
      category: m.category || source.category || 'Onboarding',
      order: i,
      blocks: (source.blocks || [])
        .filter(blk => blk.moduleId === m.id)
        .map(({ moduleId, ...blk }) => blk)
    }));
    const known = new Set(modules.map(m => m.id));
    const orphans = (source.blocks || []).filter(blk => !known.has(blk.moduleId));
    if (orphans.length) {
      const stripped = orphans.map(({ moduleId, ...blk }) => blk);
      if (modules.length) modules[0].blocks.push(...stripped);
      else modules.push({ id: 'mod_1', title: tr('Module 1'), description: '', category: source.category || 'Onboarding', order: 0, blocks: stripped });
    }
    return modules;
  }

  /** Deep-clones a template's modules with brand-new module and block ids (assignment snapshot). */
  function cloneTemplateModules(template) {
    return copyModules(TrainingModel.normalizeModules(template), () => Store.uid('blk')).map((m, i) => ({
      id: Store.uid('mod'),
      title: m.title,
      description: m.description,
      category: m.category,
      order: i,
      blocks: m.blocks
    }));
  }

  /* =========================================================
     1. GROWTH SUBMODULE
     ========================================================= */
  function renderGrowth(state) {
    const isEmployee = state.role === 'employee';
    const cloudRole = state.cloudMode && state.cloud && state.cloud.membership ? state.cloud.membership.role : null;
    const activeEmp = Store.getActiveEmployee();

    if (!state.employees.length) {
      return `
        ${pageHeader(
          tr('Development / Growth'),
          isEmployee ? tr('My Personal Growth') : tr('Employee Growth & Competencies'),
          tr('Skills, goals, milestones, and feedback are stored in Firestore for every employee record.')
        )}
        <div class="card empty-state">
          <strong>${tr('No employee profile available yet')}</strong>
          <span>${isEmployee
            ? tr('Your account is not linked to an employee record yet. Ask a workspace admin to link your profile.')
            : tr('Add employees in Team Organizer → Members to start tracking growth, skills, and goals.')}</span>
        </div>
      `;
    }

    const targetEmpId = isEmployee ? activeEmp.id : (state.ui.selectedGrowthEmpId || state.employees[0].id);
    const emp = Store.getEmployee(targetEmpId) || state.employees[0];
    const record = state.growthRecords[emp.id] || { skills: [], goals: [], milestones: [], feedback: [], adminCompensationNote: '' };
    record.skills = record.skills || [];
    record.goals = record.goals || [];
    record.milestones = record.milestones || [];
    record.feedback = record.feedback || [];
    const skills = Store.getMemberSkills(emp.id);
    const prog = Store.getEmployeeTrainingProgress(emp.id);
    const isCloudManager = !!state.cloudMode && cloudRole === 'manager';

    const assignedModules = state.trainings.filter(t => t.status === 'published' && (t.assignedTo.includes(emp.id) || t.assignedTo.includes('all')));
    const progressMap = state.trainingProgress[emp.id] || {};

    const avgSkill = skills.length
      ? Math.round(skills.reduce((s, k) => s + k.level, 0) / skills.length)
      : 0;

    const empLog = state.activityLog
      .filter(a => a.empId === emp.id)
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date));

    return `
      ${pageHeader(
        tr('Development / Growth'),
        isEmployee ? tr('My Personal Growth') : tr('Employee Growth & Competencies'),
        isEmployee
          ? tr('Track your skills, development goals, completed trainings, and manager feedback.')
          : tr('Monitor team skill readiness, training completion, personal goals, and evaluation history.'),
        isEmployee
          ? `<button type="button" class="btn secondary" data-route="training">${icon('training', 15)} ${tr('Open My Training')}</button>`
          : `<button type="button" class="btn" data-action="open-add-goal" data-emp="${emp.id}">${icon('plus', 15)} ${tr('Add Development Goal')}</button>`
      )}

      ${!isEmployee ? `
        <div class="grid-4" style="margin-bottom:16px">
          ${kpiCard(tr('Employees Tracked'), state.employees.length, tr('Active across departments'), 'personnel', 'blue')}
          ${kpiCard(tr('Avg. Training Readiness'), `${Math.round(state.employees.reduce((s, e) => s + Store.getEmployeeTrainingProgress(e.id).pct, 0) / Math.max(1, state.employees.length))}%`, tr('Assigned modules completed'), 'training', 'yellow')}
          ${kpiCard(tr('Active Dev Goals'), Object.values(state.growthRecords).reduce((s, r) => s + r.goals.filter(g => g.status !== 'Completed').length, 0), tr('In-progress across team'), 'growth', 'blue')}
          ${kpiCard(tr('Skill Gaps Flagged'), state.employees.filter(e => Store.getEmployeeTrainingProgress(e.id).pct < 50).length, tr('Below 50% core training'), 'notifications', 'red')}
        </div>
      ` : ''}

      <div class="${isEmployee ? '' : 'split-main'}">
        ${!isEmployee ? `
          <div class="card">
            <div class="card-head">
              <div>
                <h3>${tr('Team Development Directory')}</h3>
                <p>${tr('Select an employee to inspect their full development profile')}</p>
              </div>
              <span class="badge blue">${tr('{0} profiles', state.employees.length)}</span>
            </div>
            <div class="stack" style="gap:8px">
              ${state.employees.map(e => {
                const p = Store.getEmployeeTrainingProgress(e.id);
                const selected = e.id === emp.id;
                return `
                  <button type="button" class="list-row" style="width:100%;text-align:left;border:1px solid ${selected ? 'var(--blue)' : 'var(--border)'};background:${selected ? 'var(--blue-soft)' : 'var(--surface)'};padding:12px 14px;border-radius:11px" data-action="select-growth-emp" data-id="${e.id}">
                    <div class="row">
                      ${avatar(e, 38)}
                      <div class="row-meta">
                        <strong>${esc(e.name)}</strong>
                        <small>${esc(trv(e.title))} · ${esc(e.department)}</small>
                      </div>
                    </div>
                    <div style="min-width:110px;text-align:right">
                      <span class="badge ${p.pct === 100 ? 'success' : p.pct < 50 ? 'red' : 'yellow'}">${tr('{0}% ready', p.pct)}</span>
                      <div class="progress ${p.pct === 100 ? 'success' : p.pct < 50 ? 'red' : ''}" style="margin-top:6px"><span style="width:${p.pct}%"></span></div>
                    </div>
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}

        <div class="stack">
          <div class="card">
            <div class="row between wrap" style="margin-bottom:16px">
              <div class="row">
                ${avatar(emp, 52)}
                <div class="row-meta">
                  <strong style="font-size:17px">${esc(emp.name)}</strong>
                  <small>${esc(trv(emp.title))} · ${esc(emp.department)} · ${esc(emp.team)}</small>
                </div>
              </div>
              <div class="row">
                <span class="badge blue">${tr('{0}/{1} Trainings', prog.completed, prog.total)}</span>
                <span class="badge yellow">${tr('{0}% Avg Skill', avgSkill)}</span>
                ${(() => {
                  const lvl = Store.computeMemberLevel(emp.id);
                  return `<span class="badge success" title="${tr('{0} points · {1} trainings · {2} tasks · {3} skills · {4} goals · {5} certifications', lvl.points, lvl.trainingsCompleted, lvl.tasksCompleted, lvl.skillsAcquired, lvl.goalsCompleted, lvl.certifications)}">${tr('Lv {0} · {1}/{2}', lvl.level, lvl.intoLevel, lvl.needed)}</span>`;
                })()}
              </div>
            </div>

            <div class="grid-2">
              <div>
                <h3 style="font-size:14px;margin:0 0 10px">${tr('Skills & Competencies')}</h3>
                ${skills.map(sk => `
                  <div style="margin-bottom:11px">
                    <div class="row between" style="font-size:12.5px;margin-bottom:4px">
                      <span>${esc(sk.name)}</span>
                      <strong>${sk.level}%</strong>
                    </div>
                    <div class="progress ${sk.level >= 80 ? 'success' : sk.level < 55 ? 'yellow' : ''}"><span style="width:${sk.level}%"></span></div>
                  </div>
                `).join('') || `<p style="color:var(--muted);font-size:12.5px">${tr('No competencies recorded yet.')}</p>`}
              </div>

              <div>
                <div class="row between" style="margin-bottom:10px">
                  <h3 style="font-size:14px;margin:0">${tr('Personal Development Goals')}</h3>
                  ${!isEmployee ? `<button type="button" class="btn ghost sm" data-action="open-add-goal" data-emp="${emp.id}">${icon('plus', 13)} ${tr('Goal')}</button>` : ''}
                </div>
                ${record.goals.map(g => `
                  <div class="list-row" style="padding:8px 0">
                    <div class="row-meta grow">
                      <strong style="font-size:13px">${esc(g.title)}</strong>
                      <small>${tr('Target: {0}{1}{2}{3}{4}{5}', Store.formatShortDate(g.due), g.projectId ? ` · ${tr('Project: {0}', esc(((state.projects || []).find(x => x.id === g.projectId) || {}).name || ''))}` : '', g.field ? ` · ${tr('Field: {0}', esc(trv(g.field)))}` : '', g.skills && g.skills.length ? ` · ${tr('Skills: {0}', esc(g.skills.join(', ')))}` : '', g.trainingId ? ` · ${tr('Linked to training “{0}”', esc((state.trainings.find(x => x.id === g.trainingId) || {}).title || ''))}` : '', g.status === 'Completed' && g.completedAt ? ` · ${tr('Done {0}', Store.formatShortDate(g.completedAt))}` : '')}</small>
                    </div>
                    ${isEmployee
                      ? `<span class="badge ${g.status === 'Completed' ? 'success' : 'blue'}">${g.status === 'Completed' ? icon('check', 12) : ''} ${esc(trv(g.status))}</span>`
                      : `<button type="button" class="badge ${g.status === 'Completed' ? 'success' : 'blue'}" style="border:0" data-action="toggle-goal-status" data-emp="${emp.id}" data-goal="${g.id}" title="${tr('Toggle completion')}">
                          ${g.status === 'Completed' ? icon('check', 12) : ''} ${esc(trv(g.status))}
                        </button>`}
                  </div>
                `).join('') || `<p style="color:var(--muted);font-size:12.5px">${tr('No development goals assigned.')}</p>`}
              </div>
            </div>
          </div>

          <div class="grid-2">
            <div class="stack">
            <div class="card">
              <div class="card-head">
                <div>
                  <h3>${tr('Assigned Learning Progress')}</h3>
                  <p>${tr('Synchronized live with Training completions')}</p>
                </div>
              </div>
              ${assignedModules.map(t => {
                const done = !!(progressMap[t.id] && progressMap[t.id].completed);
                const progDetail = done
                  ? (progressMap[t.id].completedAt ? ` · ${tr('Completed {0}', Store.formatShortDate(progressMap[t.id].completedAt))}` : '')
                  : (t.dueDate ? ` · ${tr('Due {0}', Store.formatShortDate(t.dueDate))}` : '');
                return `
                  <div class="list-row">
                    <div class="row-meta grow">
                      <strong>${esc(t.title)}</strong>
                      <small>${tr('{0} · {1} min{2}', esc(trv(t.category)), t.durationMin, progDetail)}</small>
                    </div>
                    <div class="row">
                      <span class="badge ${done ? 'success' : 'yellow'}">${done ? tr('Completed') : tr('Pending')}</span>
                      ${!done ? `<button type="button" class="btn sm secondary" data-action="start-training" data-id="${t.id}">${tr('Open')}</button>` : ''}
                    </div>
                  </div>
                `;
              }).join('') || `<div class="empty-state"><strong>${tr('No modules assigned yet')}</strong></div>`}
            </div>

            <div class="card">
              <div class="card-head">
                <div>
                  <h3>${tr('Development History')}</h3>
                  <p>${tr('Training completions, goals, feedback, and tasks recorded across Worksemble')}</p>
                </div>
                <span class="badge blue">${tr('{0} entries', empLog.length)}</span>
              </div>
              ${empLog.slice(0, 6).map(a => {
                const lm = LOG_META[a.type] || LOG_META.team;
                return `
                  <div class="list-row" style="padding:9px 0">
                    <div class="row">
                      <span class="kpi-icon" style="width:28px;height:28px;border-radius:8px">${icon(lm.icon, 14)}</span>
                      <div class="row-meta">
                        <strong style="font-size:12.5px">${esc(trs(a.text))}</strong>
                        <small>${Store.formatShortDate(a.date)}</small>
                      </div>
                    </div>
                    <span class="badge ${lm.cls}">${esc(lm.label)}</span>
                  </div>
                `;
              }).join('') || `<div class="empty-state" style="padding:20px 10px"><span>${tr('No history recorded yet.')}</span></div>`}
            </div>
            </div>

            <div class="card">
              <div class="card-head">
                <div>
                  <h3>${tr('Milestones & Evaluation Notes')}</h3>
                  <p>${tr('Achievements and coaching history')}</p>
                </div>
                ${!isEmployee ? `<button type="button" class="btn sm secondary" data-action="open-add-feedback" data-emp="${emp.id}">${icon('plus', 13)} ${tr('Feedback')}</button>` : ''}
              </div>
              <div class="filter-pills" style="margin-bottom:12px">
                ${record.milestones.map(m => `<span class="badge yellow">${icon('award', 12)} ${esc(trs(m))}</span>`).join('')}
              </div>
              ${record.feedback.map(f => `
                <div style="padding:10px 12px;background:var(--soft);border-radius:10px;margin-bottom:8px;font-size:12.5px">
                  <div class="row between" style="margin-bottom:4px;color:var(--muted);font-size:11.5px">
                    <strong>${esc(f.author)}</strong>
                    <span>${Store.formatShortDate(f.date)}</span>
                  </div>
                  ${esc(f.note)}
                </div>
              `).join('') || `<p style="color:var(--muted);font-size:12.5px">${tr('No evaluation notes logged yet.')}</p>`}
            </div>
          </div>

          ${!isEmployee ? `
            ${isCloudManager ? `
              <div class="callout" style="margin-bottom:0">
                ${icon('lock', 18)}
                <div>
                  <strong>${tr('HR &amp; Compensation Record — Admin Only')}</strong>
                  <div style="margin-top:3px">${tr('Compensation notes are stored in a separate admin-only collection and are not readable by managers, employees, or other roles.')}</div>
                </div>
              </div>
            ` : `
              <div class="callout red">
                ${icon('lock', 18)}
                <div>
                  <strong>${tr('Access-Controlled HR &amp; Compensation Record (Admin Only)')}</strong>
                  <div style="margin-top:3px">${esc(record.adminCompensationNote || tr('No compensation review note logged.'))}</div>
                  <div style="font-size:11.5px;color:var(--muted);margin-top:4px">${state.cloudMode
                    ? tr('Privacy control: only workspace owners and admins can read this record. Firestore security rules reject manager and employee reads.')
                    : tr('Privacy control: This section is strictly hidden when switching to the Employee experience.')}</div>
                </div>
              </div>
            `}
          ` : ''}
        </div>
      </div>
    `;
  }

  /* =========================================================
     2. TEMPLATES SUBMODULE
     ========================================================= */
  function renderTemplates(state) {
    const templates = state.templates;
    const industries = ['All', ...new Set(templates.map(t => t.industry))];
    const filter = industries.includes(state.ui.templateFilter) ? state.ui.templateFilter : 'All';
    const filtered = templates.filter(t => filter === 'All' || t.industry === filter);

    return `
      ${pageHeader(
        tr('Development / Templates'),
        tr('Reusable Process & Training Templates'),
        tr('Browse industry-ready blueprints, preview their modular blocks, edit or duplicate them, or assign directly to teams.'),
        `<button type="button" class="btn" data-action="new-training-blank">${icon('plus', 15)} ${tr('Build Custom Module')}</button>`
      )}

      <div class="row between wrap" style="margin-bottom:16px">
        <div class="filter-pills">
          ${industries.map(ind => `
            <button type="button" class="pill-btn ${filter === ind ? 'active' : ''}" data-action="filter-templates" data-industry="${esc(ind)}">${esc(trv(ind))}${ind === 'All' ? ` (${templates.length})` : ''}</button>
          `).join('')}
        </div>
        <span class="badge blue">${tr('{0} shown', filtered.length === 1 ? tr('{0} template', filtered.length) : tr('{0} templates', filtered.length))}</span>
      </div>

      <div class="grid-2">
        ${filtered.map(tpl => `
          <div class="card">
            <div class="row between" style="margin-bottom:10px">
              <span class="badge yellow">${esc(trv(tpl.industry))}</span>
              <span class="badge">${tr('{0} · {1} min', esc(trv(tpl.type)), tpl.durationMin)}</span>
            </div>
            <h3 style="margin:0 0 6px;font-size:16px">${esc(tpl.title)}</h3>
            <p style="margin:0 0 14px;color:var(--muted);font-size:13px">${esc(tpl.summary)}</p>
            <div style="padding:10px 12px;background:var(--bg);border:1px solid var(--border);border-radius:10px;margin-bottom:14px">
              <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:var(--muted);margin-bottom:6px">${tr('Included Content Blocks ({0})', tpl.blocks.length)}</div>
              <div class="filter-pills">
                ${tpl.blocks.map(b => {
                  const meta = BLOCK_TYPES.find(x => x.type === b.type);
                  return `<span class="badge blue">${esc(meta ? meta.label : trv(b.type))}</span>`;
                }).join('')}
              </div>
            </div>
            <div class="row wrap" style="gap:8px">
              <button type="button" class="btn secondary sm" data-action="preview-template" data-id="${tpl.id}">${icon('eye', 14)} ${tr('Preview')}</button>
              <button type="button" class="btn secondary sm" data-action="edit-template" data-id="${tpl.id}">${icon('edit', 14)} ${tr('Edit')}</button>
              <button type="button" class="btn sm" data-action="duplicate-template" data-id="${tpl.id}">${icon('copy', 14)} ${tr('Duplicate & Customize')}</button>
              <button type="button" class="btn yellow sm" data-action="open-assign-template" data-id="${tpl.id}">${icon('send', 14)} ${tr('Assign to Team')}</button>
              <button type="button" class="btn danger sm" data-action="delete-template" data-id="${tpl.id}" title="${tr('Delete template')}" aria-label="${tr('Delete template: {0}', esc(tpl.title))}">${icon('trash', 14)}</button>
            </div>
          </div>
        `).join('') || `<div class="card empty-state" style="grid-column:1/-1"><strong>${tr('No templates in this category yet.')}</strong></div>`}
      </div>
    `;
  }

  /* =========================================================
     3. TRAINING SUBMODULE (Library + Visual Builder + Player)
     ========================================================= */
  function renderTraining(state) {
    const mode = state.ui.trainingMode || 'library';
    if (mode === 'builder' && state.role === 'employer') {
      return renderTrainingBuilder(state);
    }
    if (mode === 'player') {
      return renderTrainingPlayer(state);
    }
    return renderTrainingLibrary(state);
  }

  function renderTrainingLibrary(state) {
    const isEmployee = state.role === 'employee';
    const cloudRole = state.cloudMode && state.cloud && state.cloud.membership ? state.cloud.membership.role : null;
    const canDeleteTraining = !state.cloudMode || ['owner', 'admin'].includes(cloudRole);
    const emp = Store.getActiveEmployee();
    const filter = state.ui.trainingFilter || 'all';

    let list = state.trainings;
    if (isEmployee) {
      list = list.filter(t => t.status === 'published' && (t.assignedTo.includes(emp.id) || t.assignedTo.includes('all')));
    } else if (filter !== 'all') {
      list = list.filter(t => t.status === filter);
    }

    const progressMap = state.trainingProgress[emp.id] || {};

    return `
      ${pageHeader(
        tr('Development / Training'),
        isEmployee ? tr('My Assigned Training') : tr('Modular Training Studio & Library'),
        isEmployee
          ? tr('Interactive micro-learning modules with checklists, media blocks, and knowledge checks.')
          : tr('Build structured, interactive learning modules from modular content blocks and publish them to teams.'),
        isEmployee
          ? ''
          : `<button type="button" class="btn secondary" data-route="templates">${icon('templates', 15)} ${tr('From Template')}</button>
             <button type="button" class="btn" data-action="new-training-blank">${icon('plus', 15)} ${tr('Create Training')}</button>`
      )}

      ${!isEmployee ? `
        <div class="ws-hero" style="margin-bottom:18px">
          <div>
            <span class="badge yellow">${tr('Visual Modular Builder')}</span>
            <h2>${tr('Replace static PDFs with interactive, step-by-step learning blocks.')}</h2>
            <p>${tr('Combine formatted text, media clips, checklists, quizzes, and sign-off confirmations in minutes — then preview the employee experience before publishing.')}</p>
          </div>
          <button type="button" class="btn yellow" data-action="new-training-blank">${icon('plus', 15)} ${tr('Open Content Builder')}</button>
        </div>

        <div class="row between wrap" style="margin-bottom:16px">
          <div class="tabs">
            <button type="button" class="tab-btn ${filter === 'all' ? 'active' : ''}" data-action="filter-trainings" data-filter="all">${tr('All ({0})', state.trainings.length)}</button>
            <button type="button" class="tab-btn ${filter === 'published' ? 'active' : ''}" data-action="filter-trainings" data-filter="published">${tr('Published ({0})', state.trainings.filter(t => t.status === 'published').length)}</button>
            <button type="button" class="tab-btn ${filter === 'draft' ? 'active' : ''}" data-action="filter-trainings" data-filter="draft">${tr('Drafts ({0})', state.trainings.filter(t => t.status === 'draft').length)}</button>
          </div>
        </div>
      ` : ''}

      <div class="grid-2">
        ${list.map(t => {
          const empRec = progressMap[t.id] || {};
          const empDone = !!empRec.completed;
          const overdue = !empDone && !!t.dueDate && t.dueDate < Store.shiftDate(0);
          const inProgress = !empDone && ((empRec.checkedBlocks && Object.keys(empRec.checkedBlocks).length) || (empRec.quizDraft && Object.keys(empRec.quizDraft).length));
          const completedCount = t.assignedTo.filter(eid => state.trainingProgress[eid]?.[t.id]?.completed).length;
          const totalAssigned = t.assignedTo.length || 1;
          const rate = Math.round((completedCount / totalAssigned) * 100);

          return `
            <div class="card training-card ${lookClass(t)}">
              <div class="row between" style="margin-bottom:10px">
                <span class="badge blue">${esc(trv(t.category))} · ${esc(t.department === 'All Departments' ? tr('All Departments') : t.department)}</span>
                ${isEmployee
                  ? `<span class="badge ${empDone ? 'success' : overdue ? 'red' : inProgress ? 'blue' : 'yellow'}">${empDone ? tr('Completed') : overdue ? tr('Overdue') : inProgress ? tr('In Progress') : tr('Assigned')}</span>`
                  : `<span class="badge ${t.status === 'published' ? 'success' : 'red'}">${t.status === 'published' ? tr('Published') : tr('Draft')}</span>`}
              </div>
              <div class="row" style="align-items:flex-start;gap:12px">
                ${lookMark(t, 42)}
                <div class="grow">
                  <h3 style="margin:0 0 6px;font-size:16px">${esc(t.title)}</h3>
                  <p style="margin:0 0 12px;color:var(--muted);font-size:13px">${esc(t.description)}</p>
                </div>
              </div>

              <div class="row wrap" style="gap:12px;font-size:12px;color:var(--muted);margin-bottom:12px">
                <span>${icon('list', 13)} ${tr('{0} content blocks', t.blocks.length)}</span>
                <span>${icon('clock', 13)} ${tr('{0} min', t.durationMin)}</span>
                ${t.dueDate ? `<span style="${overdue && isEmployee ? 'color:var(--red-ink);font-weight:650' : ''}">${icon('events', 13)} ${overdue && isEmployee ? tr('Overdue — was due') : tr('Due')} ${Store.formatShortDate(t.dueDate)}</span>` : ''}
                ${!isEmployee ? `<span>${icon('personnel', 13)} ${tr('{0} assigned ({1}% completed)', t.assignedTo.length, rate)}</span>` : ''}
              </div>

              ${!isEmployee ? `<div class="progress ${rate === 100 ? 'success' : ''}" style="margin-bottom:14px"><span style="width:${rate}%"></span></div>` : ''}

              <div class="row wrap" style="gap:8px">
                ${isEmployee ? `
                  <button type="button" class="btn sm ${empDone ? 'secondary' : ''}" data-action="start-training" data-id="${t.id}">
                    ${icon('training', 14)} ${empDone ? tr('Review Module') : inProgress ? tr('Continue Module') : tr('Start Module')}
                  </button>
                ` : `
                  <button type="button" class="btn sm" data-action="edit-training" data-id="${t.id}">${icon('edit', 14)} ${tr('Edit in Builder')}</button>
                  <button type="button" class="btn sm secondary" data-action="start-training" data-id="${t.id}" data-preview="1">${icon('eye', 14)} ${tr('Preview Player')}</button>
                  <button type="button" class="btn sm secondary" data-action="open-training-roster" data-id="${t.id}">${icon('personnel', 14)} ${tr('Roster')}</button>
                  ${t.status === 'draft' ? `<button type="button" class="btn sm yellow" data-action="quick-publish-training" data-id="${t.id}">${icon('send', 14)} ${tr('Publish')}</button>` : ''}
                  ${canDeleteTraining ? `<button type="button" class="btn sm danger" data-action="delete-training" data-id="${t.id}" title="${tr('Delete training module')}" aria-label="${tr('Delete training module: {0}', esc(t.title))}">${icon('trash', 14)}</button>` : ''}
                `}
              </div>
            </div>
          `;
        }).join('') || `<div class="card empty-state" style="grid-column:1/-1"><strong>${tr('No training modules match this view.')}</strong></div>`}
      </div>
    `;
  }

  function renderTrainingBuilder(state) {
    const draft = state.ui.builderDraft;
    if (!draft) return renderTrainingLibrary(state);
    const isTplMode = !!draft._templateId;
    const modules = Array.isArray(draft.modules) && draft.modules.length ? draft.modules : [];
    const activeModuleId = modules.some(m => m.id === state.ui.builderModuleId) ? state.ui.builderModuleId : (modules[0] && modules[0].id);
    const activeModule = modules.find(m => m.id === activeModuleId) || null;
    const moduleBlocks = draft.blocks
      .map((blk, idx) => ({ blk, idx }))
      .filter(x => x.blk.moduleId === activeModuleId);
    const moduleCategories = (window.Worksemble.Catalog && window.Worksemble.Catalog.MODULE_CATEGORIES) || CATEGORIES;

    if (state.ui.builderPreview) {
      return `
        ${pageHeader(
          tr('Development / Training / Live Preview'),
          tr('Preview: {0}', draft.title || tr('Untitled Module')),
          tr('Testing the exact interactive learning sequence as an employee will experience it. Nothing in Preview Mode is saved.'),
          `<button type="button" class="btn secondary" data-action="toggle-builder-preview">${icon('edit', 15)} ${tr('Back to Editor')}</button>
           ${!isTplMode ? `<button type="button" class="btn" data-action="publish-builder-training">${icon('send', 15)} ${tr('Publish & Assign')}</button>` : ''}`
        )}
        ${renderPlayerSlides(playingTraining(state), state, true)}
      `;
    }

    const existing = draft.id && state.trainings.some(t => t.id === draft.id);
    return `
      ${pageHeader(
        isTplMode ? tr('Development / Templates / Template Editor') : tr('Development / Training / Modular Content Builder'),
        isTplMode ? tr('Edit Reusable Template') : existing ? tr('Edit Training Module') : tr('Create New Training Module'),
        isTplMode
          ? tr('Update blocks, category, or duration. Changes apply to future assignments; trainings already created from this template are unaffected.')
          : tr('Combine text, media, step guides, checklists, and quizzes. Reorder blocks and preview before publishing.'),
        `<button type="button" class="btn secondary" data-action="exit-builder">${tr('Cancel')}</button>
         <button type="button" class="btn secondary" data-action="toggle-builder-preview">${icon('eye', 15)} ${tr('Preview Employee View')}</button>
         ${isTplMode
           ? `<button type="button" class="btn" data-action="save-builder-template">${icon('check', 15)} ${tr('Save Template Changes')}</button>`
           : `<button type="button" class="btn yellow" data-action="save-builder-as-template">${icon('templates', 15)} ${tr('Save as Template')}</button>
              <button type="button" class="btn secondary" data-action="save-builder-draft">${tr('Save Draft')}</button>
              <button type="button" class="btn" data-action="publish-builder-training">${icon('send', 15)} ${tr('Publish & Assign')}</button>`}`
      )}

      <div class="builder-layout">
        <aside class="card palette-panel">
          <div class="card-head" style="margin-bottom:12px">
            <div>
              <h3>${tr('Content Block Palette')}</h3>
              <p>${tr('Click any block to append it to your learning sequence')}</p>
            </div>
          </div>
          <div class="block-palette-grid" data-keep-scroll="palette">
            ${BLOCK_TYPES.map(bt => `
              <button type="button" class="palette-btn ${blockTone(bt.type)}" data-action="builder-add-block" data-type="${bt.type}">
                <span class="palette-ico">${icon(bt.icon, 15)}</span>
                <div>
                  <div style="font-size:12.5px">${esc(bt.label)}</div>
                  <div style="font-size:11px;color:var(--muted);font-weight:450">${esc(bt.desc)}</div>
                </div>
              </button>
            `).join('')}
          </div>
        </aside>

        <div class="stack">
          <div class="card">
            <div class="card-head">
              <div>
                <h3>${isTplMode ? tr('1. Template Overview') : tr('1. Module Overview & Assignment')}</h3>
                <p>${isTplMode ? tr('Metadata shown when teams browse the reusable template library') : tr('Define metadata and select which employees receive this training upon publishing')}</p>
              </div>
              <span class="badge blue">${tr('{0} blocks', draft.blocks.length)}</span>
            </div>

            <div class="field-block">
              <label class="field-label" for="bld-title">${isTplMode ? tr('Template Title') : tr('Module Title')}</label>
              <input id="bld-title" class="field" data-builder-meta="title" value="${esc(draft.title)}" placeholder="${isTplMode ? tr('e.g., Weekend Shift Handoff Checklist') : tr('e.g., Customer Escalation & Safety Standard')}">
            </div>

            <div class="field-block">
              <label class="field-label" for="bld-desc">${isTplMode ? tr('Summary') : tr('Description')}</label>
              <textarea id="bld-desc" class="field" style="min-height:68px" data-builder-meta="description" placeholder="${isTplMode ? tr('What this template covers and when to use it') : tr('Brief learning objective for employees')}">${esc(draft.description)}</textarea>
            </div>

            <div class="field-row">
              <div class="field-block">
                <label class="field-label" for="bld-cat">${isTplMode ? tr('Template Category') : tr('Category')}</label>
                <select id="bld-cat" class="field" data-builder-meta="category">
                  ${CATEGORIES.map(c => `<option value="${esc(c)}" ${draft.category === c ? 'selected' : ''}>${esc(trv(c))}</option>`).join('')}
                </select>
              </div>
              ${isTplMode ? `
                <div class="field-block">
                  <label class="field-label" for="bld-industry">${tr('Industry')}</label>
                  <select id="bld-industry" class="field" data-builder-meta="industry">
                    ${INDUSTRIES.map(ind => `<option value="${esc(ind)}" ${draft.industry === ind ? 'selected' : ''}>${esc(trv(ind))}</option>`).join('')}
                  </select>
                </div>
              ` : `
                <div class="field-block">
                  <label class="field-label" for="bld-dept">${tr('Target Department')}</label>
                  <select id="bld-dept" class="field" data-builder-meta="department">
                    <option value="All Departments" ${draft.department === 'All Departments' ? 'selected' : ''}>${tr('All Departments')}</option>
                    ${state.organization.departments.map(d => `<option value="${esc(d)}" ${draft.department === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}
                  </select>
                </div>
              `}
            </div>

            <div class="field-row">
              <div class="field-block" style="margin-bottom:0">
                <label class="field-label" for="bld-duration">${tr('Estimated Duration (minutes)')}</label>
                <input id="bld-duration" type="number" min="1" max="240" class="field" data-builder-meta="durationMin" value="${Number(draft.durationMin) || 5}">
              </div>
              ${isTplMode ? `<div></div>` : `
                <div class="field-block" style="margin-bottom:0">
                  <label class="field-label" for="bld-due">${tr('Complete By (optional)')}</label>
                  <input id="bld-due" type="date" class="field" data-builder-meta="dueDate" value="${esc(draft.dueDate || '')}">
                </div>
              `}
            </div>

            ${isTplMode ? `
              <div class="callout" style="margin-top:14px">
                ${icon('templates', 18)}
                <div><strong>${tr('Reusable template.')}</strong> ${tr('Changes here never alter trainings that were already created from it.')}</div>
              </div>
            ` : `
              <div class="field-block" style="margin-top:14px">
                <label class="field-label" for="bld-skill">${tr('Skill developed (updates Growth when an employee completes this module)')}</label>
                ${choiceField({ id: 'bld-skill', list: 'skills', value: draft.skillName || '', attrs: 'data-builder-meta="skillName"', placeholder: tr('e.g., Service Recovery (defaults to the category)'), max: 60 })}
              </div>

              <div class="field-block" style="margin-bottom:0">
                <div class="row between wrap" style="margin-bottom:8px">
                  <span class="field-label" style="margin:0">${tr('Assign to Employees ({0} selected)', draft.assignedTo.length)}</span>
                  <select class="field" style="max-width:270px;min-height:34px;padding:6px 10px;font-size:12.5px" data-action="builder-assign-group" aria-label="${tr('Assign by department, team, or all employees')}">
                    <option value="">${tr('+ Add department, team, or all…')}</option>
                    <option value="all">${tr('All employees')}</option>
                    <option value="clear">${tr('Clear selection')}</option>
                    ${state.organization.departments.map(d => `<option value="dept:${esc(d)}">${tr('Department: {0}', esc(d))}</option>`).join('')}
                    ${state.organization.teams.map(t => `<option value="team:${esc(t)}">${tr('Team: {0}', esc(t))}</option>`).join('')}
                  </select>
                </div>
                <div class="filter-pills">
                  ${state.employees.map(emp => {
                    const active = draft.assignedTo.includes(emp.id);
                    return `
                      <button type="button" class="pill-btn ${active ? 'active' : ''}" data-action="builder-toggle-assignee" data-id="${emp.id}">
                        ${active ? '✓ ' : ''}${esc(emp.name)}
                      </button>
                    `;
                  }).join('')}
                </div>
              </div>
            `}
          </div>

          ${lookEditor(draft)}

          <div>
            <div class="row between wrap" style="margin-bottom:10px">
              <h3 style="margin:0;font-size:15px">${tr('2. Modules ({0})', modules.length)}</h3>
              <button type="button" class="btn sm secondary" data-action="builder-add-module">${icon('plus', 13)} ${tr('Add Module')}</button>
            </div>

            <div class="tabs" style="margin-bottom:12px">
              ${modules.map(mod => `
                <button type="button" class="tab-btn ${mod.id === activeModuleId ? 'active' : ''}" data-action="builder-select-module" data-id="${mod.id}">
                  ${esc(mod.title || tr('Untitled'))} · ${draft.blocks.filter(blk => blk.moduleId === mod.id).length}
                </button>
              `).join('')}
            </div>

            ${activeModule ? `
              <div class="card compact">
                <div class="field-row">
                  <div class="field-block">
                    <label class="field-label">${tr('Module title')}</label>
                    <input class="field" data-module-id="${activeModule.id}" data-module-meta="title" value="${esc(activeModule.title || '')}" placeholder="${tr('e.g., Day 1 · Orientation')}">
                  </div>
                  <div class="field-block">
                    <label class="field-label">${tr('Module category')}</label>
                    <select class="field" data-module-id="${activeModule.id}" data-module-meta="category">
                      ${moduleCategories.map(c => `<option value="${esc(c)}" ${activeModule.category === c ? 'selected' : ''}>${esc(trv(c))}</option>`).join('')}
                    </select>
                  </div>
                </div>
                <div class="field-block">
                  <label class="field-label">${tr('Module description')}</label>
                  <input class="field" data-module-id="${activeModule.id}" data-module-meta="description" value="${esc(activeModule.description || '')}" placeholder="${tr('What this chapter covers')}">
                </div>
                <div class="row wrap">
                  <button type="button" class="btn sm secondary" data-action="builder-move-module" data-id="${activeModule.id}" data-dir="-1">${icon('chevronLeft', 13)} ${tr('Move up')}</button>
                  <button type="button" class="btn sm secondary" data-action="builder-move-module" data-id="${activeModule.id}" data-dir="1">${tr('Move down')} ${icon('chevronRight', 13)}</button>
                  <button type="button" class="btn sm danger" data-action="builder-delete-module" data-id="${activeModule.id}">${icon('trash', 13)} ${tr('Delete module')}</button>
                </div>
              </div>
            ` : ''}
          </div>

          <div>
            <div class="row between" style="margin-bottom:10px">
              <h3 style="margin:0;font-size:15px">${tr('3. Learning Sequence{0} ({1} Steps)', activeModule ? ` · ${esc(activeModule.title || '')}` : '', moduleBlocks.length)}</h3>
              <span style="font-size:12px;color:var(--muted)">${tr('Use Up / Down arrows to rearrange within this module')}</span>
            </div>

            <div data-path-map>${pathMap(orderedBlocks(draft))}</div>
            ${moduleBlocks.filter(({ idx }) => !places(draft.blocks, idx).length).map(({ blk, idx }) => renderBuilderBlockCard(blk, idx, draft.blocks)).join('') || `
              <div class="card empty-state">
                <strong>${tr('No content blocks in this module yet')}</strong>
                <span>${tr('Select a block from the left palette to start building this module.')}</span>
              </div>
            `}
          </div>
        </div>
      </div>
    `;
  }

  /** All steps of the draft in the order people see them. */
  const orderedBlocks = draft => draftModulesWithBlocks(draft).flatMap(m => m.blocks).map(titled);
  /** A step without a heading is called after its type. */
  const titled = blk => ((blk.title || '').trim() ? blk : { ...blk, title: typeName(blk.type) });

  /** One step's card. An If also shows the cards of the steps inside each of its options. */
  function renderBuilderBlockCard(blk, idx, all) {
    const near = siblings(all, idx);
    const inside = option => all.map((step, at) => ({ step, at }))
      .filter(({ at }) => places(all, at)[0]?.choice === idx && places(all, at)[0].option === option)
      .map(({ step, at }) => renderBuilderBlockCard(step, at, all)).join('');
    const steps = orderedBlocks(Store.getState().ui.builderDraft);
    const meta = BLOCK_TYPES.find(b => b.type === blk.type) || BLOCK_TYPES[0];
    const example = exampleBlock(blk.type);
    const at = steps.findIndex(x => x.id === blk.id);

    return `
      <div class="builder-block ${blockTone(blk.type)}" id="block-${blk.id}">
        <div class="builder-block-head">
          <div class="row">
            <span class="block-number" aria-label="${tr('Step {0}', stepLabels(steps)[at])}">${stepLabels(steps)[at]}</span>
            <span class="block-type">${icon(meta.icon, 14)} ${esc(meta.label)}</span>
            <input class="field" style="min-height:32px;padding:4px 9px;width:170px;font-size:12px" data-block-idx="${idx}" data-block-field="section" value="${esc(blk.section || '')}" placeholder="${tr('Section name')}">
          </div>
          <div class="block-actions">
            <button type="button" class="icon-btn" style="width:30px;height:30px" data-action="builder-move-block" data-idx="${idx}" data-dir="-1" ${near[0] === idx ? 'disabled' : ''} title="${tr('Move Up')}">${icon('arrowUp', 14)}</button>
            <button type="button" class="icon-btn" style="width:30px;height:30px" data-action="builder-move-block" data-idx="${idx}" data-dir="1" ${near[near.length - 1] === idx ? 'disabled' : ''} title="${tr('Move Down')}">${icon('arrowDown', 14)}</button>
            <button type="button" class="icon-btn" style="width:30px;height:30px" data-action="builder-dup-block" data-idx="${idx}" title="${tr('Duplicate')}">${icon('copy', 14)}</button>
            <button type="button" class="icon-btn" style="width:30px;height:30px;color:var(--red)" data-action="builder-del-block" data-idx="${idx}" title="${tr('Delete')}">${icon('trash', 14)}</button>
          </div>
        </div>

        <div class="field-block" style="margin-bottom:10px">
          <input class="field" data-block-idx="${idx}" data-block-field="title" value="${esc(blk.title)}" placeholder="${esc(example.title)}" aria-label="${tr('Block heading')}">
        </div>

        ${blk.type === 'checklist' || blk.type === 'steps' ? `
          <label class="field-label">${blk.type === 'checklist' ? tr('Checklist Items (one per line)') : tr('Step-by-Step Instructions (one per line)')}</label>
          <textarea class="field" style="min-height:76px" data-block-idx="${idx}" data-block-field="itemsText" placeholder="${esc((example.items || []).join('\n'))}">${esc((blk.items || []).join('\n'))}</textarea>
        ` : blk.type === 'choice' ? choiceEditor(blk, idx, BLOCK_TYPES, continuesWith(blk, steps), inside, example) : isExercise(blk) ? exerciseEditor(blk, idx) : blk.type === 'quiz' ? `
          <div class="field-block" style="margin-bottom:10px">
            <label class="field-label">${tr('Question')}</label>
            <input class="field" data-block-idx="${idx}" data-block-field="question" value="${esc(blk.question || '')}" placeholder="${esc(example.question)}">
          </div>
          <label class="field-label">${tr('Answer Options (select radio for correct answer)')}</label>
          ${(blk.options || ['', '', '']).map((opt, oIdx) => `
            <div class="row" style="margin-bottom:7px">
              <input type="radio" name="correct_${blk.id}" ${blk.correctIndex === oIdx ? 'checked' : ''} data-action="builder-quiz-correct" data-idx="${idx}" data-opt="${oIdx}" aria-label="${tr('Mark option {0} as correct', oIdx + 1)}">
              <input class="field" style="min-height:35px" data-block-idx="${idx}" data-block-opt="${oIdx}" value="${esc(opt)}" placeholder="${esc((example.options || [])[oIdx] || tr('Option {0}', oIdx + 1))}">
              ${removeRow(idx, oIdx, tr('Remove option {0}', oIdx + 1), (blk.options || []).length <= 2)}
            </div>
          `).join('')}
          ${addRow(idx, (blk.options || []).length, tr('Add option'))}
          ${explanationField(blk, idx)}
        ` : `
          <textarea class="field" style="min-height:70px" data-block-idx="${idx}" data-block-field="body" placeholder="${esc(example.body || tr('Block content or media description'))}" aria-label="${tr('Block content or media description')}">${esc(blk.body || '')}</textarea>
          ${Store.getState().cloudMode ? uploader(blk) : ''}
          ${['image', 'video', 'audio', 'attachment'].includes(blk.type) ? `
            <input class="field" style="margin-top:8px;min-height:34px;font-size:12px" data-block-idx="${idx}" data-block-field="mediaMeta" value="${esc(blk.mediaMeta || '')}" placeholder="${esc(example.mediaMeta)}" aria-label="${tr('Media reference or attachment label')}">
          ` : ''}
        `}
        ${pathFields(blk, steps)}
      </div>
    `;
  }

  function previewScratch(state) {
    if (!state.ui.previewProgress) state.ui.previewProgress = { checkedBlocks: {}, quizDraft: {} };
    const pp = state.ui.previewProgress;
    if (!pp.checkedBlocks) pp.checkedBlocks = {};
    if (!pp.quizDraft) pp.quizDraft = {};
    return pp;
  }

  function renderTrainingPlayer(state) {
    const trn = state.trainings.find(t => t.id === state.ui.playingTrainingId);
    if (!trn) return renderTrainingLibrary(state);
    const isPreview = state.role !== 'employee' || state.ui.playerPreview === true;

    return `
      ${pageHeader(
        tr('Development / Training / Interactive Player'),
        trn.title,
        tr('{0} · {1} min · {2} interactive steps', trv(trn.category), trn.durationMin, trn.blocks.length),
        `<button type="button" class="btn secondary" data-action="exit-player">${icon('chevronLeft', 15)} ${tr('Back to Library')}</button>`
      )}
      ${renderPlayerSlides(trn, state, isPreview)}
    `;
  }

  // Legacy vertical renderer kept as a fallback; the app now uses renderPlayerSlides.
  function renderPlayerBody(trn, state, isPreview) {
    const emp = Store.getActiveEmployee();
    const rec = isPreview ? previewScratch(state) : Store.getProgressRecord(emp.id, trn.id);
    const checkedMap = rec.checkedBlocks || {};
    const quizDraft = rec.quizDraft || {};
    const prog = rec;
    const overdue = !isPreview && !prog.completed && trn.dueDate && trn.dueDate < Store.shiftDate(0);
    const locked = !!state.cloudMode && !isPreview && !!prog.completed;

    return `
      <div class="player-shell">
        <div class="card" style="margin-bottom:16px">
          <div class="row between wrap">
            <div class="row wrap" style="gap:6px">
              <span class="badge blue">${esc(trv(trn.category))}</span>
              <span class="badge yellow">${tr('{0} Steps', trn.blocks.length)}</span>
              ${isPreview ? `<span class="badge red">${icon('eye', 12)} ${tr('Preview Mode')}</span>` : ''}
              ${!isPreview && trn.dueDate ? `<span class="badge ${overdue ? 'red' : ''}">${overdue ? tr('Overdue — was due') : tr('Due')} ${Store.formatShortDate(trn.dueDate)}</span>` : ''}
            </div>
            ${!isPreview && prog.completed ? `<span class="badge success">${icon('check', 12)} ${tr('Completed {0}', prog.completedAt ? Store.formatShortDate(prog.completedAt) : '')}</span>` : ''}
          </div>
          <p style="margin:10px 0 0;color:var(--muted);font-size:13.5px">${esc(trn.description)}</p>
          ${isPreview ? `
            <div class="callout" style="margin-top:12px">
              ${icon('eye', 17)}
              <div><strong>${tr('Preview Mode.')}</strong> ${tr('Checkboxes and quiz answers are scratch-only here — nothing is saved and completion is not recorded. {0}', state.cloudMode ? tr('Employees record completion when they play an assigned module.') : tr('Switch to the Employee experience to play for real.'))}</div>
            </div>
          ` : ''}
        </div>

        ${trn.blocks.map((blk, idx) => {
          const meta = BLOCK_TYPES.find(b => b.type === blk.type) || BLOCK_TYPES[0];
          const items = blk.items || [];
          const checkedCount = blk.type === 'checklist' ? items.filter((_, i) => checkedMap[`${blk.id}_${i}`]).length : 0;
          const picked = quizDraft[blk.id];
          const ackKey = `ack_${blk.id}`;
          const ackChecked = !!checkedMap[ackKey];

          return `
            <div class="player-block-card">
              <div class="row between" style="margin-bottom:10px">
                <div class="row">
                  <span class="step-badge">${idx + 1}</span>
                  <span style="font-size:11.5px;font-weight:700;text-transform:uppercase;color:var(--muted)">${esc(blk.section || meta.label)}</span>
                </div>
                <span class="badge">${icon(meta.icon, 12)} ${esc(meta.label)}</span>
              </div>
              <h3 style="margin:0 0 10px;font-size:16px">${esc(blk.title)}</h3>

              ${blk.type === 'text' ? `<p style="margin:0;line-height:1.65">${esc(blk.body)}</p>` : ''}

              ${blk.type === 'steps' ? `
                <ol style="margin:0;padding-left:20px;line-height:1.8">
                  ${items.map(item => `<li>${esc(item)}</li>`).join('')}
                </ol>
              ` : ''}

              ${blk.media ? `
                ${mediaSlot(blk, trn.id)}
                <p style="margin:10px 0 0;line-height:1.6">${esc(blk.body)}</p>
              ` : ''}

              ${!blk.media && ['image', 'video', 'audio', 'attachment'].includes(blk.type) ? `
                <div class="media-placeholder">
                  <span class="kpi-icon">${icon(meta.icon, 20)}</span>
                  <div>
                    <strong>${esc(blk.mediaMeta || tr('Media Resource'))}</strong>
                    <div style="font-size:12.5px;color:var(--muted);margin-top:3px">${esc(blk.body)}</div>
                  </div>
                </div>
              ` : ''}

              ${blk.type === 'checklist' ? `
                <div>
                  <div class="row between" style="margin-bottom:4px">
                    <span style="font-size:12px;color:var(--muted)">${tr('Check every item to complete this step')}</span>
                    <span class="badge ${items.length && checkedCount === items.length ? 'success' : 'yellow'}">${tr('{0} of {1} checked', checkedCount, items.length)}</span>
                  </div>
                  ${items.map((item, iIdx) => {
                    const key = `${blk.id}_${iIdx}`;
                    const checked = !!checkedMap[key];
                    return `
                      <label class="checklist-item">
                        <input type="checkbox" data-action="player-toggle-check" data-key="${key}" ${checked ? 'checked' : ''} ${locked ? 'disabled' : ''}>
                        <span>${esc(item)}</span>
                      </label>
                    `;
                  }).join('')}
                </div>
              ` : ''}

              ${blk.type === 'quiz' ? `
                <div>
                  <p style="margin:0 0 8px;font-weight:600">${esc(blk.question)}</p>
                  ${(blk.options || []).map((opt, oIdx) => {
                    const isPicked = picked === oIdx;
                    const isCorrect = oIdx === blk.correctIndex;
                    const cls = isPicked ? (isCorrect ? 'correct' : 'wrong') : '';
                    return `
                      <button type="button" class="quiz-choice ${cls}" data-action="player-pick-quiz" data-block="${blk.id}" data-opt="${oIdx}" aria-pressed="${isPicked}" ${locked ? 'disabled' : ''}>
                        <span class="step-badge" style="width:22px;height:22px">${'ABCD'[oIdx] || oIdx + 1}</span>
                        <span class="grow">${esc(opt)}</span>
                        ${isPicked ? `<span class="quiz-mark">${isCorrect ? tr('✓ Correct') : tr('✕ Not quite — try again')}</span>` : ''}
                      </button>
                    `;
                  }).join('')}
                </div>
              ` : ''}

              ${blk.type === 'ack' ? `
                <label class="checklist-item ${ackChecked ? 'ack-done' : ''}" style="background:var(--blue-soft);padding:12px;border-radius:10px">
                  <input type="checkbox" data-action="player-toggle-check" data-key="${ackKey}" ${ackChecked ? 'checked' : ''} ${locked ? 'disabled' : ''}>
                  <span><strong>${esc(blk.body)}</strong>${ackChecked ? `<div style="font-size:11.5px;color:var(--success);margin-top:3px">${tr('Acknowledged')}</div>` : ''}</span>
                </label>
              ` : ''}
            </div>
          `;
        }).join('')}

        ${!isPreview ? `
          <div class="card row between wrap">
            <div>
              <strong>${prog.completed ? tr('Module completed') : tr('Ready to finish?')}</strong>
              <div style="font-size:12.5px;color:var(--muted)">${prog.completed
                ? (state.cloudMode
                    ? tr('Completed {0}. Your completion is saved to your training record. Growth, skills, and linked goals are applied when an owner, admin, or manager opens the workspace.', prog.completedAt ? Store.formatDate(prog.completedAt) : '')
                    : tr('Completed {0}. Completing again refreshes your record.', prog.completedAt ? Store.formatDate(prog.completedAt) : ''))
                : (state.cloudMode
                    ? tr('All checklist items, acknowledgments, and the knowledge check are required. Completion is saved immediately; Growth and goal updates sync when an owner, admin, or manager opens the workspace.')
                    : tr('All checklist items, acknowledgments, and the knowledge check are required. Completing updates Growth, skills, goals, and team metrics.'))}</div>
            </div>
            ${(!prog.completed || !state.cloudMode)
              ? `<button type="button" class="btn" data-action="complete-training" data-id="${trn.id}">
                  ${icon('checkCircle', 16)} ${prog.completed ? tr('Refresh Completion') : tr('Complete Training')}
                </button>`
              : `<span class="badge success">${icon('check', 12)} ${tr('Completed')}</span>`}
          </div>
        ` : ''}
      </div>
    `;
  }

  // Maps each block id to its module/chapter for the player header.
  function playerModules(entity) {
    const modules = TrainingModel.normalizeModules(entity);
    if (modules.some(m => m.blocks.length)) return modules;
    const flat = Array.isArray(entity.blocks) ? entity.blocks : [];
    return modules.map(m => ({ ...m, blocks: flat.filter(blk => blk.moduleId === m.id) }));
  }

  /**
   * Horizontal player: one block per slide, sliding left-to-right, with chapter
   * indicators, zoom and optional branching (a quiz answer can jump to another block).
   */
  function renderPlayerSlides(trn, state, isPreview) {
    const emp = Store.getActiveEmployee();
    const rec = isPreview ? previewScratch(state) : Store.getProgressRecord(emp.id, trn.id);
    const checkedMap = rec.checkedBlocks || {};
    const quizDraft = rec.quizDraft || {};
    const prog = rec;
    const overdue = !isPreview && !prog.completed && trn.dueDate && trn.dueDate < Store.shiftDate(0);
    const locked = !!state.cloudMode && !isPreview && !!prog.completed;

    const modules = playerModules(trn);
    const moduleOf = {};
    modules.forEach((mod, mi) => mod.blocks.forEach(blk => { moduleOf[blk.id] = { module: mod, chapter: mi + 1 }; }));

    const blocks = link(trn.blocks || []);
    const paths = hasPaths(blocks);
    const hub = blocks.some(blk => blk.id === state.ui.playerHub?.choice) ? state.ui.playerHub : null;
    const explored = state.ui.playerExplored || {};
    const zoom = Math.min(1.35, Math.max(0.85, Number(state.ui.playerZoom) || 1));
    const index = Math.min(Math.max(0, Number(state.ui.playerIndex) || 0), blocks.length);
    const atFinish = index >= blocks.length;
    const chapter = !atFinish && moduleOf[blocks[index].id]
      ? moduleOf[blocks[index].id]
      : (modules.length ? { module: modules[modules.length - 1], chapter: modules.length } : null);
    const progressPct = blocks.length ? Math.round((Math.min(index, blocks.length) / blocks.length) * 100) : 100;

    const attempts = state.ui.playerAttempts || {};
    const look = cleanLook(trn.look);
    const points = look.points ? score(blocks, rec, attempts, locked ? -1 : index).points : 0;
    const missing = isPreview || prog.completed ? [] : missingSteps(trn, rec);
    // With paths, steps are numbered as this person meets them.
    const stepNumber = paths ? (state.ui.playerHistory || []).length + 1 : index + 1;

    const slideForBlock = (blk, idx) => {
      const meta = BLOCK_TYPES.find(b => b.type === blk.type) || BLOCK_TYPES[0];
      const items = blk.items || [];
      const checkedCount = blk.type === 'checklist' ? items.filter((_, i) => checkedMap[`${blk.id}_${i}`]).length : 0;
      const picked = quizDraft[blk.id];
      const ackKey = `ack_${blk.id}`;
      const ackChecked = !!checkedMap[ackKey];
      return `
        <div class="player-slide" ${idx === index ? '' : 'inert'} style="flex:0 0 100%;min-width:100%;box-sizing:border-box;padding:16px 16px 0">
          <div class="player-block-card" style="zoom:${zoom};margin-bottom:16px">
            <div class="row between" style="margin-bottom:10px">
              <div class="row">
                <span class="step-badge">${idx === index ? stepNumber : idx + 1}</span>
                <span style="font-size:11.5px;font-weight:700;text-transform:uppercase;color:var(--muted)">${esc(blk.section || meta.label)}</span>
              </div>
              <span class="badge">${icon(meta.icon, 12)} ${esc(meta.label)}</span>
            </div>
            <h3 style="margin:0 0 10px;font-size:16px">${esc(blk.title)}</h3>

            ${blk.type === 'text' ? `<p style="margin:0;line-height:1.65">${say(blk.body)}</p>` : ''}

            ${blk.type === 'steps' ? `
              <ol style="margin:0;padding-left:20px;line-height:1.8">
                ${items.map(item => `<li>${say(item)}</li>`).join('')}
              </ol>
            ` : ''}

            ${blk.media ? `
              ${mediaSlot(blk, trn.id)}
              <p style="margin:10px 0 0;line-height:1.6">${say(blk.body)}</p>
            ` : ''}

            ${!blk.media && ['image', 'video', 'audio', 'attachment'].includes(blk.type) ? `
              <div class="media-placeholder">
                <span class="kpi-icon">${icon(meta.icon, 20)}</span>
                <div>
                  <strong>${esc(blk.mediaMeta || tr('Media Resource'))}</strong>
                  <div style="font-size:12.5px;color:var(--muted);margin-top:3px">${say(blk.body)}</div>
                </div>
              </div>
            ` : ''}

            ${blk.type === 'checklist' ? `
              <div>
                <div class="row between" style="margin-bottom:4px">
                  <span style="font-size:12px;color:var(--muted)">${tr('Check every item to complete this step')}</span>
                  <span class="badge ${items.length && checkedCount === items.length ? 'success' : 'yellow'}">${tr('{0} of {1} checked', checkedCount, items.length)}</span>
                </div>
                ${items.map((item, iIdx) => {
                  const key = `${blk.id}_${iIdx}`;
                  const checked = !!checkedMap[key];
                  return `
                    <label class="checklist-item">
                      <input type="checkbox" data-action="player-toggle-check" data-key="${key}" ${checked ? 'checked' : ''} ${locked ? 'disabled' : ''}>
                      <span>${say(item)}</span>
                    </label>
                  `;
                }).join('')}
              </div>
            ` : ''}

            ${blk.type === 'choice' ? `
              <p class="exercise-question">${say(blk.question)}</p>
              <p class="exercise-hint">${(explored[blk.id] || []).length
                ? tr('{0} of {1} opened. Open another one, or press Next to go on.', explored[blk.id].length, blk.options.length)
                : tr('Press an option to continue')}</p>
              ${(blk.options || []).map((opt, oIdx) => {
                const seen = (explored[blk.id] || []).includes(oIdx);
                return `
                <button type="button" class="quiz-choice if-choice ${seen ? 'is-seen' : ''}" data-action="player-choose" data-block="${blk.id}" data-opt="${oIdx}">
                  <span class="step-badge">${seen ? icon('check', 13) : oIdx + 1}</span><span class="grow">${say(opt)}</span>${seen ? `<span class="quiz-mark">${tr('Opened')}</span>` : ''}${icon('arrowRight', 15)}
                </button>`;
              }).join('')}
            ` : ''}

            ${blk.type === 'quiz' ? `
              <div>
                <p style="margin:0 0 8px;font-weight:600">${say(blk.question)}</p>
                ${(blk.options || []).map((opt, oIdx) => {
                  const isPicked = picked === oIdx;
                  const isCorrect = oIdx === blk.correctIndex;
                  const cls = isPicked ? (isCorrect ? 'correct' : 'wrong') : '';
                  const branchTarget = isPreview && blk.branches && blk.branches[oIdx]
                    ? blocks.find(x => x.id === blk.branches[oIdx])
                    : null;
                  return `
                    <button type="button" class="quiz-choice ${cls}" data-action="player-pick-quiz" data-block="${blk.id}" data-opt="${oIdx}" aria-pressed="${isPicked}" ${locked ? 'disabled' : ''}>
                      <span class="step-badge" style="width:22px;height:22px">${'ABCD'[oIdx] || oIdx + 1}</span>
                      <span class="grow">${say(opt)}</span>
                      ${isPicked ? `<span class="quiz-mark">${isCorrect ? tr('✓ Correct') : tr('✕ Not quite — try again')}</span>` : ''}
                      ${branchTarget ? `<span class="badge">${icon('arrowRight', 11)} ${esc(branchTarget.title || tr('next'))}</span>` : ''}
                    </button>
                  `;
                }).join('')}
                ${typeof picked === 'number' ? feedback(blk, isCorrect(blk, picked), { leadsOn: branching(blocks, idx) }) : ''}
              </div>
            ` : ''}

            ${isExercise(blk) ? exerciseView(blk, picked, { ...attempts[blk.id], leadsOn: branching(blocks, idx) }, locked) : ''}

            ${blk.type === 'ack' ? `
              <label class="checklist-item ${ackChecked ? 'ack-done' : ''}" style="background:var(--blue-soft);padding:12px;border-radius:10px">
                <input type="checkbox" data-action="player-toggle-check" data-key="${ackKey}" ${ackChecked ? 'checked' : ''} ${locked ? 'disabled' : ''}>
                <span><strong>${say(blk.body)}</strong>${ackChecked ? `<div style="font-size:11.5px;color:var(--success);margin-top:3px">${tr('Acknowledged')}</div>` : ''}</span>
              </label>
            ` : ''}
          </div>
        </div>
      `;
    };

    return `
      <div class="player-shell ${lookClass(trn)}">
        <div class="card player-cover">
          ${lookMark(trn, 52)}
          <div class="grow">
          <div class="row between wrap">
            <div class="row wrap" style="gap:6px">
              <span class="badge blue">${esc(trv(trn.category))}</span>
              <span class="badge yellow">${tr('{0} Steps', blocks.length)}</span>
              <span class="badge">${modules.length === 1 ? tr('{0} Module', modules.length) : tr('{0} Modules', modules.length)}</span>
              ${isPreview ? `<span class="badge red">${icon('eye', 12)} ${tr('Preview Mode')}</span>` : ''}
              ${!isPreview && trn.dueDate ? `<span class="badge ${overdue ? 'red' : ''}">${overdue ? tr('Overdue — was due') : tr('Due')} ${Store.formatShortDate(trn.dueDate)}</span>` : ''}
            </div>
            ${!isPreview && prog.completed ? `<span class="badge success">${icon('check', 12)} ${tr('Completed {0}', prog.completedAt ? Store.formatShortDate(prog.completedAt) : '')}</span>` : ''}
          </div>
          <p style="margin:10px 0 0;color:var(--muted);font-size:13.5px">${esc(trn.description)}</p>
          ${isPreview ? `
            <div class="callout" style="margin-top:12px">
              ${icon('eye', 17)}
              <div><strong>${tr('Preview Mode.')}</strong> ${tr('Checkboxes and quiz answers are scratch-only here — nothing is saved and completion is not recorded. {0}', state.cloudMode ? tr('Employees record completion when they play an assigned module.') : tr('Switch to the Employee experience to play for real.'))}</div>
            </div>
          ` : ''}
          </div>
        </div>

        <div class="card" style="padding:0;overflow:hidden">
          <div class="row between wrap" style="padding:12px 16px;border-bottom:1px solid var(--border);gap:8px">
            <div class="row wrap" style="gap:6px">
              ${chapter ? `<span class="badge blue">${esc(chapter.module.title)}</span><span class="badge">${tr('Chapter {0}/{1}', chapter.chapter, modules.length)}</span>` : ''}
              <span class="badge">${atFinish ? tr('Finish') : paths ? tr('Step {0}', stepNumber) : tr('Step {0} of {1}', index + 1, blocks.length)}</span>
            </div>
            <div class="row" style="gap:6px">
              ${look.points ? pointsBadge(points) : ''}
              <button type="button" class="icon-btn" data-action="player-zoom" data-dir="-1" title="${tr('Zoom out')}" aria-label="${tr('Zoom out')}">−</button>
              <span style="font-size:12px;min-width:44px;text-align:center">${Math.round(zoom * 100)}%</span>
              <button type="button" class="icon-btn" data-action="player-zoom" data-dir="1" title="${tr('Zoom in')}" aria-label="${tr('Zoom in')}">+</button>
            </div>
          </div>
          <div class="progress" style="margin:0;border-radius:0"><span data-player-progress style="width:${progressPct}%"></span></div>

          ${hub ? renderCrossroads(blocks, hub, rec, zoom) : ''}
          <div style="overflow:hidden" ${hub ? 'hidden' : ''}>
            <div style="display:flex;transform:translateX(-${index * 100}%)">
              ${blocks.map(slideForBlock).join('')}
              <div class="player-slide" ${atFinish ? '' : 'inert'} style="flex:0 0 100%;min-width:100%;box-sizing:border-box;padding:16px">
                <div class="player-block-card" style="min-height:240px;display:flex;flex-direction:column;justify-content:center;gap:14px;margin-bottom:0">
                  ${!isPreview ? `
                    <div>
                      <strong style="font-size:16px">${prog.completed ? tr('Module completed') : tr('Ready to finish?')}</strong>
                      <div style="font-size:13px;color:var(--muted);margin-top:6px">${prog.completed
                        ? (state.cloudMode
                            ? tr('Completed {0}. Your completion is saved to your training record. Growth, skills, and linked goals are applied when an owner, admin, or manager opens the workspace.', prog.completedAt ? Store.formatDate(prog.completedAt) : '')
                            : tr('Completed {0}. Completing again refreshes your record.', prog.completedAt ? Store.formatDate(prog.completedAt) : ''))
                        : (state.cloudMode
                            ? tr('All checklist items, acknowledgments, and the knowledge check are required. Completion is saved immediately; Growth and goal updates sync when an owner, admin, or manager opens the workspace.')
                            : tr('All checklist items, acknowledgments, and the knowledge check are required. Completing updates Growth, skills, goals, and team metrics.'))}</div>
                    </div>
                    ${missing.length ? `
                      <div class="missing-steps">
                        <strong>${tr('Still to do')}</strong>
                        ${missing.map(step => `<button type="button" class="quiz-choice" data-action="player-goto" data-index="${step.index}" data-before="${step.before.join()}"><span class="step-badge">${step.at}</span><span class="grow">${esc(blocks[step.index].title)}</span>${icon('arrowRight', 14)}</button>`).join('')}
                      </div>
                    ` : ''}
                    ${(!prog.completed || !state.cloudMode)
                      ? `<button type="button" class="btn" data-action="complete-training" data-id="${trn.id}" style="align-self:flex-start">
                          ${icon('checkCircle', 16)} ${prog.completed ? tr('Refresh Completion') : tr('Complete Training')}
                        </button>`
                      : `<span class="badge success" style="align-self:flex-start">${icon('check', 12)} ${tr('Completed')}</span>`}
                  ` : `
                    <div>
                      <strong style="font-size:16px">${tr('Preview finished')}</strong>
                      <div style="font-size:13px;color:var(--muted);margin-top:6px">${tr('You reached the end of this module in Preview Mode. Nothing was saved.')}</div>
                    </div>
                    <button type="button" class="btn secondary" data-action="player-restart" style="align-self:flex-start">${icon('rotate', 15)} ${tr('Restart Preview')}</button>
                  `}
                </div>
              </div>
            </div>
          </div>

          <div class="row between wrap" style="padding:12px 16px;border-top:1px solid var(--border);gap:8px">
            <button type="button" class="btn secondary" data-action="player-prev" ${index === 0 ? 'disabled' : ''}>${icon('chevronLeft', 15)} ${tr('Previous')}</button>
            <span class="player-keys">${tr('Use ← / → keys to navigate')}</span>
            ${hub ? '<span></span>' : `<button type="button" class="btn" data-action="player-next" ${atFinish ? 'disabled' : ''}>${index >= blocks.length - 1 ? tr('Finish') : tr('Next')} ${icon('arrowRight', 15)}</button>`}
          </div>
        </div>
      </div>
    `;
  }

  /** After the last step of an option: go back to the If for another option, or go on. */
  function renderCrossroads(blocks, hub, rec, zoom) {
    const at = blocks.findIndex(blk => blk.id === hub.choice);
    const blk = blocks[at];
    if (!blk) return '';
    const seen = ((Store.getState().ui.playerExplored || {})[blk.id] || []).length;
    const open = walk(blocks, { ...rec, quizDraft: { ...rec.quizDraft, [blk.id]: hub.option } }).missing.some(({ index }) => isInside(blocks, index, at));
    const next = blocks[hub.target];
    return `
      <div class="crossroads" data-crossroads="${esc(blk.id)}">
        <div class="player-block-card" style="zoom:${zoom}">
          <span class="crossroads-mark">${icon(open ? 'list' : 'check', 24)}</span>
          <h3 tabindex="-1">${open ? tr('You reached the end of “{0}”', esc(blk.options[hub.option])) : tr('You finished “{0}”', esc(blk.options[hub.option]))}</h3>
          <p>${open ? tr('Something in it is still to do. You can do it now with “Previous”, or at the end.') : tr('{0} of {1} options opened. What next?', seen, blk.options.length)}</p>
          <button type="button" class="quiz-choice" data-action="player-back-to-choice">${icon('rotate', 18)}<span class="grow"><strong>${tr('Go back')}</strong><small>${esc(blk.question || blk.title)}</small></span></button>
          <button type="button" class="quiz-choice selected" data-action="player-next">${icon('arrowRight', 18)}<span class="grow"><strong>${tr('Continue')}</strong><small>${next ? esc(next.title) : tr('Finish')}</small></span></button>
        </div>
      </div>`;
  }

  /** The training on screen: the unsaved draft in the builder's preview, otherwise the one being played. */
  function playingTraining(state) {
    return state.ui.trainingMode === 'builder' && state.ui.builderPreview && state.ui.builderDraft
      ? { ...state.ui.builderDraft, blocks: orderedBlocks(state.ui.builderDraft) }
      : state.trainings.find(t => t.id === state.ui.playingTrainingId);
  }

  const getMissingRequirements = (trn, rec) => missingSteps(trn, rec).map(step => step.text);

  /** The steps as the security rules know them: trainings published before paths were checked need every step. */
  const rulesBlocks = (state, trn) => (state.cloudMode && trn.routed === false ? withoutPaths(trn.blocks) : trn.blocks);

  function missingSteps(trn, rec) {
    const blocks = rulesBlocks(Store.getState(), trn);
    const { steps, missing } = walk(blocks, rec);
    return missing.map(({ index, reason, count }) => {
      const at = steps.indexOf(index) + 1;
      const { title } = blocks[index];
      const text = reason === 'check'
        ? (count === 1 ? tr('{0} checklist item in step {1} “{2}”', count, at, title) : tr('{0} checklist items in step {1} “{2}”', count, at, title))
        : reason === 'ack' ? tr('acknowledgment in step {0} “{1}”', at, title)
          : reason === 'answer' ? tr('answer to the knowledge check in step {0}', at)
            : reason === 'again' ? tr('a different answer in step {0}', at)
              : tr('correct answer to the knowledge check in step {0}', at);
      return { index, at, before: steps.slice(0, at - 1), text };
    });
  }

  // Writes completion to state and cascades into Growth (skills, linked goals, milestones, history).
  function completeTraining(state, trn) {
    if (!trn) return { ok: false, message: tr('Training module not found.') };
    if (trn.status !== 'published') return { ok: false, message: tr('This module is still a draft and cannot be completed.') };
    const emp = Store.getActiveEmployee();
    const rec = Store.ensureProgress(emp.id, trn.id);
    const missing = getMissingRequirements(trn, rec);
    if (missing.length) {
      return { ok: false, message: tr('Still needed: {0}{1}.', missing[0], missing.length > 1 ? ` ${tr('(+{0} more)', missing.length - 1)}` : '') };
    }

    const firstTime = !rec.completed;
    rec.completed = true;
    rec.score = 100;
    rec.completedAt = Store.shiftDate(0);

    const updates = [];
    if (firstTime) {
      if (!state.growthRecords[emp.id]) {
        state.growthRecords[emp.id] = { skills: [], goals: [], milestones: [], feedback: [], adminCompensationNote: '' };
      }
      const gr = state.growthRecords[emp.id];
      gr.skills = gr.skills || [];
      gr.goals = gr.goals || [];
      gr.milestones = gr.milestones || [];
      gr.feedback = gr.feedback || [];

      const skillName = (trn.skillName || trn.category || '').trim();
      if (skillName) {
        const existing = gr.skills.find(s => s.name.toLowerCase() === skillName.toLowerCase());
        if (existing) {
          if (existing.level < 80) existing.level = 80;
        } else {
          gr.skills.push({ name: skillName, level: 80 });
        }
        updates.push('skill profile');
      }

      const linkedGoals = gr.goals.filter(g => g.trainingId === trn.id && g.status !== 'Completed');
      linkedGoals.forEach(g => {
        g.status = 'Completed';
        g.completedAt = Store.shiftDate(0);
      });
      if (linkedGoals.length) updates.push(`${linkedGoals.length === 1 ? tr('{0} linked goal', linkedGoals.length) : tr('{0} linked goals', linkedGoals.length)}`);

      const milestone = `Completed “${trn.title}”`;
      if (!gr.milestones.includes(milestone)) gr.milestones.push(milestone);

      Store.addActivity({ empId: emp.id, type: 'training', text: `Completed training “${trn.title}”` });
    }

    Store.addNotification({
      category: 'Training',
      title: `${emp.name} completed "${trn.title}"`,
      detail: firstTime ? `Growth profile updated${updates.length ? ` (${updates.join(', ')})` : ''}.` : 'Completion confirmation refreshed.',
      route: 'growth',
      targetId: emp.id,
      audience: 'employer'
    });

    return {
      ok: true,
      message: firstTime
        ? tr('Completed “{0}”! Growth updated{1}.', trn.title, updates.length ? `: ${updates.join(' + ')}` : '')
        : tr('“{0}” confirmation refreshed.', trn.title)
    };
  }

  return {
    CATEGORIES,
    INDUSTRIES,
    BLOCK_TYPES,
    LOG_META,
    normalizeCategory,
    normalizeIndustry,
    createDefaultBlock,
    typeName,
    titled,
    renderGrowth,
    renderTemplates,
    renderTraining,
    renderTrainingLibrary,
    renderPlayerBody,
    renderPlayerSlides,
    normalizeDraft,
    draftModulesWithBlocks,
    cloneTemplateModules,
    getMissingRequirements,
    playingTraining,
    orderedBlocks,
    rulesBlocks,
    completeTraining
  };
})();
