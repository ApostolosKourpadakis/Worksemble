/* Screens for invitations, requests to join, access, and switching between workspaces. */
import { tr, trv, locale } from '../i18n/i18n.ts';
import { canManage, inviteLink, isAdmin, memberOf, openInvite, showCode } from './joining.ts';
import type { AppState, Invite, JoinRequest, Role } from './joining.ts';

interface ScreenTools { esc(text: unknown): string; icon(name: string, size: number): string }
const ui = () => (window as unknown as { Worksemble: { UI: ScreenTools } }).Worksemble.UI;
const esc = (text: unknown) => ui().esc(text);
const icon = (name: string, size: number) => ui().icon(name, size);

export const roleName = (role: Role) =>
  ({ owner: tr('Owner'), admin: tr('Admin'), manager: tr('Manager'), employee: tr('Employee') })[role];
const day = (time: number) => new Date(time).toLocaleDateString(locale(), { day: 'numeric', month: 'long' });

const roleOptions = (roles: Role[], selected: Role) =>
  roles.map(role => `<option value="${role}" ${role === selected ? 'selected' : ''}>${roleName(role)}</option>`).join('');
const roleHint = () => `<p class="access-note">${tr('Employees see their own work. Managers also manage trainings, schedules and tasks.')}</p>`;
const button = (action: string, label: string, { cls = '', id = '', mark = '' } = {}) =>
  `<button type="button" class="btn ${cls}" data-action="${action}" data-id="${esc(id)}">${mark ? icon(mark, 14) : ''} ${label}</button>`;
const foot = (html = '') => `<div class="modal-foot">${button('close-modal', tr('Close'), { cls: 'secondary' })}${html}</div>`;

/** Is a real person behind this employee record? Shown next to the name for everyone who manages people. */
export function accountBadge(state: AppState, employeeId: string): string {
  if (!state.cloudMode) return '';
  const badge = memberOf(state, employeeId) ? ['success', tr('Joined')]
    : openInvite(state, employeeId) ? ['yellow', tr('Invited')] : ['', tr('No account')];
  return `<span class="badge ${badge[0]}">${badge[1]}</span>`;
}

export function accountButton(state: AppState, employeeId: string): string {
  if (!isAdmin(state)) return '';
  return memberOf(state, employeeId) ? button('open-access', tr('Access'), { cls: 'sm secondary', id: employeeId })
    : button('open-access', tr('Invite'), { cls: 'sm', id: employeeId, mark: 'send' });
}

export const teamCodeButton = (state: AppState) => (isAdmin(state) ? button('open-access', tr('Workspace link'), { cls: 'secondary', mark: 'link' }) : '');

/** People waiting to be let in, at the top of the pages where an owner or admin looks first. */
export function requestsBanner(state: AppState): string {
  const requests = isAdmin(state) ? state.cloud.access.requests : [];
  if (!requests.length) return '';
  return `
    <section class="card join-requests" aria-label="${tr('Requests to join')}">
      <strong>${icon('personnel', 16)} ${tr('Requests to join')} · ${requests.length}</strong>
      ${requests.map(request => `
        <div class="row between wrap">
          <div class="row-meta"><strong>${esc(request.displayName)}</strong><small>${esc(request.email)}</small></div>
          ${button('open-join-request', tr('Review'), { cls: 'sm', id: request.uid })}
        </div>`).join('')}
    </section>`;
}

function codeCard(invite: Invite, what: string): string {
  return `
    <div class="invite-code">
      <small>${what}</small>
      <strong data-invite-code>${showCode(invite.code)}</strong>
      <small>${tr('Valid until {0}', day(invite.expires))}</small>
      <div class="row wrap">
        <button type="button" class="btn sm" data-action="copy-invite" data-text="${esc(inviteLink(invite.code))}">${icon('link', 14)} ${tr('Copy link')}</button>
        <button type="button" class="btn sm secondary" data-action="copy-invite" data-text="${showCode(invite.code)}">${icon('copy', 14)} ${tr('Copy code')}</button>
      </div>
    </div>`;
}

type Shell = (title: string, subtitle: string, html: string) => string;

