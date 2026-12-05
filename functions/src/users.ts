import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { ACCOUNT_STATUSES, APPROVAL_STATUSES, FIRESTORE_REGION, ROLES, type Role } from './config';
import { assertAdmin, auth, db, now, logActivity, syncClaims, str, oneOf, obj, getUserDoc, getInstitution, pushToUsers, adminRecipients, tokensOf } from './helpers';

/** Main Admin: verify role server-side and stamp last_login. Also heals a missing admin claim. */
export const adminRecordLogin = onCall(async (req) => {
  const caller = await assertAdmin(req);
  const ref = db.doc(`users/${caller.uid}`);
  // assertAdmin already read users/{uid} (it exists): stamp last_login and heal the claim in parallel.
  await Promise.all([
    ref.update({ last_login: now() }).catch(() => undefined),
    req.auth?.token.role !== 'admin' ? syncClaims(caller.uid, { role: 'admin', institution_id: null, institution_type: null }) : null,
  ]);
  return { ok: true, role: 'admin' };
});

function noSelf(callerUid: string, uid: string) {
  if (callerUid === uid) throw new HttpsError('failed-precondition', 'You cannot change your own account this way.');
}

export const setUserStatus = onCall(async (req) => {
  const caller = await assertAdmin(req);
  const data = obj(req.data);
  const uid = str(data.uid, 'uid');
  const status = oneOf(data.status, ACCOUNT_STATUSES, 'status');
  noSelf(caller.uid, uid);
  const snap = await getUserDoc(uid);
  await snap.ref.update({ status, updated_at: now() });
  await auth.updateUser(uid, { disabled: status !== 'active' }).catch((e) => { if (e.code !== 'auth/user-not-found') throw e; });
  if (status !== 'active') await auth.revokeRefreshTokens(uid).catch(() => undefined);
  await logActivity(caller, `user_${status === 'active' ? 'activated' : status}`, { institution_id: snap.get('institution_id') ?? null, target_type: 'user', target_id: uid, details: { email: snap.get('email') } });
  return { ok: true };
});

export const setAdminAccess = onCall(async (req) => {
  const caller = await assertAdmin(req);
  const data = obj(req.data);
  const uid = str(data.uid, 'uid');
  noSelf(caller.uid, uid);
  if (typeof data.enabled !== 'boolean') throw new HttpsError('invalid-argument', 'enabled must be true or false.');
  const snap = await getUserDoc(uid);
  if (snap.get('role') !== 'school') throw new HttpsError('failed-precondition', 'Not an institution administrator.');
  const status = data.enabled ? 'active' : 'inactive';
  await snap.ref.update({ status, updated_at: now() });
  await auth.updateUser(uid, { disabled: !data.enabled });
  if (!data.enabled) await auth.revokeRefreshTokens(uid);
  await logActivity(caller, data.enabled ? 'institution_admin_access_enabled' : 'institution_admin_access_disabled', { institution_id: snap.get('institution_id') ?? null, target_type: 'user', target_id: uid });
  return { ok: true };
});

