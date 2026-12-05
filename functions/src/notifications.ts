import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { assertAdmin, db, now, logActivity, str, oneOf, obj, tokensOf, pushToUsers, channelForType, appDataType } from './helpers';

const AUDIENCES = ['all_institutions', 'selected_institutions', 'selected_users', 'user_group'] as const;
const TYPES = ['general', 'announcement', 'alert', 'maintenance', 'emergency'] as const;
const GROUP_ROLES = ['school', 'driver', 'student'];

function idList(v: unknown, field: string, max: number): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || !x || x.includes('/'))) throw new HttpsError('invalid-argument', `${field} is invalid.`);
  const out = [...new Set(v as string[])];
  if (out.length > max) throw new HttpsError('invalid-argument', `Too many ${field} (max ${max}).`);
  return out;
}

/** Sends FCM push via the Admin SDK (server credentials never reach the browser) and records delivery results. */
export const sendNotification = onCall({ timeoutSeconds: 300, memory: '512MiB' }, async (req) => {
  const caller = await assertAdmin(req);
  const d = obj(req.data);
  const title = str(d.title, 'Title', { min: 3, max: 100 });
  const message = str(d.message, 'Message', { min: 5, max: 1000 });
  const audience = oneOf(d.target_audience, AUDIENCES, 'target_audience');
  const type = oneOf(d.notification_type, TYPES, 'notification_type');
  const institutionIds = idList(d.institution_ids, 'institution_ids', 500);
  const userIds = idList(d.user_ids, 'user_ids', 1000);
  const roles = idList(d.roles, 'roles', 3);
  if (roles.some((r) => !GROUP_ROLES.includes(r))) throw new HttpsError('invalid-argument', 'roles may only contain school, driver, student.');
  if (audience === 'selected_institutions' && !institutionIds.length) throw new HttpsError('invalid-argument', 'Select at least one institution.');
  if (audience === 'selected_users' && !userIds.length) throw new HttpsError('invalid-argument', 'Select at least one user.');
  if (audience === 'user_group' && !roles.length) throw new HttpsError('invalid-argument', 'Select at least one user group.');

  // Resolve recipients server-side (authoritative).
  let docs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
  // Chunks are independent: fetch them in parallel instead of one round-trip after another.
  const chunk = <T,>(arr: T[], n: number) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));
  if (audience === 'selected_users') {
    const parts = await Promise.all(chunk(userIds, 100).map((ids) => db.getAll(...ids.map((id) => db.doc(`users/${id}`)))));
    for (const snaps of parts) docs.push(...(snaps.filter((s) => s.exists) as FirebaseFirestore.QueryDocumentSnapshot[]));
  } else if (institutionIds.length) {
    const parts = await Promise.all(chunk(institutionIds, 30).map((ids) => db.collection('users').where('institution_id', 'in', ids).get()));
    for (const s of parts) docs.push(...s.docs);
  } else {
    const s = roles.length ? await db.collection('users').where('role', 'in', roles).get() : await db.collection('users').where('role', 'in', GROUP_ROLES).get();
    docs = s.docs;
  }
  const recipients = docs.filter((u) => {
    const r = u.get('role');
    if (r === 'admin') return false;
    if ((u.get('status') ?? 'active') !== 'active') return false;
    if (audience !== 'selected_users' && roles.length && !roles.includes(r)) return false;
    return true;
  });

  const ref = db.collection('notifications').doc();
  await ref.set({
    notification_id: ref.id, title, message, target_audience: audience, notification_type: type,
    institution_ids: institutionIds, user_ids: userIds, roles, status: 'queued',
    recipient_count: recipients.length, token_count: 0, success_count: 0, failure_count: 0,
    sent_by: caller.uid, created_at: now(),
  });

  const users = recipients.map((u) => ({ uid: u.id, tokens: tokensOf(u.data()) }));
  let status: 'sent' | 'partial' | 'failed' | 'no_recipients' = 'no_recipients';
  let result = { tokenCount: 0, success: 0, failure: 0, errors: [] as string[] };
  let error: string | null = null;
  try {
    if (users.some((u) => u.tokens.length)) {
      const timeoutMs = Number(process.env.PUSH_TIMEOUT_MS) || 120000;
      result = await Promise.race([
        pushToUsers(users, { title, body: message, data: { type: appDataType(type), notification_type: type, notification_id: ref.id }, highPriority: type === 'emergency' || type === 'alert', channel: channelForType(type) }),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`FCM did not respond within ${timeoutMs / 1000}s`)), timeoutMs)),
      ]);
      status = result.failure === 0 ? 'sent' : result.success === 0 ? 'failed' : 'partial';
      if (result.errors.length) error = result.errors.join(', ');
    }
  } catch (e) {
    status = 'failed';
    error = e instanceof Error ? e.message : String(e);
    result = { tokenCount: users.reduce((n, u) => n + u.tokens.length, 0), success: 0, failure: users.reduce((n, u) => n + u.tokens.length, 0), errors: [] };
  }
  await Promise.all([
    ref.update({ status, token_count: result.tokenCount, success_count: result.success, failure_count: result.failure, error, sent_at: now() }),
    logActivity(caller, 'notification_sent', { institution_id: institutionIds.length === 1 ? institutionIds[0] : null, target_type: 'notification', target_id: ref.id, details: { audience, status, recipients: recipients.length } }),
  ]);
  return { notification_id: ref.id, status, recipient_count: recipients.length, success_count: result.success, failure_count: result.failure };
});
