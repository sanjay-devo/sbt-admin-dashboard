import { useCallback, useState } from 'react';
import { api } from './api';
import { invalidateCounts } from './hooks';
import { useConfirm } from '../context/ConfirmContext';
import { useToast } from '../context/ToastContext';
import type { AccountStatus, ApprovalStatus, InstitutionDoc, InstitutionStatus, Role, UserDoc } from './types';

/** Wraps privileged backend calls with confirmation dialogs, busy state and toasts. */
export function useAdminActions() {
  const confirm = useConfirm();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  const run = useCallback(async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    // Busy is set before the request so the clicked button shows pending state immediately.
    try { await fn(); toast('success', ok); invalidateCounts(); return true; }
    catch (e) { toast('error', e instanceof Error ? e.message : 'Action failed'); return false; }
    finally { setBusy(null); }
  }, [toast]);

  const setInstitutionStatus = useCallback(async (i: InstitutionDoc, status: InstitutionStatus) => {
    const verbs: Record<InstitutionStatus, string> = { active: 'Activate', inactive: 'Deactivate', suspended: 'Suspend' };
    const destructive = status !== 'active';
    const okd = await confirm({
      title: `${verbs[status]} ${i.name}?`,
      message: destructive
        ? `${status === 'suspended' ? 'Suspending' : 'Deactivating'} blocks this institution's administrators, drivers and students from using the Android app until it is re-activated. Existing data is kept.`
        : 'This restores access for the institution and its users.',
      confirmText: verbs[status],
      danger: destructive,
      requireText: status === 'suspended' ? 'SUSPEND' : undefined,
    });
    if (!okd) return false;
    return run('inst:' + i.id, () => api.setInstitutionStatus({ institution_id: i.id, status }), `${i.name} is now ${status}`);
  }, [confirm, run]);

  const setUserStatus = useCallback(async (u: UserDoc, status: AccountStatus) => {
    const destructive = status !== 'active';
    const okd = await confirm({
      title: `${status === 'active' ? 'Activate' : status === 'suspended' ? 'Suspend' : 'Deactivate'} ${u.name || u.email}?`,
      message: destructive ? 'The user will be signed out and blocked from the app (their Firebase Auth account is disabled).' : 'The user will be able to sign in again.',
      confirmText: status === 'active' ? 'Activate' : status === 'suspended' ? 'Suspend' : 'Deactivate',
      danger: destructive,
    });
    if (!okd) return false;
    return run('user:' + u.id, () => api.setUserStatus({ uid: u.id, status }), `Account ${status}`);
  }, [confirm, run]);

  /** For a new Android registration (role `user`) pass `as` = the role + institution to grant on approval. */
  const setApproval = useCallback(async (u: UserDoc, approval_status: ApprovalStatus, as?: { role: Role; institution_id: string | null }) => {
    if (approval_status === 'rejected') {
      const okd = await confirm({ title: `Reject ${u.name || u.email}?`, message: 'The registration will be marked rejected and the account disabled.', confirmText: 'Reject', danger: true });
      if (!okd) return false;
    }
    return run('appr:' + u.id, () => api.setUserApproval({ uid: u.id, approval_status, ...(as ? { role: as.role, institution_id: as.institution_id } : {}) }), approval_status === 'approved' ? 'Registration approved' : 'Registration rejected');
  }, [confirm, run]);

  const setRole = useCallback(async (u: UserDoc, role: Role) => {
    const okd = await confirm({
      title: 'Change role?',
      message: <>Change <b>{u.name || u.email}</b> from <b>{u.role || 'none'}</b> to <b>{role}</b>? {role === 'admin' && 'This grants full platform-wide Main Admin access.'}</>,
      confirmText: 'Change role',
      danger: role === 'admin',
      requireText: role === 'admin' ? 'ADMIN' : undefined,
    });
    if (!okd) return false;
    return run('role:' + u.id, () => api.setUserRole({ uid: u.id, role }), `Role changed to ${role}`);
  }, [confirm, run]);

  const setInstitution = useCallback(async (u: UserDoc, institution_id: string | null, instName?: string) => {
    const okd = await confirm({ title: 'Change institution?', message: <>Move <b>{u.name || u.email}</b> to <b>{instName || 'no institution'}</b>? Their access will be limited to that institution's data.</>, confirmText: 'Move user' });
    if (!okd) return false;
    return run('inst-assign:' + u.id, () => api.setUserInstitution({ uid: u.id, institution_id }), 'Institution assignment updated');
  }, [confirm, run]);

  return { busy, run, setInstitutionStatus, setUserStatus, setApproval, setRole, setInstitution };
}