export const setUserApproval = onCall(async (req) => {
  const caller = await assertAdmin(req);
  const data = obj(req.data);
  const uid = str(data.uid, 'uid');
  const approval = oneOf(data.approval_status, APPROVAL_STATUSES, 'approval_status');
  noSelf(caller.uid, uid);
  const snap = await getUserDoc(uid);
  const upd: Record<string, unknown> = { approval_status: approval, approved_by: caller.uid, approval_updated_at: now(), updated_at: now() };
  // Android self-registrations arrive as role `user` (no dashboard). Approving one assigns its real role + institution
  // in the same step: `role` (driver|student|school) is required; institution defaults to the one the user requested.
  let role = (snap.get('role') as string | undefined) ?? null;
  let instId = (snap.get('institution_id') as string | undefined) ?? null;
  let instType = (snap.get('institution_type') as string | undefined) ?? null;
  if (approval === 'approved' && (role === 'user' || data.role !== undefined)) {
    role = oneOf(data.role, ['driver', 'student', 'school'] as const, 'role');
    const wanted = (data.institution_id as string | undefined) || instId || (snap.get('requested_institution_id') as string | undefined) || null;
    if (!wanted) throw new HttpsError('failed-precondition', 'Choose an institution for this user before approving.');
    const inst = await getInstitution(str(wanted, 'institution_id'));
    instId = inst.id; instType = (inst.get('institution_type') as string) ?? null;
    Object.assign(upd, { role, institution_id: instId, institution_type: instType, is_institution_admin: role === 'school' });
  }
  if (approval === 'approved' && (!role || role === 'user')) throw new HttpsError('failed-precondition', 'Choose a role (driver or student) before approving.');
  if (approval === 'rejected') upd.status = 'inactive';
  if (approval === 'approved' && snap.get('status') !== 'suspended') upd.status = 'active';
  await snap.ref.update(upd);
  const disabled = approval === 'rejected' || (approval === 'pending' ? false : snap.get('status') === 'suspended');
  await auth.updateUser(uid, { disabled }).catch((e) => { if (e.code !== 'auth/user-not-found') throw e; });
  if (approval === 'approved') {
    // Approval is when the user's role/institution become trusted claims (used by RTDB rules).
    await syncClaims(uid, { role: (role as Role) ?? null, institution_id: role === 'admin' ? null : instId, institution_type: role === 'admin' ? null : instType });
    await pushToUsers([{ uid, tokens: tokensOf(snap.data() || {}) }], { title: 'Access approved', body: 'Your SBT account has been approved.', data: { type: 'assignment' }, channel: 'general' }).catch(() => undefined);
  }
  if (approval === 'rejected') await auth.revokeRefreshTokens(uid).catch(() => undefined);
  await logActivity(caller, `registration_${approval}`, { institution_id: snap.get('institution_id') ?? null, target_type: 'user', target_id: uid, details: { email: snap.get('email'), role } });
  return { ok: true };
});

export const setUserRole = onCall(async (req) => {
  const caller = await assertAdmin(req);
  const data = obj(req.data);
  const uid = str(data.uid, 'uid');
  const role = oneOf(data.role, ROLES, 'role') as Role;
  noSelf(caller.uid, uid);
  const snap = await getUserDoc(uid);
  const prev = snap.get('role');
  if (prev === role) return { ok: true };
  const upd: Record<string, unknown> = { role, updated_at: now() };
  if (role === 'admin') { upd.institution_id = null; upd.institution_type = null; upd.is_institution_admin = false; }
  if (role === 'school') upd.is_institution_admin = true;
  if (prev === 'school' && role !== 'school') {
    upd.is_institution_admin = false;
    const iid = snap.get('institution_id');
    if (iid) {
      const inst = await db.doc(`institutions/${iid}`).get();
      if (inst.exists && inst.get('admin_uid') === uid) await inst.ref.update({ admin_uid: null, updated_at: now() });
    }
  }
  await snap.ref.update(upd);
  await syncClaims(uid, { role, institution_id: role === 'admin' ? null : snap.get('institution_id') ?? null, institution_type: role === 'admin' ? null : snap.get('institution_type') ?? null });
  await auth.revokeRefreshTokens(uid);
  await logActivity(caller, 'user_role_changed', { institution_id: snap.get('institution_id') ?? null, target_type: 'user', target_id: uid, details: { from: prev ?? null, to: role } });
  return { ok: true };
});

