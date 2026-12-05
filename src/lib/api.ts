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

export const FUNCTIONS_UNREACHABLE =
  'Server functions not reachable — Cloud Functions are not deployed (or wrong region). Deploy with `firebase deploy --only functions`.';

/**
 * Turns a Firebase callable error into a message an admin can act on.
 * The SDK formats transport failures as "<code> [<httpStatus>]" — e.g. "internal [0]" when the
 * request never reached a function (404 without CORS headers, blocked by CORS, offline) or
 * "not-found [404]". Real HttpsError messages thrown by our functions are kept as-is.
 */
export function friendlyError(e: unknown): string {
  if (e instanceof FunctionsError || (e && typeof e === 'object' && 'code' in e)) {
    const err = e as { code?: string; message?: string };
    const code = (err.code || '').replace('functions/', '');
    const raw = (err.message || '').trim();
    const m = /^(.*?)\s*\[(\d+)\]$/.exec(raw);
    const httpStatus = m ? Number(m[2]) : null;
    const text = (m ? m[1]! : raw).trim();
    // SDK default text = the bare code (or "Backend error status: X") → no server-provided message.
    const generic = !text || text === code || /^Backend error status:/i.test(text) || /^Unknown backend error status/i.test(text) || /^Response is (not valid JSON|missing data)/i.test(text);

    if (httpStatus === 0 || httpStatus === 404) return FUNCTIONS_UNREACHABLE;
    if ((code === 'internal' || code === 'not-found' || code === 'unavailable') && generic) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'You appear to be offline. Check your connection and try again.';
      return FUNCTIONS_UNREACHABLE;
    }
    if (code === 'permission-denied') return generic ? 'You do not have permission for this action.' : text;
    if (code === 'unauthenticated') return generic ? 'Your session has expired. Please sign in again.' : text;
    if (code === 'deadline-exceeded') return 'The server took too long to respond. Please check the result and retry if needed.';
    if (code === 'internal' && !generic) return text;
    if (generic) return code === 'internal' ? 'Unexpected server error. Check the Cloud Functions logs (`firebase functions:log`).' : `Request failed (${code || 'unknown error'}).`;
    return text;
  }
  if (e instanceof Error) {
    if (/Failed to fetch|NetworkError|Load failed/i.test(e.message)) return FUNCTIONS_UNREACHABLE;
    return e.message;
  }
  return 'Something went wrong.';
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
  /** Optional — empty/omitted means no logo (initials placeholder is shown). */
  logo_url?: string | null;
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
