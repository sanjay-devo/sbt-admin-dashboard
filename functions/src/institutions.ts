import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { INSTITUTION_STATUSES, INSTITUTION_TYPES } from './config';
import {
  assertAdmin, auth, db, now, logActivity, syncClaims, str, oneOf, obj, getInstitution, genInstitutionId, inviteLink, EMAIL_RE, PHONE_RE, type Caller,
} from './helpers';

function parseInstitution(raw: unknown, partial = false) {
  const v = obj(raw, 'institution');
  const out: Record<string, unknown> = {};
  const opt = { optional: partial };
  if (!partial || v.name !== undefined) out.name = str(v.name, 'Institution name', { min: 3, max: 150, ...opt });
  if (!partial || v.institution_type !== undefined) out.institution_type = oneOf(v.institution_type, INSTITUTION_TYPES, 'Institution type');
  if (!partial || v.email !== undefined) out.email = str(v.email, 'Email', { re: EMAIL_RE, max: 150, ...opt }).toLowerCase();
  if (!partial || v.phone !== undefined) out.phone = str(v.phone, 'Contact number', { re: PHONE_RE, ...opt });
  if (!partial || v.address !== undefined) out.address = str(v.address, 'Address', { min: 5, max: 300, ...opt });
  if (!partial || v.city !== undefined) out.city = str(v.city, 'City', { max: 100, ...opt });
  if (!partial || v.state !== undefined) out.state = str(v.state, 'State', { max: 100, ...opt });
  if (!partial || v.pin_code !== undefined) out.pin_code = str(v.pin_code, 'PIN code', { re: /^[1-9][0-9]{5}$/, ...opt });
  if (!partial || v.contact_person !== undefined) out.contact_person = str(v.contact_person, 'Contact person', { min: 2, max: 120, ...opt });
  if (!partial || v.status !== undefined) out.status = oneOf(v.status ?? 'active', INSTITUTION_STATUSES, 'Status');
  if (v.logo_url !== undefined) {
    const url = str(v.logo_url, 'Logo URL', { optional: true, max: 1000 });
    if (url && !/^https:\/\/(firebasestorage\.googleapis\.com|storage\.googleapis\.com)\//.test(url)) throw new HttpsError('invalid-argument', 'Logo must be uploaded to Firebase Storage.');
    out.logo_url = url;
  }
  return out;
}

/**
 * Creates (or re-uses) an institution administrator account with role "school".
 * No password is set here; the admin receives a secure password-setup link.
 */
export async function upsertInstitutionAdmin(
  caller: Caller,
  institutionId: string,
  institutionType: string,
  admin: { name: string; email: string; phone?: string },
): Promise<{ uid: string; link: string; existing: boolean }> {
  let uid: string;
  let existing = false;
  try {
    const u = await auth.getUserByEmail(admin.email);
    uid = u.uid;
    existing = true;
    const doc = await db.doc(`users/${uid}`).get();
    const role = doc.exists ? doc.get('role') : (u.customClaims?.role as string | undefined);
    if (role === 'admin') throw new HttpsError('failed-precondition', 'This email belongs to a Main Admin and cannot be an institution administrator.');
    if (role === 'driver' || role === 'student') throw new HttpsError('failed-precondition', `This email is already registered as a ${role}. Use a different email for the administrator.`);
    if (role === 'school' && doc.get('institution_id') && doc.get('institution_id') !== institutionId) {
      throw new HttpsError('failed-precondition', 'This email already administers another institution. Reassign it from School Administrators instead.');
    }
    if (u.disabled) await auth.updateUser(uid, { disabled: false });
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    if ((e as { code?: string }).code !== 'auth/user-not-found') throw e;
    const created = await auth.createUser({ email: admin.email, displayName: admin.name, emailVerified: false, disabled: false });
    uid = created.uid;
  }

  const userRef = db.doc(`users/${uid}`);
  const snap = await userRef.get();
  await userRef.set(
    {
      uid,
      name: admin.name,
      email: admin.email,
      phone: admin.phone || '',
      role: 'school',
      institution_id: institutionId,
      institution_type: institutionType,
      status: 'active',
      approval_status: 'approved',
      is_institution_admin: true,
      ...(snap.exists ? {} : { created_at: now(), last_login: null }),
      updated_at: now(),
    },
    { merge: true },
  );
  await syncClaims(uid, { role: 'school', institution_id: institutionId, institution_type: institutionType });

  const instRef = db.doc(`institutions/${institutionId}`);
  const inst = await instRef.get();
  if (!inst.get('admin_uid')) await instRef.update({ admin_uid: uid, updated_at: now() });

  const link = await inviteLink(admin.email);
  await db.collection('invitations').add({ uid, email: admin.email, institution_id: institutionId, invited_by: caller.uid, created_at: now(), type: 'institution_admin' });
  return { uid, link, existing };
}

function parseAdmin(raw: unknown) {
  const a = obj(raw, 'admin');
  return {
    name: str(a.name, 'Administrator name', { min: 2, max: 120 }),
    email: str(a.email, 'Administrator email', { re: EMAIL_RE, max: 150 }).toLowerCase(),
    phone: str(a.phone, 'Administrator phone', { re: PHONE_RE, optional: true }),
  };
}

export const createInstitution = onCall(async (req) => {
  const caller = await assertAdmin(req);
  const data = obj(req.data);
  const fields = parseInstitution(data.institution);
  const admin = data.admin ? parseAdmin(data.admin) : null;

  // Prevent duplicates by email.
  const dup = await db.collection('institutions').where('email', '==', fields.email).limit(1).get();
  if (!dup.empty) throw new HttpsError('already-exists', 'An institution with this email already exists.');

  let id = '';
  for (let i = 0; i < 5 && !id; i++) {
    const candidate = genInstitutionId(fields.institution_type as 'school' | 'college');
    try {
      await db.doc(`institutions/${candidate}`).create({
        ...fields,
        institution_id: candidate,
        logo_url: fields.logo_url ?? '',
        admin_uid: null,
        created_at: now(),
        updated_at: now(),
        created_by: caller.uid,
      });
      id = candidate;
    } catch (e) {
      if ((e as { code?: number }).code !== 6) throw e; // 6 = ALREADY_EXISTS → retry with a new id
    }
  }
  if (!id) throw new HttpsError('internal', 'Could not generate a unique institution ID. Try again.');
  await logActivity(caller, 'institution_created', { institution_id: id, target_type: 'institution', target_id: id, details: { name: fields.name } });

  let result: { uid: string; link: string } | null = null;
  let adminError: string | undefined;
  if (admin) {
    try {
      result = await upsertInstitutionAdmin(caller, id, fields.institution_type as string, admin);
      await logActivity(caller, 'institution_admin_invited', { institution_id: id, target_type: 'user', target_id: result.uid, details: { email: admin.email } });
    } catch (e) {
      // The institution exists; report the admin problem so it can be fixed from School Administrators.
      adminError = e instanceof HttpsError ? e.message : 'Administrator account could not be created.';
    }
  }
  return { institution_id: id, admin_uid: result?.uid, invite_link: result?.link, admin_error: adminError };
});

export const updateInstitution = onCall(async (req) => {
  const caller = await assertAdmin(req);
  const data = obj(req.data);
  const id = str(data.institution_id, 'institution_id');
  const snap = await getInstitution(id);
  const fields = parseInstitution(data.fields, true);
  delete fields.status; // status changes go through setInstitutionStatus (with propagation + audit)
  if (fields.email && fields.email !== snap.get('email')) {
    const dup = await db.collection('institutions').where('email', '==', fields.email).limit(1).get();
    if (!dup.empty && dup.docs[0]!.id !== id) throw new HttpsError('already-exists', 'Another institution already uses this email.');
  }
  await snap.ref.update({ ...fields, updated_at: now() });

  // Keep institution_type consistent on every member (Android uses it to tell school vs college).
  if (fields.institution_type && fields.institution_type !== snap.get('institution_type')) {
    const members = await db.collection('users').where('institution_id', '==', id).get();
    for (let i = 0; i < members.docs.length; i += 400) {
      const batch = db.batch();
      members.docs.slice(i, i + 400).forEach((d) => batch.update(d.ref, { institution_type: fields.institution_type, updated_at: now() }));
      await batch.commit();
    }
    await Promise.all(members.docs.map((d) => syncClaims(d.id, { role: d.get('role'), institution_id: id, institution_type: fields.institution_type as string }).catch(() => undefined)));
  }
  await logActivity(caller, 'institution_updated', { institution_id: id, target_type: 'institution', target_id: id, details: { fields: Object.keys(fields) } });
  return { ok: true };
});

export const setInstitutionStatus = onCall(async (req) => {
  const caller = await assertAdmin(req);
  const data = obj(req.data);
  const id = str(data.institution_id, 'institution_id');
  const status = oneOf(data.status, INSTITUTION_STATUSES, 'status');
  const reason = str(data.reason, 'reason', { optional: true, max: 500 });
  const snap = await getInstitution(id);
  const prev = snap.get('status');
  if (prev === status) return { ok: true };
  await snap.ref.update({ status, status_reason: reason || null, status_changed_at: now(), status_changed_by: caller.uid, updated_at: now() });

  // Force members to refresh tokens so rules re-evaluate institution access immediately.
  if (status !== 'active') {
    const members = await db.collection('users').where('institution_id', '==', id).get();
    await Promise.all(members.docs.map((d) => auth.revokeRefreshTokens(d.id).catch(() => undefined)));
  }
  await logActivity(caller, `institution_${status === 'active' ? 'activated' : status === 'inactive' ? 'deactivated' : 'suspended'}`, {
    institution_id: id, target_type: 'institution', target_id: id, details: { from: prev, to: status, reason },
  });
  return { ok: true };
});

export const inviteInstitutionAdmin = onCall(async (req) => {
  const caller = await assertAdmin(req);
  const data = obj(req.data);
  const id = str(data.institution_id, 'institution_id');
  const inst = await getInstitution(id);
  const admin = parseAdmin(data.admin);
  const r = await upsertInstitutionAdmin(caller, id, inst.get('institution_type'), admin);
  await logActivity(caller, 'institution_admin_invited', { institution_id: id, target_type: 'user', target_id: r.uid, details: { email: admin.email, existing: r.existing } });
  return { uid: r.uid, invite_link: r.link, existing: r.existing };
});

export const assignInstitutionAdmin = onCall(async (req) => {
  const caller = await assertAdmin(req);
  const data = obj(req.data);
  const uid = str(data.uid, 'uid');
  const target = str(data.institution_id, 'institution_id');
  if (uid === caller.uid) throw new HttpsError('failed-precondition', 'You cannot reassign yourself.');
  const userSnap = await db.doc(`users/${uid}`).get();
  if (!userSnap.exists) throw new HttpsError('not-found', 'User not found.');
  if (userSnap.get('role') !== 'school') throw new HttpsError('failed-precondition', 'Only institution administrators (role "school") can be assigned.');
  const inst = await getInstitution(target);
  const prevInst = userSnap.get('institution_id') as string | undefined;

  await userSnap.ref.update({ institution_id: target, institution_type: inst.get('institution_type'), is_institution_admin: true, updated_at: now() });
  await syncClaims(uid, { role: 'school', institution_id: target, institution_type: inst.get('institution_type') });
  await auth.revokeRefreshTokens(uid);
  if (prevInst && prevInst !== target) {
    const prev = await db.doc(`institutions/${prevInst}`).get();
    if (prev.exists && prev.get('admin_uid') === uid) await prev.ref.update({ admin_uid: null, updated_at: now() });
  }
  if (!inst.get('admin_uid')) await inst.ref.update({ admin_uid: uid, updated_at: now() });
  await logActivity(caller, 'institution_admin_reassigned', { institution_id: target, target_type: 'user', target_id: uid, details: { from: prevInst ?? null, to: target } });
  return { ok: true };
});