export const setUserInstitution = onCall(async (req) => {
  const caller = await assertAdmin(req);
  const data = obj(req.data);
  const uid = str(data.uid, 'uid');
  noSelf(caller.uid, uid);
  const snap = await getUserDoc(uid);
  if (snap.get('role') === 'admin') throw new HttpsError('failed-precondition', 'Main Admins are platform-wide and have no institution.');
  let instId: string | null = null;
  let instType: string | null = null;
  if (data.institution_id) {
    const inst = await getInstitution(str(data.institution_id, 'institution_id'));
    instId = inst.id;
    instType = inst.get('institution_type');
  }
  const prev = snap.get('institution_id') ?? null;
  await snap.ref.update({ institution_id: instId, institution_type: instType, updated_at: now() });
  if (prev && prev !== instId && snap.get('role') === 'school') {
    const old = await db.doc(`institutions/${prev}`).get();
    if (old.exists && old.get('admin_uid') === uid) await old.ref.update({ admin_uid: null, updated_at: now() });
  }
  await syncClaims(uid, { role: snap.get('role') ?? null, institution_id: instId, institution_type: instType });
  await auth.revokeRefreshTokens(uid);
  await logActivity(caller, 'user_institution_changed', { institution_id: instId, target_type: 'user', target_id: uid, details: { from: prev, to: instId } });
  return { ok: true };
});

export const generatePasswordResetLink = onCall(async (req) => {
  const caller = await assertAdmin(req);
  const data = obj(req.data);
  const uid = str(data.uid, 'uid');
  const user = await auth.getUser(uid).catch(() => { throw new HttpsError('not-found', 'Auth account not found.'); });
  if (!user.email) throw new HttpsError('failed-precondition', 'This account has no email address.');
  const [link, doc] = await Promise.all([auth.generatePasswordResetLink(user.email), db.doc(`users/${uid}`).get()]);
  await logActivity(caller, 'password_reset_link_generated', { institution_id: doc.get('institution_id') ?? null, target_type: 'user', target_id: uid });
  return { link, email: user.email };
});

/**
 * New registrations from the Android app: normalise defaults the app may omit and
 * notify Main Admins when approval is required. Never trusts client-written role for privileges —
 * claims are only granted on approval.
 */
export const onUserCreated = onDocumentCreated({ document: 'users/{uid}', region: FIRESTORE_REGION }, async (event) => {
  const snap = event.data;
  if (!snap) return;
  const d = snap.data();
  const fix: Record<string, unknown> = {};
  if (!d.uid) fix.uid = snap.id;
  if (!d.status) fix.status = 'active';
  // Docs created by Cloud Functions always carry approval_status; anything else came from a client and needs approval.
  if (!d.approval_status) fix.approval_status = 'pending';
  if (!d.created_at) fix.created_at = now();
  if (d.institution_id && !d.institution_type) {
    const inst = await db.doc(`institutions/${d.institution_id}`).get();
    if (inst.exists) fix.institution_type = inst.get('institution_type');
  }
  if (Object.keys(fix).length) await snap.ref.update(fix);

  const approval = (fix.approval_status as string) ?? d.approval_status;
  if (approval === 'pending') {
    const requested = (d.institution_id ?? d.requested_institution_id ?? null) as string | null;
    const deptQuery = requested && typeof requested === 'string' && !requested.includes('/')
      ? () => db.collection('users').where('institution_id', '==', requested).where('role', '==', 'school').get()
      : null;
    // Independent steps run in parallel: 2 round-trips instead of 4 (recipients are only read if notifying).
    const [, prefs] = await Promise.all([
      logActivity(null, 'registration_pending', { institution_id: requested, target_type: 'user', target_id: snap.id, details: { role: d.role ?? null, requested_institution_name: d.requested_institution_name ?? null } }),
      db.doc('settings/notifications').get(),
    ]);
    if (prefs.exists ? prefs.get('notify_on_user_registration') !== false : true) {
      const [recipients, dep] = await Promise.all([adminRecipients(), deptQuery ? deptQuery() : null]);
      // The requested institution's Department (role `school`) approves from the Android app.
      dep?.docs.filter((u) => (u.get('status') ?? 'active') === 'active').forEach((u) => recipients.push({ uid: u.id, tokens: tokensOf(u.data()) }));
      const who = d.name || d.email || 'A user';
      const body = d.role === 'user' || !d.role ? `${who} registered and is waiting for approval${d.requested_institution_name ? ` (${d.requested_institution_name})` : ''}.` : `${who} registered as ${d.role}.`;
      await pushToUsers(recipients, { title: 'New registration awaiting approval', body, data: { type: 'registration', uid: snap.id }, channel: 'general' }).catch(() => undefined);
    }
  }
});
