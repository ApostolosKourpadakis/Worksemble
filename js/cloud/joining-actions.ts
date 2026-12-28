/* What the buttons and forms in joining-view.ts do. */
import { tr } from '../i18n/i18n.ts';
import { acceptRequest, canManage, cancelInvites, cancelRequest, changeRole, createInvite, declineRequest, findInvite, joinWorkspace, linkCode, openInvite, refreshPeople, rememberWorkspace, removeAccess, setLinkCode } from './joining.ts';
import type { AppState, Role } from './joining.ts';
import type { User } from 'firebase/auth';

export interface Tools {
  state: AppState;
  user: User;
  render(): void;
  toast(message: string): void;
  /** Runs a cloud change, shows its result or its error, and draws the screen again. */
  run(task: () => Promise<string>): Promise<void>;
  /** Loads the workspace from the start, for another workspace or after joining one. */
  reload(): void;
}

let busy = false;
/** One change at a time, so that a double press never does something twice. */
async function once(tools: Tools, task: () => Promise<string>) {
  if (busy) return;
  busy = true;
  try { await tools.run(task); } finally { busy = false; }
}

const input = (id: string) => (document.getElementById(id) as HTMLInputElement | null)?.value || '';

export function openWorkspaces(state: AppState, render: () => void): void {
  state.modal = { type: 'workspaces', code: linkCode() };
  render();
}

export async function joiningAction(action: string, el: HTMLElement, tools: Tools): Promise<void> {
  const { state, user, render, toast } = tools;
  const id = el.dataset.id || '';
  const member = state.members.find(other => other.uid === id);
  switch (action) {
    case 'open-workspaces':
      openWorkspaces(state, render);
      return;
    case 'switch-workspace':
      if (id === state.cloud.orgId) state.modal = null;
      else {
        rememberWorkspace(user.uid, id);
        tools.reload();
        return;
      }
      render();
      return;
    case 'open-access':
      state.modal = { type: 'access', id };
      render();
      // Someone may have joined since the page was opened.
      await refreshPeople(state).then(() => { if (state.modal?.type === 'access') render(); }).catch(() => {});
      return;
    case 'open-join-request':
      state.modal = { type: 'join_request', id };
      render();
      return;
    case 'copy-invite':
      await navigator.clipboard.writeText(el.dataset.text || '').then(
        () => toast(tr('Copied. Send it to them.')),
        () => toast(tr('Copying is blocked by the browser. Select the code and copy it yourself.')));
      return;
    case 'create-invite': {
      const current = openInvite(state, id || null);
      const role = (current?.role || input('invite-role') || 'employee') as Role;
      if (current && !confirm(tr('The current code will stop working. Create a new one?'))) return;
      await once(tools, async () => {
        await createInvite(state, id || null, role, current ? !!current.auto : (document.getElementById('invite-auto') as HTMLInputElement | null)?.checked);
        return tr('The code is ready to share.');
      });
      return;
    }
    case 'cancel-invite':
      await once(tools, async () => {
        await cancelInvites(state, id || null);
        return tr('The code no longer works.');
      });
      return;
    case 'remove-access':
      if (!member || !canManage(state, member) || !confirm(tr('Remove access for {0}? They can no longer open this workspace. Their record and history stay.', member.displayName))) return;
      await once(tools, async () => {
        await removeAccess(state, member);
        state.modal = null;
        return tr('{0} no longer has access.', member.displayName);
      });
      return;
    case 'decline-request':
      await once(tools, async () => {
        await declineRequest(state, id);
        state.modal = null;
        return tr('The request was declined.');
      });
      return;
    case 'cancel-join-request':
      await once(tools, async () => {
        if (state.cloud.pending) await cancelRequest(user.uid, state.cloud.pending);
        state.cloud.pending = null;
        return tr('Your request was cancelled.');
      });
      return;
    case 'change-access-role': {
      const role = (el as HTMLSelectElement).value as Role;
      if (!member || role === member.role) return;
      await once(tools, async () => {
        await changeRole(state, member, role);
        return tr('Permission changed.');
      });
    }
  }
}

export async function joiningForm(form: HTMLFormElement, tools: Tools): Promise<boolean> {
  const { state, user, render } = tools;
  const value = (name: string) => String(new FormData(form).get(name) || '').trim();
  if (form.id === 'join-request-form') {
    const request = state.cloud.access.requests.find(other => other.uid === form.dataset.id);
    if (!request) return true;
    const employeeId = value('employeeId') || null;
    const role = value('role') as Role;
    const details = { title: value('title'), department: value('department') };
    await once(tools, async () => {
      await acceptRequest(state, request, employeeId, role, details);
      state.modal = null;
      return tr('{0} has joined the workspace.', request.displayName);
    });
    return true;
  }
  if (form.id !== 'join-workspace-form') return false;
  if (busy) return true;
  busy = true;
  const code = value('code');
  try {
    const invite = await findInvite(code);
    const result = await joinWorkspace(user, invite, null);
    busy = false;
    if (result === 'joined') {
      state.modal = null;
      tools.reload();
    } else {
      state.cloud.pending = { orgId: invite.orgId, orgName: invite.orgName };
      openWorkspaces(state, render);
    }
  } catch (err) {
    busy = false;
    setLinkCode('');
    state.modal = { type: 'workspaces', code, error: (err as { code?: string }).code ? tr('That did not work. Check your connection and try again.') : (err as Error).message };
    render();
  }
  return true;
}
