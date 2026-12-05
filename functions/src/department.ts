/**
 * Backend for the SBT Android app's Department / registration flows.
 * "Department" in the app = stored role `school` (school or college; see institution_type).
 */
import { onCall, HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { FIRESTORE_REGION } from './config';
import { auth, db, rtdb, now, logActivity, syncClaims, str, oneOf, obj, getUserDoc, getInstitution, pushToUsers, tokensOf, type Caller } from './helpers';

/** Active, approved department (role `school`) of an active institution. */
async function assertDepartment(req: CallableRequest<unknown>): Promise<Caller & { institution_id: string; institution_type: string | null; name: string }> {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const snap = await db.doc(`users/${req.auth.uid}`).get();
  if (!snap.exists) throw new HttpsError('permission-denied', 'Profile not found.');
  const role = snap.get('role');
  if (role !== 'school' && role !== 'department') throw new HttpsError('permission-denied', 'Department access required.');
  if ((snap.get('status') ?? 'active') !== 'active' || (snap.get('approval_status') ?? 'approved') !== 'approved') throw new HttpsError('permission-denied', 'Your account is not active.');
  const iid = snap.get('institution_id') as string | null;
  if (!iid) throw new HttpsError('failed-precondition', 'No institution is assigned to your account.');
  const inst = await db.doc(`institutions/${iid}`).get();
  if (!inst.exists || (inst.get('status') ?? 'active') !== 'active') throw new HttpsError('failed-precondition', 'Your institution is not active.');
  return { uid: req.auth.uid, email: req.auth.token.email || '', institution_id: iid, institution_type: inst.get('institution_type') ?? null, name: inst.get('name') ?? '' };
}

/** Registration picker: active institutions' public names only. Works without sign-in. */
export const listPublicInstitutions = onCall(async () => {
  const snap = await db.collection('institutions').where('status', '==', 'active').limit(500).get();
  const institutions = snap.docs.map((d) => ({
    institution_id: d.id,
    name: (d.get('name') as string) ?? '',
    institution_type: (d.get('institution_type') as string) ?? 'school',
    city: (d.get('city') as string) ?? '',
  })).sort((a, b) => a.name.localeCompare(b.name));
  return { institutions };
});

/** A pending `user` changes which institution they are requesting to join. */
export const requestInstitution = onCall(async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const id = str(obj(req.data).institution_id, 'institution_id');
  const inst = await getInstitution(id);
  if ((inst.get('status') ?? 'active') !== 'active') throw new HttpsError('failed-precondition', 'That institution is not accepting requests.');
  const me = await getUserDoc(req.auth.uid);
  if (me.get('role') !== 'user' || me.get('approval_status') === 'approved') throw new HttpsError('failed-precondition', 'Only pending registrations can request an institution.');
  await me.ref.update({ requested_institution_id: inst.id, requested_institution_name: inst.get('name') ?? null, approval_status: 'pending', updated_at: now() });
  await logActivity({ uid: req.auth.uid, email: req.auth.token.email || '' }, 'institution_requested', { institution_id: inst.id, target_type: 'user', target_id: req.auth.uid });
  return { ok: true };
});

/** Department approves a pending registration for its own institution as driver or student. */
export const departmentApproveUser = onCall(async (req) => {
  const caller = await assertDepartment(req);
  const d = obj(req.data);
  const uid = str(d.uid, 'uid');
  const role = oneOf(d.role, ['driver', 'student'] as const, 'role');
  if (uid === caller.uid) throw new HttpsError('failed-precondition', 'You cannot approve yourself.');
  const snap = await getUserDoc(uid);
  const cur = snap.get('role');
  const sameInst = snap.get('requested_institution_id') === caller.institution_id || snap.get('institution_id') === caller.institution_id;
  if (!sameInst) throw new HttpsError('permission-denied', 'This request is not for your institution.');
  if (!['user', 'driver', 'student'].includes(cur)) throw new HttpsError('permission-denied', 'Only new registrations, drivers or students can be approved here.');
  if (snap.get('approval_status') === 'approved' && cur === role && snap.get('institution_id') === caller.institution_id) return { ok: true };
  await snap.ref.update({
    role, institution_id: caller.institution_id, institution_type: caller.institution_type,
    approval_status: 'approved', status: 'active', is_institution_admin: false,
    approved_by: caller.uid, approval_updated_at: now(), updated_at: now(),
  });
  await auth.updateUser(uid, { disabled: false }).catch((e) => { if (e.code !== 'auth/user-not-found') throw e; });
  await syncClaims(uid, { role, institution_id: caller.institution_id, institution_type: caller.institution_type });
  await logActivity(caller, 'registration_approved_by_department', { institution_id: caller.institution_id, target_type: 'user', target_id: uid, details: { role } });
  await pushToUsers([{ uid, tokens: tokensOf(snap.data() || {}) }], { title: 'Access approved', body: `You can now use SBT as a ${role} of ${caller.name}.`, data: { type: 'assignment' }, channel: 'general' }).catch(() => undefined);
  return { ok: true };
});

