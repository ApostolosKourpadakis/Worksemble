/* Worksemble Development Module: Growth, Templates, Training (Modular Builder & Player) */
import { mediaSlot, uploader } from '../cloud/media.ts';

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
    training: { icon: 'training', label: 'Training', cls: 'blue' },
    task: { icon: 'workload', label: 'Task', cls: 'yellow' },
    goal: { icon: 'growth', label: 'Goal', cls: 'blue' },
    feedback: { icon: 'profile', label: 'Feedback', cls: 'yellow' },
    team: { icon: 'space', label: 'Team', cls: 'blue' }
  };

  const BLOCK_TYPES = [
    { type: 'text', label: 'Formatted Text', icon: 'text', desc: 'Instructions, policy explanation, or context' },
    { type: 'steps', label: 'Step-by-Step Guide', icon: 'list', desc: 'Numbered operational sequence' },
    { type: 'image', label: 'Image / Visual', icon: 'image', desc: 'Photo or visual station diagram' },
    { type: 'video', label: 'Video Clip', icon: 'video', desc: 'Short walkthrough demonstration' },
    { type: 'audio', label: 'Audio Recording', icon: 'audio', desc: 'Voice coaching or call sample' },
    { type: 'checklist', label: 'Interactive Checklist', icon: 'checklist', desc: 'Actionable items employee checks off' },
    { type: 'quiz', label: 'Quiz Assessment', icon: 'quiz', desc: 'Multiple-choice knowledge check' },
    { type: 'attachment', label: 'File / Reference Link', icon: 'link', desc: 'Attached SOP document or resource' },
    { type: 'ack', label: 'Acknowledgment Step', icon: 'shield', desc: 'Confirmation checkbox sign-off' }
  ];

  function createDefaultBlock(type) {
    const id = Store.uid('blk');
    const base = { id, type, section: 'New Section', title: '' };
    switch (type) {
      case 'text':
        return { ...base, title: 'Key Procedure Overview', body: 'Write clear, concise instructions for your team.' };
      case 'steps':
        return { ...base, title: 'Standard Sequence', items: ['Prepare station and tools', 'Execute core step safely', 'Verify quality and log handoff'] };
      case 'image':
        return { ...base, title: 'Visual Reference Layout', body: 'Describe what employees should verify in the visual demo.', mediaMeta: 'Visual Diagram · Demo Placeholder' };
      case 'video':
        return { ...base, title: 'Walkthrough Video', body: 'Short video demonstration (02:00).', mediaMeta: 'Video Demo · 02:00' };
      case 'audio':
        return { ...base, title: 'Audio Coaching Clip', body: 'Sample scenario recording for frontline communication.', mediaMeta: 'Audio Clip · 01:30' };
      case 'checklist':
        return { ...base, title: 'Interactive Verification Checklist', items: ['Inspect required equipment', 'Confirm safety guidelines', 'Notify Team Lead if anything is missing'] };
      case 'quiz':
        return { ...base, title: 'Knowledge Check', question: 'What is the correct next step when an exception occurs?', options: ['Proceed without recording', 'Follow documented escalation procedure', 'Leave for next shift'], correctIndex: 1 };
      case 'attachment':
        return { ...base, title: 'Reference Document', body: 'Attach quick-reference sheet or external SOP link.', mediaMeta: 'Reference PDF · Demo Attachment' };
      case 'ack':
        return { ...base, title: 'Completion Confirmation', body: 'I confirm that I have read and understood all steps in this module.' };
      default:
        return { ...base, title: 'Content Block', body: '' };
    }
  }

  /* ------------------------------------------------------------------ */
  /* Modules: a template/training is a list of chapters, each with blocks */
  /* ------------------------------------------------------------------ */

  /** Normalizes anything into a builder draft: modules metadata + a flat block list carrying moduleId. */
  function normalizeDraft(entity) {
    const modules = TrainingModel.normalizeModules(entity);
    const blocks = modules.flatMap(m => m.blocks.map(blk => ({ ...blk, moduleId: m.id })));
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
      title: m.title || `Module ${i + 1}`,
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
      else modules.push({ id: 'mod_1', title: 'Module 1', description: '', category: source.category || 'Onboarding', order: 0, blocks: stripped });
    }
    return modules;
  }

  /** Deep-clones a template's modules with brand-new module and block ids (assignment snapshot). */
  function cloneTemplateModules(template) {
    return TrainingModel.normalizeModules(template).map((m, i) => ({
      id: Store.uid('mod'),
      title: m.title,
      description: m.description,
      category: m.category,
      order: i,
      blocks: m.blocks.map(blk => ({ ...JSON.parse(JSON.stringify(blk)), id: Store.uid('blk') }))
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
          'Development / Growth',
          isEmployee ? 'My Personal Growth' : 'Employee Growth & Competencies',
          'Skills, goals, milestones, and feedback are stored in Firestore for every employee record.'
        )}
        <div class="card empty-state">
          <strong>No employee profile available yet</strong>
          <span>${isEmployee
            ? 'Your account is not linked to an employee record yet. Ask a workspace admin to link your profile.'
            : 'Add employees in Team Organizer → Members to start tracking growth, skills, and goals.'}</span>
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
        'Development / Growth',
        isEmployee ? 'My Personal Growth' : 'Employee Growth & Competencies',
        isEmployee
          ? 'Track your skills, development goals, completed trainings, and manager feedback.'
          : 'Monitor team skill readiness, training completion, personal goals, and evaluation history.',
        isEmployee
          ? `<button type="button" class="btn secondary" data-route="training">${icon('training', 15)} Open My Training</button>`
          : `<button type="button" class="btn" data-action="open-add-goal" data-emp="${emp.id}">${icon('plus', 15)} Add Development Goal</button>`
      )}

      ${!isEmployee ? `
        <div class="grid-4" style="margin-bottom:16px">
          ${kpiCard('Employees Tracked', state.employees.length, 'Active across departments', 'personnel', 'blue')}
          ${kpiCard('Avg. Training Readiness', `${Math.round(state.employees.reduce((s, e) => s + Store.getEmployeeTrainingProgress(e.id).pct, 0) / Math.max(1, state.employees.length))}%`, 'Assigned modules completed', 'training', 'yellow')}
          ${kpiCard('Active Dev Goals', Object.values(state.growthRecords).reduce((s, r) => s + r.goals.filter(g => g.status !== 'Completed').length, 0), 'In-progress across team', 'growth', 'blue')}
          ${kpiCard('Skill Gaps Flagged', state.employees.filter(e => Store.getEmployeeTrainingProgress(e.id).pct < 50).length, 'Below 50% core training', 'notifications', 'red')}
        </div>
      ` : ''}

      <div class="${isEmployee ? '' : 'split-main'}">
        ${!isEmployee ? `
          <div class="card">
            <div class="card-head">
              <div>
                <h3>Team Development Directory</h3>
                <p>Select an employee to inspect their full development profile</p>
              </div>
              <span class="badge blue">${state.employees.length} profiles</span>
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
                        <small>${esc(e.title)} · ${esc(e.department)}</small>
                      </div>
                    </div>
                    <div style="min-width:110px;text-align:right">
                      <span class="badge ${p.pct === 100 ? 'success' : p.pct < 50 ? 'red' : 'yellow'}">${p.pct}% ready</span>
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
                  <small>${esc(emp.title)} · ${esc(emp.department)} · ${esc(emp.team)}</small>
                </div>
              </div>
              <div class="row">
                <span class="badge blue">${prog.completed}/${prog.total} Trainings</span>
                <span class="badge yellow">${avgSkill}% Avg Skill</span>
                ${(() => {
                  const lvl = Store.computeMemberLevel(emp.id);
                  return `<span class="badge success" title="${lvl.points} points · ${lvl.trainingsCompleted} trainings · ${lvl.tasksCompleted} tasks · ${lvl.skillsAcquired} skills · ${lvl.goalsCompleted} goals · ${lvl.certifications} certifications">Lv ${lvl.level} · ${lvl.intoLevel}/${lvl.needed}</span>`;
                })()}
              </div>
            </div>

            <div class="grid-2">
              <div>
                <h3 style="font-size:14px;margin:0 0 10px">Skills & Competencies</h3>
                ${skills.map(sk => `
                  <div style="margin-bottom:11px">
                    <div class="row between" style="font-size:12.5px;margin-bottom:4px">
                      <span>${esc(sk.name)}</span>
                      <strong>${sk.level}%</strong>
                    </div>
                    <div class="progress ${sk.level >= 80 ? 'success' : sk.level < 55 ? 'yellow' : ''}"><span style="width:${sk.level}%"></span></div>
                  </div>
                `).join('') || '<p style="color:var(--muted);font-size:12.5px">No competencies recorded yet.</p>'}
              </div>

              <div>
                <div class="row between" style="margin-bottom:10px">
                  <h3 style="font-size:14px;margin:0">Personal Development Goals</h3>
                  ${!isEmployee ? `<button type="button" class="btn ghost sm" data-action="open-add-goal" data-emp="${emp.id}">${icon('plus', 13)} Goal</button>` : ''}
                </div>
                ${record.goals.map(g => `
                  <div class="list-row" style="padding:8px 0">
                    <div class="row-meta grow">
                      <strong style="font-size:13px">${esc(g.title)}</strong>
                      <small>Target: ${Store.formatShortDate(g.due)}${g.projectId ? ` · Project: ${esc(((state.projects || []).find(x => x.id === g.projectId) || {}).name || '')}` : ''}${g.field ? ` · Field: ${esc(g.field)}` : ''}${g.skills && g.skills.length ? ` · Skills: ${esc(g.skills.join(', '))}` : ''}${g.trainingId ? ` · Linked to training “${esc((state.trainings.find(x => x.id === g.trainingId) || {}).title || '')}”` : ''}${g.status === 'Completed' && g.completedAt ? ` · Done ${Store.formatShortDate(g.completedAt)}` : ''}</small>
                    </div>
                    ${isEmployee
                      ? `<span class="badge ${g.status === 'Completed' ? 'success' : 'blue'}">${g.status === 'Completed' ? icon('check', 12) : ''} ${esc(g.status)}</span>`
                      : `<button type="button" class="badge ${g.status === 'Completed' ? 'success' : 'blue'}" style="border:0" data-action="toggle-goal-status" data-emp="${emp.id}" data-goal="${g.id}" title="Toggle completion">
                          ${g.status === 'Completed' ? icon('check', 12) : ''} ${esc(g.status)}
                        </button>`}
                  </div>
                `).join('') || '<p style="color:var(--muted);font-size:12.5px">No development goals assigned.</p>'}
              </div>
            </div>
          </div>

          <div class="grid-2">
            <div class="stack">
            <div class="card">
              <div class="card-head">
                <div>
                  <h3>Assigned Learning Progress</h3>
                  <p>Synchronized live with Training completions</p>
                </div>
              </div>
              ${assignedModules.map(t => {
                const done = !!(progressMap[t.id] && progressMap[t.id].completed);
                const progDetail = done
                  ? (progressMap[t.id].completedAt ? ` · Completed ${Store.formatShortDate(progressMap[t.id].completedAt)}` : '')
                  : (t.dueDate ? ` · Due ${Store.formatShortDate(t.dueDate)}` : '');
                return `
                  <div class="list-row">
                    <div class="row-meta grow">
                      <strong>${esc(t.title)}</strong>
                      <small>${esc(t.category)} · ${t.durationMin} min${progDetail}</small>
                    </div>
                    <div class="row">
                      <span class="badge ${done ? 'success' : 'yellow'}">${done ? 'Completed' : 'Pending'}</span>
                      ${!done ? `<button type="button" class="btn sm secondary" data-action="start-training" data-id="${t.id}">Open</button>` : ''}
                    </div>
                  </div>
                `;
              }).join('') || '<div class="empty-state"><strong>No modules assigned yet</strong></div>'}
            </div>

            <div class="card">
              <div class="card-head">
                <div>
                  <h3>Development History</h3>
                  <p>Training completions, goals, feedback, and tasks recorded across Worksemble</p>
                </div>
                <span class="badge blue">${empLog.length} entries</span>
              </div>
              ${empLog.slice(0, 6).map(a => {
                const lm = LOG_META[a.type] || LOG_META.team;
                return `
                  <div class="list-row" style="padding:9px 0">
                    <div class="row">
                      <span class="kpi-icon" style="width:28px;height:28px;border-radius:8px">${icon(lm.icon, 14)}</span>
                      <div class="row-meta">
                        <strong style="font-size:12.5px">${esc(a.text)}</strong>
                        <small>${Store.formatShortDate(a.date)}</small>
                      </div>
                    </div>
                    <span class="badge ${lm.cls}">${esc(lm.label)}</span>
                  </div>
                `;
              }).join('') || '<div class="empty-state" style="padding:20px 10px"><span>No history recorded yet.</span></div>'}
            </div>
            </div>

            <div class="card">
              <div class="card-head">
                <div>
                  <h3>Milestones & Evaluation Notes</h3>
                  <p>Achievements and coaching history</p>
                </div>
                ${!isEmployee ? `<button type="button" class="btn sm secondary" data-action="open-add-feedback" data-emp="${emp.id}">${icon('plus', 13)} Feedback</button>` : ''}
              </div>
              <div class="filter-pills" style="margin-bottom:12px">
                ${record.milestones.map(m => `<span class="badge yellow">${icon('award', 12)} ${esc(m)}</span>`).join('')}
              </div>
              ${record.feedback.map(f => `
                <div style="padding:10px 12px;background:var(--soft);border-radius:10px;margin-bottom:8px;font-size:12.5px">
                  <div class="row between" style="margin-bottom:4px;color:var(--muted);font-size:11.5px">
                    <strong>${esc(f.author)}</strong>
                    <span>${Store.formatShortDate(f.date)}</span>
                  </div>
                  ${esc(f.note)}
                </div>
              `).join('') || '<p style="color:var(--muted);font-size:12.5px">No evaluation notes logged yet.</p>'}
            </div>
          </div>

          ${!isEmployee ? `
            ${isCloudManager ? `
              <div class="callout" style="margin-bottom:0">
                ${icon('lock', 18)}
                <div>
                  <strong>HR &amp; Compensation Record — Admin Only</strong>
                  <div style="margin-top:3px">Compensation notes are stored in a separate admin-only collection and are not readable by managers, employees, or other roles.</div>
                </div>
              </div>
            ` : `
              <div class="callout red">
                ${icon('lock', 18)}
                <div>
                  <strong>Access-Controlled HR &amp; Compensation Record (Admin Only)</strong>
                  <div style="margin-top:3px">${esc(record.adminCompensationNote || 'No compensation review note logged.')}</div>
                  <div style="font-size:11.5px;color:var(--muted);margin-top:4px">${state.cloudMode
                    ? 'Privacy control: only workspace owners and admins can read this record. Firestore security rules reject manager and employee reads.'
                    : 'Privacy control: This section is strictly hidden when switching to the Employee experience.'}</div>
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
        'Development / Templates',
        'Reusable Process & Training Templates',
        'Browse industry-ready blueprints, preview their modular blocks, edit or duplicate them, or assign directly to teams.',
        `<button type="button" class="btn" data-action="new-training-blank">${icon('plus', 15)} Build Custom Module</button>`
      )}

      <div class="row between wrap" style="margin-bottom:16px">
        <div class="filter-pills">
          ${industries.map(ind => `
            <button type="button" class="pill-btn ${filter === ind ? 'active' : ''}" data-action="filter-templates" data-industry="${esc(ind)}">${esc(ind)}${ind === 'All' ? ` (${templates.length})` : ''}</button>
          `).join('')}
        </div>
        <span class="badge blue">${filtered.length} template${filtered.length === 1 ? '' : 's'} shown</span>
      </div>

      <div class="grid-2">
        ${filtered.map(tpl => `
          <div class="card">
            <div class="row between" style="margin-bottom:10px">
              <span class="badge yellow">${esc(tpl.industry)}</span>
              <span class="badge">${esc(tpl.type)} · ${tpl.durationMin} min</span>
            </div>
            <h3 style="margin:0 0 6px;font-size:16px">${esc(tpl.title)}</h3>
            <p style="margin:0 0 14px;color:var(--muted);font-size:13px">${esc(tpl.summary)}</p>
            <div style="padding:10px 12px;background:var(--bg);border:1px solid var(--border);border-radius:10px;margin-bottom:14px">
              <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:var(--muted);margin-bottom:6px">Included Content Blocks (${tpl.blocks.length})</div>
              <div class="filter-pills">
                ${tpl.blocks.map(b => {
                  const meta = BLOCK_TYPES.find(x => x.type === b.type);
                  return `<span class="badge blue">${esc(meta ? meta.label : b.type)}</span>`;
                }).join('')}
              </div>
            </div>
            <div class="row wrap" style="gap:8px">
              <button type="button" class="btn secondary sm" data-action="preview-template" data-id="${tpl.id}">${icon('eye', 14)} Preview</button>
              <button type="button" class="btn secondary sm" data-action="edit-template" data-id="${tpl.id}">${icon('edit', 14)} Edit</button>
              <button type="button" class="btn sm" data-action="duplicate-template" data-id="${tpl.id}">${icon('copy', 14)} Duplicate & Customize</button>
              <button type="button" class="btn yellow sm" data-action="open-assign-template" data-id="${tpl.id}">${icon('send', 14)} Assign to Team</button>
              <button type="button" class="btn danger sm" data-action="delete-template" data-id="${tpl.id}" title="Delete template" aria-label="Delete template: ${esc(tpl.title)}">${icon('trash', 14)}</button>
            </div>
          </div>
        `).join('') || `<div class="card empty-state" style="grid-column:1/-1"><strong>No templates in this category yet.</strong></div>`}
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
        'Development / Training',
        isEmployee ? 'My Assigned Training' : 'Modular Training Studio & Library',
        isEmployee
          ? 'Interactive micro-learning modules with checklists, media blocks, and knowledge checks.'
          : 'Build structured, interactive learning modules from modular content blocks and publish them to teams.',
        isEmployee
          ? ''
          : `<button type="button" class="btn secondary" data-route="templates">${icon('templates', 15)} From Template</button>
             <button type="button" class="btn" data-action="new-training-blank">${icon('plus', 15)} Create Training</button>`
      )}

      ${!isEmployee ? `
        <div class="ws-hero" style="margin-bottom:18px">
          <div>
            <span class="badge yellow">Visual Modular Builder</span>
            <h2>Replace static PDFs with interactive, step-by-step learning blocks.</h2>
            <p>Combine formatted text, media clips, checklists, quizzes, and sign-off confirmations in minutes — then preview the employee experience before publishing.</p>
          </div>
          <button type="button" class="btn yellow" data-action="new-training-blank">${icon('plus', 15)} Open Content Builder</button>
        </div>

        <div class="row between wrap" style="margin-bottom:16px">
          <div class="tabs">
            <button type="button" class="tab-btn ${filter === 'all' ? 'active' : ''}" data-action="filter-trainings" data-filter="all">All (${state.trainings.length})</button>
            <button type="button" class="tab-btn ${filter === 'published' ? 'active' : ''}" data-action="filter-trainings" data-filter="published">Published (${state.trainings.filter(t => t.status === 'published').length})</button>
            <button type="button" class="tab-btn ${filter === 'draft' ? 'active' : ''}" data-action="filter-trainings" data-filter="draft">Drafts (${state.trainings.filter(t => t.status === 'draft').length})</button>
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
            <div class="card">
              <div class="row between" style="margin-bottom:10px">
                <span class="badge blue">${esc(t.category)} · ${esc(t.department)}</span>
                ${isEmployee
                  ? `<span class="badge ${empDone ? 'success' : overdue ? 'red' : inProgress ? 'blue' : 'yellow'}">${empDone ? 'Completed' : overdue ? 'Overdue' : inProgress ? 'In Progress' : 'Assigned'}</span>`
                  : `<span class="badge ${t.status === 'published' ? 'success' : 'red'}">${t.status === 'published' ? 'Published' : 'Draft'}</span>`
                }
              </div>
              <h3 style="margin:0 0 6px;font-size:16px">${esc(t.title)}</h3>
              <p style="margin:0 0 12px;color:var(--muted);font-size:13px">${esc(t.description)}</p>

              <div class="row wrap" style="gap:12px;font-size:12px;color:var(--muted);margin-bottom:12px">
                <span>${icon('list', 13)} ${t.blocks.length} content blocks</span>
                <span>${icon('clock', 13)} ${t.durationMin} min</span>
                ${t.dueDate ? `<span style="${overdue && isEmployee ? 'color:var(--red-ink);font-weight:650' : ''}">${icon('events', 13)} ${overdue && isEmployee ? 'Overdue — was due' : 'Due'} ${Store.formatShortDate(t.dueDate)}</span>` : ''}
                ${!isEmployee ? `<span>${icon('personnel', 13)} ${t.assignedTo.length} assigned (${rate}% completed)</span>` : ''}
              </div>

              ${!isEmployee ? `<div class="progress ${rate === 100 ? 'success' : ''}" style="margin-bottom:14px"><span style="width:${rate}%"></span></div>` : ''}

              <div class="row wrap" style="gap:8px">
                ${isEmployee ? `
                  <button type="button" class="btn sm ${empDone ? 'secondary' : ''}" data-action="start-training" data-id="${t.id}">
                    ${icon('training', 14)} ${empDone ? 'Review Module' : inProgress ? 'Continue Module' : 'Start Module'}
                  </button>
                ` : `
                  <button type="button" class="btn sm" data-action="edit-training" data-id="${t.id}">${icon('edit', 14)} Edit in Builder</button>
                  <button type="button" class="btn sm secondary" data-action="start-training" data-id="${t.id}" data-preview="1">${icon('eye', 14)} Preview Player</button>
                  <button type="button" class="btn sm secondary" data-action="open-training-roster" data-id="${t.id}">${icon('personnel', 14)} Roster</button>
                  ${t.status === 'draft' ? `<button type="button" class="btn sm yellow" data-action="quick-publish-training" data-id="${t.id}">${icon('send', 14)} Publish</button>` : ''}
                  ${canDeleteTraining ? `<button type="button" class="btn sm danger" data-action="delete-training" data-id="${t.id}" title="Delete training module" aria-label="Delete training module: ${esc(t.title)}">${icon('trash', 14)}</button>` : ''}
                `}
              </div>
            </div>
          `;
        }).join('') || `<div class="card empty-state" style="grid-column:1/-1"><strong>No training modules match this view.</strong></div>`}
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
          'Development / Training / Live Preview',
          `Preview: ${draft.title || 'Untitled Module'}`,
          'Testing the exact interactive learning sequence as an employee will experience it. Nothing in Preview Mode is saved.',
          `<button type="button" class="btn secondary" data-action="toggle-builder-preview">${icon('edit', 15)} Back to Editor</button>
           ${!isTplMode ? `<button type="button" class="btn" data-action="publish-builder-training">${icon('send', 15)} Publish & Assign</button>` : ''}`
        )}
        ${renderPlayerSlides(draft, state, true)}
      `;
    }

    const existing = draft.id && state.trainings.some(t => t.id === draft.id);
    return `
      ${pageHeader(
        isTplMode ? 'Development / Templates / Template Editor' : 'Development / Training / Modular Content Builder',
        isTplMode ? 'Edit Reusable Template' : existing ? 'Edit Training Module' : 'Create New Training Module',
        isTplMode
          ? 'Update blocks, category, or duration. Changes apply to future assignments; trainings already created from this template are unaffected.'
          : 'Combine text, media, step guides, checklists, and quizzes. Reorder blocks and preview before publishing.',
        `<button type="button" class="btn secondary" data-action="exit-builder">Cancel</button>
         <button type="button" class="btn secondary" data-action="toggle-builder-preview">${icon('eye', 15)} Preview Employee View</button>
         ${isTplMode
           ? `<button type="button" class="btn" data-action="save-builder-template">${icon('check', 15)} Save Template Changes</button>`
           : `<button type="button" class="btn yellow" data-action="save-builder-as-template">${icon('templates', 15)} Save as Template</button>
              <button type="button" class="btn secondary" data-action="save-builder-draft">Save Draft</button>
              <button type="button" class="btn" data-action="publish-builder-training">${icon('send', 15)} Publish & Assign</button>`
         }`
      )}

      <div class="builder-layout">
        <aside class="card palette-panel">
          <div class="card-head" style="margin-bottom:12px">
            <div>
              <h3>Content Block Palette</h3>
              <p>Click any block to append it to your learning sequence</p>
            </div>
          </div>
          <div class="block-palette-grid">
            ${BLOCK_TYPES.map(bt => `
              <button type="button" class="palette-btn" data-action="builder-add-block" data-type="${bt.type}">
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
                <h3>${isTplMode ? '1. Template Overview' : '1. Module Overview & Assignment'}</h3>
                <p>${isTplMode ? 'Metadata shown when teams browse the reusable template library' : 'Define metadata and select which employees receive this training upon publishing'}</p>
              </div>
              <span class="badge blue">${draft.blocks.length} blocks</span>
            </div>

            <div class="field-block">
              <label class="field-label" for="bld-title">${isTplMode ? 'Template Title' : 'Module Title'}</label>
              <input id="bld-title" class="field" data-builder-meta="title" value="${esc(draft.title)}" placeholder="${isTplMode ? 'e.g., Weekend Shift Handoff Checklist' : 'e.g., Customer Escalation & Safety Standard'}">
            </div>

            <div class="field-block">
              <label class="field-label" for="bld-desc">${isTplMode ? 'Summary' : 'Description'}</label>
              <textarea id="bld-desc" class="field" style="min-height:68px" data-builder-meta="description" placeholder="${isTplMode ? 'What this template covers and when to use it' : 'Brief learning objective for employees'}">${esc(draft.description)}</textarea>
            </div>

            <div class="field-row">
              <div class="field-block">
                <label class="field-label" for="bld-cat">${isTplMode ? 'Template Category' : 'Category'}</label>
                <select id="bld-cat" class="field" data-builder-meta="category">
                  ${CATEGORIES.map(c => `<option value="${esc(c)}" ${draft.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
                </select>
              </div>
              ${isTplMode ? `
                <div class="field-block">
                  <label class="field-label" for="bld-industry">Industry</label>
                  <select id="bld-industry" class="field" data-builder-meta="industry">
                    ${INDUSTRIES.map(ind => `<option value="${esc(ind)}" ${draft.industry === ind ? 'selected' : ''}>${esc(ind)}</option>`).join('')}
                  </select>
                </div>
              ` : `
                <div class="field-block">
                  <label class="field-label" for="bld-dept">Target Department</label>
                  <select id="bld-dept" class="field" data-builder-meta="department">
                    <option value="All Departments" ${draft.department === 'All Departments' ? 'selected' : ''}>All Departments</option>
                    ${state.organization.departments.map(d => `<option value="${esc(d)}" ${draft.department === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}
                  </select>
                </div>
              `}
            </div>

            <div class="field-row">
              <div class="field-block" style="margin-bottom:0">
                <label class="field-label" for="bld-duration">Estimated Duration (minutes)</label>
                <input id="bld-duration" type="number" min="1" max="240" class="field" data-builder-meta="durationMin" value="${Number(draft.durationMin) || 5}">
              </div>
              ${isTplMode ? '<div></div>' : `
                <div class="field-block" style="margin-bottom:0">
                  <label class="field-label" for="bld-due">Complete By (optional)</label>
                  <input id="bld-due" type="date" class="field" data-builder-meta="dueDate" value="${esc(draft.dueDate || '')}">
                </div>
              `}
            </div>

            ${isTplMode ? `
              <div class="callout" style="margin-top:14px">
                ${icon('templates', 18)}
                <div><strong>Reusable template.</strong> Changes here never alter trainings that were already created from it.</div>
              </div>
            ` : `
              <div class="field-block" style="margin-top:14px">
                <label class="field-label" for="bld-skill">Skill developed (updates Growth when an employee completes this module)</label>
                <input id="bld-skill" class="field" list="bld-skill-options" data-builder-meta="skillName" value="${esc(draft.skillName || '')}" placeholder="e.g., Service Recovery (defaults to the category)">
                <datalist id="bld-skill-options">
                  ${Array.from(new Set([...(window.Worksemble.Catalog ? window.Worksemble.Catalog.SKILLS : []), ...Store.getAllMemberSkills()]))
                    .map(s => `<option value="${esc(s)}"></option>`).join('')}
                </datalist>
              </div>

              <div class="field-block" style="margin-bottom:0">
                <div class="row between wrap" style="margin-bottom:8px">
                  <span class="field-label" style="margin:0">Assign to Employees (${draft.assignedTo.length} selected)</span>
                  <select class="field" style="max-width:270px;min-height:34px;padding:6px 10px;font-size:12.5px" data-action="builder-assign-group" aria-label="Assign by department, team, or all employees">
                    <option value="">+ Add department, team, or all…</option>
                    <option value="all">All employees</option>
                    <option value="clear">Clear selection</option>
                    ${state.organization.departments.map(d => `<option value="dept:${esc(d)}">Department: ${esc(d)}</option>`).join('')}
                    ${state.organization.teams.map(t => `<option value="team:${esc(t)}">Team: ${esc(t)}</option>`).join('')}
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

          <div>
            <div class="row between wrap" style="margin-bottom:10px">
              <h3 style="margin:0;font-size:15px">2. Modules (${modules.length})</h3>
              <button type="button" class="btn sm secondary" data-action="builder-add-module">${icon('plus', 13)} Add Module</button>
            </div>

            <div class="tabs" style="margin-bottom:12px">
              ${modules.map(mod => `
                <button type="button" class="tab-btn ${mod.id === activeModuleId ? 'active' : ''}" data-action="builder-select-module" data-id="${mod.id}">
                  ${esc(mod.title || 'Untitled')} · ${draft.blocks.filter(blk => blk.moduleId === mod.id).length}
                </button>
              `).join('')}
            </div>

            ${activeModule ? `
              <div class="card compact">
                <div class="field-row">
                  <div class="field-block">
                    <label class="field-label">Module title</label>
                    <input class="field" data-module-id="${activeModule.id}" data-module-meta="title" value="${esc(activeModule.title || '')}" placeholder="e.g., Day 1 · Orientation">
                  </div>
                  <div class="field-block">
                    <label class="field-label">Module category</label>
                    <select class="field" data-module-id="${activeModule.id}" data-module-meta="category">
                      ${moduleCategories.map(c => `<option value="${esc(c)}" ${activeModule.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
                    </select>
                  </div>
                </div>
                <div class="field-block">
                  <label class="field-label">Module description</label>
                  <input class="field" data-module-id="${activeModule.id}" data-module-meta="description" value="${esc(activeModule.description || '')}" placeholder="What this chapter covers">
                </div>
                <div class="row wrap">
                  <button type="button" class="btn sm secondary" data-action="builder-move-module" data-id="${activeModule.id}" data-dir="-1">${icon('chevronLeft', 13)} Move up</button>
                  <button type="button" class="btn sm secondary" data-action="builder-move-module" data-id="${activeModule.id}" data-dir="1">Move down ${icon('chevronRight', 13)}</button>
                  <button type="button" class="btn sm danger" data-action="builder-delete-module" data-id="${activeModule.id}">${icon('trash', 13)} Delete module</button>
                </div>
              </div>
            ` : ''}
          </div>

          <div>
            <div class="row between" style="margin-bottom:10px">
              <h3 style="margin:0;font-size:15px">3. Learning Sequence${activeModule ? ` · ${esc(activeModule.title || '')}` : ''} (${moduleBlocks.length} Steps)</h3>
              <span style="font-size:12px;color:var(--muted)">Use Up / Down arrows to rearrange within this module</span>
            </div>

            ${moduleBlocks.map(({ blk, idx }) => renderBuilderBlockCard(blk, idx, draft.blocks.length)).join('') || `
              <div class="card empty-state">
                <strong>No content blocks in this module yet</strong>
                <span>Select a block from the left palette to start building this module.</span>
              </div>
            `}
          </div>
        </div>
      </div>
    `;
  }

  function renderBuilderBlockCard(blk, idx, total) {
    const meta = BLOCK_TYPES.find(b => b.type === blk.type) || BLOCK_TYPES[0];
    const typeClass = blk.type === 'quiz' ? 'type-quiz' : blk.type === 'checklist' ? 'type-checklist' : blk.type === 'ack' ? 'type-ack' : '';

    return `
      <div class="builder-block ${typeClass}">
        <div class="builder-block-head">
          <div class="row">
            <span class="step-badge">${idx + 1}</span>
            <span class="badge blue">${icon(meta.icon, 12)} ${esc(meta.label)}</span>
            <input class="field" style="min-height:32px;padding:4px 9px;width:170px;font-size:12px" data-block-idx="${idx}" data-block-field="section" value="${esc(blk.section || '')}" placeholder="Section name">
          </div>
          <div class="block-actions">
            <button type="button" class="icon-btn" style="width:30px;height:30px" data-action="builder-move-block" data-idx="${idx}" data-dir="-1" ${idx === 0 ? 'disabled' : ''} title="Move Up">${icon('arrowUp', 14)}</button>
            <button type="button" class="icon-btn" style="width:30px;height:30px" data-action="builder-move-block" data-idx="${idx}" data-dir="1" ${idx === total - 1 ? 'disabled' : ''} title="Move Down">${icon('arrowDown', 14)}</button>
            <button type="button" class="icon-btn" style="width:30px;height:30px" data-action="builder-dup-block" data-idx="${idx}" title="Duplicate">${icon('copy', 14)}</button>
            <button type="button" class="icon-btn" style="width:30px;height:30px;color:var(--red)" data-action="builder-del-block" data-idx="${idx}" title="Delete">${icon('trash', 14)}</button>
          </div>
        </div>

        <div class="field-block" style="margin-bottom:10px">
          <input class="field" data-block-idx="${idx}" data-block-field="title" value="${esc(blk.title)}" placeholder="Block heading">
        </div>

        ${blk.type === 'checklist' || blk.type === 'steps' ? `
          <label class="field-label">${blk.type === 'checklist' ? 'Checklist Items (one per line)' : 'Step-by-Step Instructions (one per line)'}</label>
          <textarea class="field" style="min-height:76px" data-block-idx="${idx}" data-block-field="itemsText">${esc((blk.items || []).join('\n'))}</textarea>
        ` : blk.type === 'quiz' ? `
          <div class="field-block" style="margin-bottom:10px">
            <label class="field-label">Question</label>
            <input class="field" data-block-idx="${idx}" data-block-field="question" value="${esc(blk.question || '')}">
          </div>
          <label class="field-label">Answer Options (select radio for correct answer)</label>
          ${(blk.options || ['', '', '']).map((opt, oIdx) => `
            <div class="row" style="margin-bottom:7px">
              <input type="radio" name="correct_${blk.id}" ${blk.correctIndex === oIdx ? 'checked' : ''} data-action="builder-quiz-correct" data-idx="${idx}" data-opt="${oIdx}" aria-label="Mark option ${oIdx + 1} as correct">
              <input class="field" style="min-height:35px" data-block-idx="${idx}" data-block-opt="${oIdx}" value="${esc(opt)}" placeholder="Option ${oIdx + 1}">
            </div>
          `).join('')}
          <div class="field-block" style="margin-top:10px">
            <label class="field-label">Branching (optional) — jump to another block based on the answer</label>
            ${(blk.options || []).map((opt, oIdx) => `
              <div class="row" style="margin-bottom:6px">
                <span style="font-size:12px;min-width:78px">If “${esc(opt || `Option ${oIdx + 1}`)}”</span>
                <select class="field" style="min-height:32px;padding:4px 8px;font-size:12px" data-block-idx="${idx}" data-branch-opt="${oIdx}" aria-label="If “${esc(opt || `Option ${oIdx + 1}`)}” — jump to block">
                  <option value="">Continue in order</option>
                  ${((Store.getState().ui.builderDraft || { blocks: [] }).blocks || []).filter(x => x.id !== blk.id).map(x => `
                    <option value="${x.id}" ${((blk.branches || {})[oIdx] === x.id) ? 'selected' : ''}>→ ${esc(x.title || x.type)}</option>
                  `).join('')}
                </select>
              </div>
            `).join('')}
          </div>
        ` : `
          <textarea class="field" style="min-height:70px" data-block-idx="${idx}" data-block-field="body" placeholder="Block content or media description">${esc(blk.body || '')}</textarea>
          ${Store.getState().cloudMode ? uploader(blk) : ''}
          ${['image', 'video', 'audio', 'attachment'].includes(blk.type) ? `
            <input class="field" style="margin-top:8px;min-height:34px;font-size:12px" data-block-idx="${idx}" data-block-field="mediaMeta" value="${esc(blk.mediaMeta || '')}" placeholder="Media reference or attachment label">
          ` : ''}
        `}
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
        'Development / Training / Interactive Player',
        trn.title,
        `${trn.category} · ${trn.durationMin} min · ${trn.blocks.length} interactive steps`,
        `<button type="button" class="btn secondary" data-action="exit-player">${icon('chevronLeft', 15)} Back to Library</button>`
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
              <span class="badge blue">${esc(trn.category)}</span>
              <span class="badge yellow">${trn.blocks.length} Steps</span>
              ${isPreview ? `<span class="badge red">${icon('eye', 12)} Preview Mode</span>` : ''}
              ${!isPreview && trn.dueDate ? `<span class="badge ${overdue ? 'red' : ''}">${overdue ? 'Overdue — was due' : 'Due'} ${Store.formatShortDate(trn.dueDate)}</span>` : ''}
            </div>
            ${!isPreview && prog.completed ? `<span class="badge success">${icon('check', 12)} Completed ${prog.completedAt ? Store.formatShortDate(prog.completedAt) : ''}</span>` : ''}
          </div>
          <p style="margin:10px 0 0;color:var(--muted);font-size:13.5px">${esc(trn.description)}</p>
          ${isPreview ? `
            <div class="callout" style="margin-top:12px">
              ${icon('eye', 17)}
              <div><strong>Preview Mode.</strong> Checkboxes and quiz answers are scratch-only here — nothing is saved and completion is not recorded. ${state.cloudMode ? 'Employees record completion when they play an assigned module.' : 'Switch to the Employee experience to play for real.'}</div>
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
                    <strong>${esc(blk.mediaMeta || 'Media Resource')}</strong>
                    <div style="font-size:12.5px;color:var(--muted);margin-top:3px">${esc(blk.body)}</div>
                  </div>
                </div>
              ` : ''}

              ${blk.type === 'checklist' ? `
                <div>
                  <div class="row between" style="margin-bottom:4px">
                    <span style="font-size:12px;color:var(--muted)">Check every item to complete this step</span>
                    <span class="badge ${items.length && checkedCount === items.length ? 'success' : 'yellow'}">${checkedCount} of ${items.length} checked</span>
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
                        ${isPicked ? `<span class="quiz-mark">${isCorrect ? '✓ Correct' : '✕ Not quite — try again'}</span>` : ''}
                      </button>
                    `;
                  }).join('')}
                </div>
              ` : ''}

              ${blk.type === 'ack' ? `
                <label class="checklist-item ${ackChecked ? 'ack-done' : ''}" style="background:var(--blue-soft);padding:12px;border-radius:10px">
                  <input type="checkbox" data-action="player-toggle-check" data-key="${ackKey}" ${ackChecked ? 'checked' : ''} ${locked ? 'disabled' : ''}>
                  <span><strong>${esc(blk.body)}</strong>${ackChecked ? '<div style="font-size:11.5px;color:var(--success);margin-top:3px">Acknowledged</div>' : ''}</span>
                </label>
              ` : ''}
            </div>
          `;
        }).join('')}

        ${!isPreview ? `
          <div class="card row between wrap">
            <div>
              <strong>${prog.completed ? 'Module completed' : 'Ready to finish?'}</strong>
              <div style="font-size:12.5px;color:var(--muted)">${prog.completed
                ? (state.cloudMode
                    ? `Completed ${prog.completedAt ? Store.formatDate(prog.completedAt) : ''}. Your completion is saved to your training record. Growth, skills, and linked goals are applied when an owner, admin, or manager opens the workspace.`
                    : `Completed ${prog.completedAt ? Store.formatDate(prog.completedAt) : ''}. Completing again refreshes your record.`)
                : (state.cloudMode
                    ? 'All checklist items, acknowledgments, and the knowledge check are required. Completion is saved immediately; Growth and goal updates sync when an owner, admin, or manager opens the workspace.'
                    : 'All checklist items, acknowledgments, and the knowledge check are required. Completing updates Growth, skills, goals, and team metrics.')}</div>
            </div>
            ${(!prog.completed || !state.cloudMode)
              ? `<button type="button" class="btn" data-action="complete-training" data-id="${trn.id}">
                  ${icon('checkCircle', 16)} ${prog.completed ? 'Refresh Completion' : 'Complete Training'}
                </button>`
              : `<span class="badge success">${icon('check', 12)} Completed</span>`}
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

    const blocks = trn.blocks || [];
    const zoom = Math.min(1.35, Math.max(0.85, Number(state.ui.playerZoom) || 1));
    const index = Math.min(Math.max(0, Number(state.ui.playerIndex) || 0), blocks.length);
    const atFinish = index >= blocks.length;
    const chapter = !atFinish && moduleOf[blocks[index].id]
      ? moduleOf[blocks[index].id]
      : (modules.length ? { module: modules[modules.length - 1], chapter: modules.length } : null);
    const progressPct = blocks.length ? Math.round((Math.min(index, blocks.length) / blocks.length) * 100) : 100;

    const slideForBlock = (blk, idx) => {
      const meta = BLOCK_TYPES.find(b => b.type === blk.type) || BLOCK_TYPES[0];
      const items = blk.items || [];
      const checkedCount = blk.type === 'checklist' ? items.filter((_, i) => checkedMap[`${blk.id}_${i}`]).length : 0;
      const picked = quizDraft[blk.id];
      const ackKey = `ack_${blk.id}`;
      const ackChecked = !!checkedMap[ackKey];
      return `
        <div class="player-slide" style="flex:0 0 100%;min-width:100%;box-sizing:border-box;padding:16px 16px 0">
          <div class="player-block-card" style="zoom:${zoom};margin-bottom:16px">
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
                  <strong>${esc(blk.mediaMeta || 'Media Resource')}</strong>
                  <div style="font-size:12.5px;color:var(--muted);margin-top:3px">${esc(blk.body)}</div>
                </div>
              </div>
            ` : ''}

            ${blk.type === 'checklist' ? `
              <div>
                <div class="row between" style="margin-bottom:4px">
                  <span style="font-size:12px;color:var(--muted)">Check every item to complete this step</span>
                  <span class="badge ${items.length && checkedCount === items.length ? 'success' : 'yellow'}">${checkedCount} of ${items.length} checked</span>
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
                  const branchTarget = blk.branches && blk.branches[oIdx]
                    ? blocks.find(x => x.id === blk.branches[oIdx])
                    : null;
                  return `
                    <button type="button" class="quiz-choice ${cls}" data-action="player-pick-quiz" data-block="${blk.id}" data-opt="${oIdx}" aria-pressed="${isPicked}" ${locked ? 'disabled' : ''}>
                      <span class="step-badge" style="width:22px;height:22px">${'ABCD'[oIdx] || oIdx + 1}</span>
                      <span class="grow">${esc(opt)}</span>
                      ${isPicked ? `<span class="quiz-mark">${isCorrect ? '✓ Correct' : '✕ Not quite — try again'}</span>` : ''}
                      ${branchTarget ? `<span class="badge">${icon('arrowRight', 11)} ${esc(branchTarget.title || 'next')}</span>` : ''}
                    </button>
                  `;
                }).join('')}
              </div>
            ` : ''}

            ${blk.type === 'ack' ? `
              <label class="checklist-item ${ackChecked ? 'ack-done' : ''}" style="background:var(--blue-soft);padding:12px;border-radius:10px">
                <input type="checkbox" data-action="player-toggle-check" data-key="${ackKey}" ${ackChecked ? 'checked' : ''} ${locked ? 'disabled' : ''}>
                <span><strong>${esc(blk.body)}</strong>${ackChecked ? '<div style="font-size:11.5px;color:var(--success);margin-top:3px">Acknowledged</div>' : ''}</span>
              </label>
            ` : ''}
          </div>
        </div>
      `;
    };

    return `
      <div class="player-shell">
        <div class="card" style="margin-bottom:16px">
          <div class="row between wrap">
            <div class="row wrap" style="gap:6px">
              <span class="badge blue">${esc(trn.category)}</span>
              <span class="badge yellow">${blocks.length} Steps</span>
              <span class="badge">${modules.length} Module${modules.length === 1 ? '' : 's'}</span>
              ${isPreview ? `<span class="badge red">${icon('eye', 12)} Preview Mode</span>` : ''}
              ${!isPreview && trn.dueDate ? `<span class="badge ${overdue ? 'red' : ''}">${overdue ? 'Overdue — was due' : 'Due'} ${Store.formatShortDate(trn.dueDate)}</span>` : ''}
            </div>
            ${!isPreview && prog.completed ? `<span class="badge success">${icon('check', 12)} Completed ${prog.completedAt ? Store.formatShortDate(prog.completedAt) : ''}</span>` : ''}
          </div>
          <p style="margin:10px 0 0;color:var(--muted);font-size:13.5px">${esc(trn.description)}</p>
          ${isPreview ? `
            <div class="callout" style="margin-top:12px">
              ${icon('eye', 17)}
              <div><strong>Preview Mode.</strong> Checkboxes and quiz answers are scratch-only here — nothing is saved and completion is not recorded. ${state.cloudMode ? 'Employees record completion when they play an assigned module.' : 'Switch to the Employee experience to play for real.'}</div>
            </div>
          ` : ''}
        </div>

        <div class="card" style="padding:0;overflow:hidden">
          <div class="row between wrap" style="padding:12px 16px;border-bottom:1px solid var(--border);gap:8px">
            <div class="row wrap" style="gap:6px">
              ${chapter ? `<span class="badge blue">${esc(chapter.module.title)}</span><span class="badge">Chapter ${chapter.chapter}/${modules.length}</span>` : ''}
              <span class="badge yellow">${atFinish ? 'Finish' : `Step ${index + 1} of ${blocks.length}`}</span>
            </div>
            <div class="row" style="gap:6px">
              <button type="button" class="icon-btn" data-action="player-zoom" data-dir="-1" title="Zoom out" aria-label="Zoom out">−</button>
              <span style="font-size:12px;min-width:44px;text-align:center">${Math.round(zoom * 100)}%</span>
              <button type="button" class="icon-btn" data-action="player-zoom" data-dir="1" title="Zoom in" aria-label="Zoom in">+</button>
            </div>
          </div>
          <div class="progress" style="margin:0;border-radius:0"><span style="width:${progressPct}%"></span></div>

          <div style="overflow:hidden">
            <div style="display:flex;transition:transform .35s ease;transform:translateX(-${index * 100}%)">
              ${blocks.map(slideForBlock).join('')}
              <div class="player-slide" style="flex:0 0 100%;min-width:100%;box-sizing:border-box;padding:16px">
                <div class="player-block-card" style="min-height:240px;display:flex;flex-direction:column;justify-content:center;gap:14px;margin-bottom:0">
                  ${!isPreview ? `
                    <div>
                      <strong style="font-size:16px">${prog.completed ? 'Module completed' : 'Ready to finish?'}</strong>
                      <div style="font-size:13px;color:var(--muted);margin-top:6px">${prog.completed
                        ? (state.cloudMode
                            ? `Completed ${prog.completedAt ? Store.formatDate(prog.completedAt) : ''}. Your completion is saved to your training record. Growth, skills, and linked goals are applied when an owner, admin, or manager opens the workspace.`
                            : `Completed ${prog.completedAt ? Store.formatDate(prog.completedAt) : ''}. Completing again refreshes your record.`)
                        : (state.cloudMode
                            ? 'All checklist items, acknowledgments, and the knowledge check are required. Completion is saved immediately; Growth and goal updates sync when an owner, admin, or manager opens the workspace.'
                            : 'All checklist items, acknowledgments, and the knowledge check are required. Completing updates Growth, skills, goals, and team metrics.')}</div>
                    </div>
                    ${(!prog.completed || !state.cloudMode)
                      ? `<button type="button" class="btn" data-action="complete-training" data-id="${trn.id}" style="align-self:flex-start">
                          ${icon('checkCircle', 16)} ${prog.completed ? 'Refresh Completion' : 'Complete Training'}
                        </button>`
                      : `<span class="badge success" style="align-self:flex-start">${icon('check', 12)} Completed</span>`}
                  ` : `
                    <div>
                      <strong style="font-size:16px">Preview finished</strong>
                      <div style="font-size:13px;color:var(--muted);margin-top:6px">You reached the end of this module in Preview Mode. Nothing was saved.</div>
                    </div>
                    <button type="button" class="btn secondary" data-action="player-restart" style="align-self:flex-start">${icon('rotate', 15)} Restart Preview</button>
                  `}
                </div>
              </div>
            </div>
          </div>

          <div class="row between wrap" style="padding:12px 16px;border-top:1px solid var(--border);gap:8px">
            <button type="button" class="btn secondary" data-action="player-prev" ${index === 0 ? 'disabled' : ''}>${icon('chevronLeft', 15)} Previous</button>
            <span style="font-size:12px;color:var(--muted)">Use ← / → keys to navigate</span>
            <button type="button" class="btn" data-action="player-next" ${atFinish ? 'disabled' : ''}>${index >= blocks.length - 1 ? 'Finish' : 'Next'} ${icon('arrowRight', 15)}</button>
          </div>
        </div>
      </div>
    `;
  }

  function getMissingRequirements(trn, rec) {
    const missing = [];
    const checked = rec.checkedBlocks || {};
    const answers = rec.quizDraft || {};
    trn.blocks.forEach((blk, idx) => {
      if (blk.type === 'checklist') {
        const items = blk.items || [];
        const unchecked = items.filter((_, i) => !checked[`${blk.id}_${i}`]).length;
        if (unchecked) missing.push(`${unchecked} checklist item${unchecked > 1 ? 's' : ''} in step ${idx + 1} “${blk.title}”`);
      } else if (blk.type === 'ack') {
        if (!checked[`ack_${blk.id}`]) missing.push(`acknowledgment in step ${idx + 1} “${blk.title}”`);
      } else if (blk.type === 'quiz') {
        if (answers[blk.id] === undefined || answers[blk.id] === null) missing.push(`answer to the knowledge check in step ${idx + 1}`);
        else if (answers[blk.id] !== blk.correctIndex) missing.push(`correct answer to the knowledge check in step ${idx + 1}`);
      }
    });
    return missing;
  }

  // Writes completion to state and cascades into Growth (skills, linked goals, milestones, history).
  function completeTraining(state, trn) {
    if (!trn) return { ok: false, message: 'Training module not found.' };
    if (trn.status !== 'published') return { ok: false, message: 'This module is still a draft and cannot be completed.' };
    const emp = Store.getActiveEmployee();
    const rec = Store.ensureProgress(emp.id, trn.id);
    const missing = getMissingRequirements(trn, rec);
    if (missing.length) {
      return { ok: false, message: `Still needed: ${missing[0]}${missing.length > 1 ? ` (+${missing.length - 1} more)` : ''}.` };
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
      if (linkedGoals.length) updates.push(`${linkedGoals.length} linked goal${linkedGoals.length > 1 ? 's' : ''}`);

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
        ? `Completed “${trn.title}”! Growth updated${updates.length ? `: ${updates.join(' + ')}` : ''}.`
        : `“${trn.title}” confirmation refreshed.`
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
    completeTraining
  };
})();
