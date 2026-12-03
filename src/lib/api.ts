// Every privileged operation goes through Cloud Functions (see /functions),
// where the caller's admin role is re-verified with the Admin SDK.
import { httpsCallable, FunctionsError } from 'firebase/functions';
import { functions } from './firebase';
import type { AccountStatus, ApprovalStatus, InstitutionStatus, InstitutionType, Role, SosStatus } from './types';

function call<Req, Res>(name: string, timeout = 70000) {
  const fn = httpsCallable<Req, Res>(functions, name, { timeout });
  return async (data: Req): Promise<Res> => {
    try {
      const res = await fn(data);
      return res.data;
    } catch (e) {
      throw new Error(friendlyError(e));
    }
  };
}

export function friendlyError(e: unknown): string {
  if (e instanceof FunctionsError || (e && typeof e === 'object' && 'code' in e)) {
    const err = e as { code?: string; message?: string };
    const code = (err.code || '').replace('functions/', '');
    if (code === 'not-found' && /function/i.test(err.message || '')) return 'Backend function not deployed. Run `firebase deploy --only functions`.';
    if (code === 'internal' && (err.message === 'internal' || !err.message)) return 'Server error or Cloud Functions not deployed yet.';
    if (code === 'permission-denied') return err.message || 'You do not have permission for this action.';
    if (code === 'unauthenticated') return 'Your session has expired. Please sign in again.';
    if (code === 'unavailable') return 'Network unavailable. Check your connection.';
    return err.message || 'Something went wrong.';
  }
  return e instanceof Error ? e.message : 'Something went wrong.';
}

export interface InstitutionInput {
  name: string;
  institution_type: InstitutionType;
  email: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  pin_code: string;
  contact_person: string;
  status: InstitutionStatus;
  logo_url?: string;
}
export interface AdminInput { name: string; email: string; phone?: string }

export const api = {
  recordLogin: call<Record<string, never>, { ok: true; role: Role }>('adminRecordLogin'),
  createInstitution: call<{ institution: InstitutionInput; admin?: AdminInput | null }, { institution_id: string; admin_uid?: string; invite_link?: string; admin_error?: string }>('createInstitution'),
  updateInstitution: call<{ institution_id: string; fields: Partial<InstitutionInput> }, { ok: true }>('updateInstitution'),
  setInstitutionStatus: call<{ institution_id: string; status: InstitutionStatus; reason?: string }, { ok: true }>('setInstitutionStatus'),
  inviteInstitutionAdmin: call<{ institution_id: string; admin: AdminInput }, { uid: string; invite_link: string; existing: boolean }>('inviteInstitutionAdmin'),
  assignInstitutionAdmin: call<{ uid: string; institution_id: string }, { ok: true }>('assignInstitutionAdmin'),
  setAdminAccess: call<{ uid: string; enabled: boolean }, { ok: true }>('setAdminAccess'),
  generatePasswordResetLink: call<{ uid: string }, { link: string; email: string }>('generatePasswordResetLink'),
  setUserStatus: call<{ uid: string; status: AccountStatus }, { ok: true }>('setUserStatus'),
  setUserApproval: call<{ uid: string; approval_status: ApprovalStatus; role?: Role; institution_id?: string | null }, { ok: true }>('setUserApproval'),
  setUserRole: call<{ uid: string; role: Role }, { ok: true }>('setUserRole'),
  setUserInstitution: call<{ uid: string; institution_id: string | null }, { ok: true }>('setUserInstitution'),
  sendNotification: call<
    { title: string; message: string; target_audience: string; institution_ids: string[]; user_ids: string[]; roles: string[]; notification_type: string },
    { notification_id: string; status: string; recipient_count: number; success_count: number; failure_count: number }
  >('sendNotification', 300000),
  updateSosAlert: call<{ alert_id: string; status: SosStatus; note?: string }, { ok: true }>('updateSosAlert'),
  updatePlatformSettings: call<{ section: 'platform' | 'map' | 'notifications'; values: Record<string, unknown> }, { ok: true }>('updatePlatformSettings'),
};