export const departmentRejectUser = onCall(async (req) => {
  const caller = await assertDepartment(req);
  const uid = str(obj(req.data).uid, 'uid');
  const snap = await getUserDoc(uid);
  if (snap.get('role') !== 'user' || snap.get('requested_institution_id') !== caller.institution_id) throw new HttpsError('permission-denied', 'This request is not for your institution.');
  await snap.ref.update({ approval_status: 'rejected', approved_by: caller.uid, approval_updated_at: now(), updated_at: now() });
  await logActivity(caller, 'registration_rejected_by_department', { institution_id: caller.institution_id, target_type: 'user', target_id: uid });
  return { ok: true };
});

/** Department activates/deactivates a driver or student of its own institution. */
export const departmentSetUserStatus = onCall(async (req) => {
  const caller = await assertDepartment(req);
  const d = obj(req.data);
  const uid = str(d.uid, 'uid');
  const status = oneOf(d.status, ['active', 'inactive'] as const, 'status');
  if (uid === caller.uid) throw new HttpsError('failed-precondition', 'You cannot change your own account.');
  const snap = await getUserDoc(uid);
  if (!['driver', 'student'].includes(snap.get('role')) || snap.get('institution_id') !== caller.institution_id) throw new HttpsError('permission-denied', 'You can only manage drivers and students of your institution.');
  if (snap.get('status') === 'suspended') throw new HttpsError('failed-precondition', 'This account was suspended by the Main Admin.');
  await snap.ref.update({ status, updated_at: now() });
  await auth.updateUser(uid, { disabled: status !== 'active' }).catch((e) => { if (e.code !== 'auth/user-not-found') throw e; });
  if (status !== 'active') await auth.revokeRefreshTokens(uid).catch(() => undefined);
  await logActivity(caller, `user_${status === 'active' ? 'activated' : 'deactivated'}_by_department`, { institution_id: caller.institution_id, target_type: 'user', target_id: uid });
  return { ok: true };
});

/** Department → its own institution's students/drivers (optionally one bus). Recorded in /notifications. */
export const sendInstitutionNotification = onCall({ timeoutSeconds: 120 }, async (req) => {
  const caller = await assertDepartment(req);
  const d = obj(req.data);
  const title = str(d.title, 'Title', { min: 3, max: 120 });
  const message = str(d.message, 'Message', { min: 3, max: 1000 });
  const type = oneOf(d.notification_type ?? 'announcement', ['general', 'announcement', 'alert'] as const, 'notification_type');
  const rolesIn = Array.isArray(d.roles) ? d.roles.filter((r): r is string => r === 'student' || r === 'driver') : [];
  const roles = rolesIn.length ? rolesIn : ['student', 'driver'];
  const busId = typeof d.bus_id === 'string' && d.bus_id ? d.bus_id : null;

  const snap = await db.collection('users').where('institution_id', '==', caller.institution_id).get();
  const recipients = snap.docs.filter((u) => roles.includes(u.get('role')) && (u.get('status') ?? 'active') === 'active'
    && (u.get('approval_status') ?? 'approved') === 'approved' && (!busId || u.get('assigned_bus_id') === busId));
  const ref = db.collection('notifications').doc();
  await ref.set({
    title, message, notification_type: type,
    target_audience: busId ? 'selected_users' : 'user_group',
    institution_ids: busId ? [] : [caller.institution_id],
    user_ids: busId ? recipients.map((u) => u.id) : [],
    roles: busId ? [] : roles, bus_id: busId,
    status: 'queued', recipient_count: recipients.length, token_count: 0, success_count: 0, failure_count: 0,
    sent_by: caller.uid, sent_by_role: 'school', created_at: now(),
  });
  if (!recipients.length) { await ref.update({ status: 'no_recipients' }); return { ok: true, notification_id: ref.id, recipient_count: 0 }; }
  const r = await pushToUsers(recipients.map((u) => ({ uid: u.id, tokens: tokensOf(u.data()) })), {
    title, body: message, data: { type: type === 'alert' ? 'alert' : 'announcement', notification_id: ref.id }, channel: type === 'alert' ? 'alerts' : 'announcements',
  }).catch((e) => ({ tokenCount: 0, success: 0, failure: 0, errors: [String(e?.message || e)] }));
  const status = r.tokenCount === 0 ? 'sent' : r.failure === 0 ? 'sent' : r.success === 0 ? 'failed' : 'partial';
  await ref.update({ status, token_count: r.tokenCount, success_count: r.success, failure_count: r.failure, error: r.errors.join(', ') || null });
  await logActivity(caller, 'department_notification_sent', { institution_id: caller.institution_id, target_type: 'notification', target_id: ref.id, details: { recipients: recipients.length } });
  return { ok: true, notification_id: ref.id, recipient_count: recipients.length };
});