/** One employee's access, or the team code when no employee is given. */
export function accessModal(state: AppState, shell: Shell, employeeId = ''): string {
  if (!isAdmin(state)) return '';
  const invite = openInvite(state, employeeId || null);
  const change = invite ? button('create-invite', tr('New code'), { cls: 'secondary', id: employeeId, mark: 'rotate' })
    + button('cancel-invite', tr('Cancel invitation'), { cls: 'danger', id: employeeId }) : '';

  if (!employeeId) {
    const auto = tr('Whoever has the link or code enters at once, as an employee without a department. You choose their department and work afterwards.');
    const ask = tr('People who use it only send a request. They see nothing until you accept them and choose who they are.');
    return shell(tr('Workspace link'), tr('Share one link with everyone who should join {0}.', state.organization.name), invite ? `
      ${codeCard(invite, invite.auto ? tr('Opens the workspace at once') : tr('Sends you a request first'))}
      <p class="access-note">${invite.auto ? `${auto} ${tr('Create a new code if the link reaches someone it should not.')}` : ask}</p>
      ${foot(change)}` : `
      <div class="join-ways">
        <label class="checklist-item"><input type="radio" name="join-way" id="invite-auto" checked><span><strong>${tr('Let people in at once')}</strong><small>${auto}</small></span></label>
        <label class="checklist-item"><input type="radio" name="join-way"><span><strong>${tr('Ask me first')}</strong><small>${ask}</small></span></label>
      </div>
      ${foot(button('create-invite', tr('Create link'), { mark: 'link' }))}`);
  }

  const employee = state.employees.find(emp => emp.id === employeeId);
  if (!employee) return '';
  const member = memberOf(state, employeeId);
  if (member) {
    const roles: Role[] = state.cloud.membership.role === 'owner' ? ['employee', 'manager', 'admin', 'owner'] : ['employee', 'manager'];
    const manage = canManage(state, member);
    return shell(employee.name, tr('Has joined this workspace'), `
      <div class="row access-person">${icon('checkCircle', 20)}<div class="row-meta"><strong>${esc(member.displayName)}</strong><small>${esc(member.email)}</small></div></div>
      ${manage ? `
        <div class="field-block">
          <label class="field-label" for="access-role">${tr('Permission')}</label>
          <select class="field" id="access-role" data-action="change-access-role" data-id="${esc(member.uid)}">${roleOptions(roles, member.role)}</select>
          ${roleHint()}
        </div>` : `<span class="badge blue">${roleName(member.role)}</span>`}
      ${foot(manage ? button('remove-access', tr('Remove access'), { cls: 'danger', id: member.uid }) : '')}`);
  }
  return shell(tr('Invite {0}', employee.name), tr('Connects a real person to this team member.'), `
    <p class="access-note">${tr('Whoever uses this code becomes {0} here, with the projects, tasks and trainings already assigned. It works once, so send it only to them.', `<strong>${esc(employee.name)}</strong>`)}</p>
    ${invite ? codeCard(invite, roleName(invite.role)) : `
      <div class="field-block">
        <label class="field-label" for="invite-role">${tr('Permission')}</label>
        <select class="field" id="invite-role">${roleOptions(['employee', 'manager'], 'employee')}</select>
        ${roleHint()}
      </div>`}
    ${foot(change || button('create-invite', tr('Create invitation'), { id: employeeId, mark: 'send' }))}`);
}

/** Who is this person? An owner or admin connects them to a team member, or adds a new one. */
export function requestModal(state: AppState, shell: Shell, uid = ''): string {
  const request = isAdmin(state) ? state.cloud.access.requests.find((other: JoinRequest) => other.uid === uid) : undefined;
  if (!request) return '';
  const free = state.employees.filter(emp => !memberOf(state, emp.id));
  const likely = free.find(emp => emp.email.trim().toLowerCase() === request.email);
  return shell(request.displayName, request.email, `
    <form id="join-request-form" data-id="${esc(uid)}">
      <div class="field-block">
        <label class="field-label" for="join-as">${tr('Who is this?')}</label>
        <select class="field" id="join-as" name="employeeId">
          <option value="">${tr('A new team member')}</option>
          ${free.map(emp => `<option value="${esc(emp.id)}" ${emp === likely ? 'selected' : ''}>${esc(emp.name)} · ${esc(emp.department)}</option>`).join('')}
        </select>
        <p class="access-note">${tr('Choose an existing team member to give them the work already assigned to that person.')}</p>
      </div>
      <div class="field-row">
        <div class="field-block">
          <label class="field-label" for="join-title">${tr('Job Position')}</label>
          <input class="field" id="join-title" name="title" maxlength="100" placeholder="${tr('Only for a new team member')}">
        </div>
        <div class="field-block">
          <label class="field-label" for="join-department">${tr('Department')}</label>
          <select class="field" id="join-department" name="department">${state.organization.departments.map(name => `<option value="${esc(name)}">${esc(trv(name))}</option>`).join('')}</select>
        </div>
      </div>
      <div class="field-block">
        <label class="field-label" for="join-role">${tr('Permission')}</label>
        <select class="field" id="join-role" name="role">${roleOptions(['employee', 'manager'], 'employee')}</select>
        ${roleHint()}
      </div>
      <div class="modal-foot">
        ${button('decline-request', tr('Decline'), { cls: 'danger', id: uid })}
        <button type="submit" class="btn">${icon('check', 14)} ${tr('Accept')}</button>
      </div>
    </form>`);
}

/** Every workspace of this person, and a way to join another one. */
export function workspacesModal(state: AppState, shell: Shell): string {
  const { workspaces, pending, orgId } = state.cloud;
  return shell(tr('Your workspaces'), tr('Switch between workspaces or join another one.'), `
    <div class="workspace-list">
      ${workspaces.map(space => `
        <button type="button" class="quiz-choice ${space.orgId === orgId ? 'selected' : ''}" data-action="switch-workspace" data-id="${esc(space.orgId)}" ${space.orgId === orgId ? 'aria-current="true"' : ''}>
          ${icon('building', 18)}<span class="grow"><strong>${esc(space.name || tr('Workspace'))}</strong><small>${roleName(space.role)}</small></span>${space.orgId === orgId ? icon('check', 16) : icon('arrowRight', 16)}
        </button>`).join('')}
      ${pending ? `
        <div class="quiz-choice">${icon('calendar', 18)}<span class="grow"><strong>${esc(pending.orgName)}</strong><small>${tr('Waiting to be accepted')}</small></span>
          ${button('cancel-join-request', tr('Cancel'), { cls: 'sm secondary' })}</div>` : ''}
    </div>
    <form id="join-workspace-form">
      <label class="field-label" for="join-code">${tr('Join with a code')}</label>
      <div class="row">
        <input class="field grow" id="join-code" name="code" value="${esc(state.modal?.code || '')}" placeholder="XXXX-XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false" ${state.modal?.error ? 'aria-invalid="true"' : ''}>
        <button type="submit" class="btn">${tr('Join')}</button>
      </div>
      ${state.modal?.error ? `<p class="access-note is-error" role="alert">${esc(state.modal.error)}</p>` : `<p class="access-note">${tr('Paste the code or the link you were given.')}</p>`}
    </form>
    ${foot()}`);
}