/** Trip started / completed → assigned students of that bus + the institution's department users. */
export const onTripWritten = onDocumentWritten({ document: 'trips/{tripId}', region: FIRESTORE_REGION }, async (event) => {
  const before = event.data?.before.exists ? event.data.before.data() : null;
  const after = event.data?.after.exists ? event.data.after.data() : null;
  if (!after) return;
  const norm = (s: unknown) => (s === 'started' || s === 'ongoing' ? 'active' : s === 'ended' ? 'completed' : s);
  const was = norm(before?.status);
  const is = norm(after.status);
  if (was === is || (is !== 'active' && is !== 'completed')) return;
  const iid = after.institution_id as string | undefined;
  const busId = after.bus_id as string | undefined;
  if (!iid || !busId) return;
  // Read only the recipients (department admins + students assigned to this bus) instead of every user of the
  // institution on every trip start/finish. Equality-only filters: served by the (institution_id, role) index.
  const [dept, students] = await Promise.all([
    db.collection('users').where('institution_id', '==', iid).where('role', '==', 'school').get(),
    db.collection('users').where('institution_id', '==', iid).where('role', '==', 'student').where('assigned_bus_id', '==', busId).get(),
  ]);
  const targets = [...dept.docs, ...students.docs].filter((u) => (u.get('status') ?? 'active') === 'active');
  const label = (after.bus_number as string) || busId;
  const started = is === 'active';
  await pushToUsers(targets.map((u) => ({ uid: u.id, tokens: tokensOf(u.data()) })), {
    title: started ? 'Trip started' : 'Trip completed',
    body: started ? `Bus ${label} has started its trip.` : `Bus ${label} has completed its trip.`,
    data: { type: started ? 'trip_started' : 'trip_completed', trip_id: event.params.tripId, bus_id: busId }, channel: 'trips',
  }).catch(() => undefined);
});

/**
 * Mirror each bus's driver assignment into Realtime Database (`bus_assignments/{busId}`), server-written only.
 * RTDB rules cannot read Firestore, so this is how they verify a driver writes live data only for the bus
 * the Department assigned to them (bus_locations / active_trips / driver_status / sos_alerts).
 */
export const onBusWritten = onDocumentWritten({ document: 'buses/{busId}', region: FIRESTORE_REGION }, async (event) => {
  const busId = event.params.busId;
  const after = event.data?.after.exists ? event.data.after.data() : null;
  const ref = rtdb.ref(`bus_assignments/${busId}`);
  if (!after) { await ref.remove(); return; }
  const before = event.data?.before.exists ? event.data.before.data() : null;
  const driverId = typeof after.driver_id === 'string' && after.driver_id ? after.driver_id : null;
  const instId = typeof after.institution_id === 'string' && after.institution_id ? after.institution_id : null;
  const status = typeof after.status === 'string' ? after.status : 'active';
  if (before && before.driver_id === after.driver_id && before.institution_id === after.institution_id && (before.status ?? 'active') === status) return;
  await ref.set({ bus_id: busId, driver_id: driverId, institution_id: instId, status, updated_at: Date.now() });
});
