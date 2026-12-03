import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getDatabase } from 'firebase-admin/database';
import { getMessaging } from 'firebase-admin/messaging';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import type { Role } from './config';

// Pin the default RTDB instance explicitly:
// https://school-bus-tracker-app-sanjay-default-rtdb.firebaseio.com in production.
const projectId = process.env.GCLOUD_PROJECT || JSON.parse(process.env.FIREBASE_CONFIG || '{}').projectId;
if (!getApps().length) initializeApp({ databaseURL: `https://${projectId}-default-rtdb.firebaseio.com` });

export const auth = getAuth();
export const db = getFirestore();
export const rtdb = getDatabase();
export const messaging = getMessaging();
export const now = () => FieldValue.serverTimestamp();
export { FieldValue };

export interface Caller { uid: string; email: string }

/**
 * Trusted admin check. Never relies on anything the browser sends:
 * the verified ID token's custom claim, confirmed against the server-side user record.
 */
export async function assertAdmin(req: CallableRequest<unknown>): Promise<Caller> {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const uid = req.auth.uid;
  const snap = await db.doc(`users/${uid}`).get();
  const docRole = snap.exists ? (snap.get('role') as string | undefined) : undefined;
  const status = snap.exists ? ((snap.get('status') as string | undefined) ?? 'active') : 'active';
  const claimRole = req.auth.token.role as string | undefined;
  if (claimRole !== 'admin' && docRole !== 'admin') throw new HttpsError('permission-denied', 'Main Admin access required.');
  if (claimRole === 'admin' && snap.exists && docRole && docRole !== 'admin') throw new HttpsError('permission-denied', 'Main Admin access required.');
  if (status !== 'active') throw new HttpsError('permission-denied', 'Your admin account is disabled.');
  return { uid, email: req.auth.token.email || '' };
}

export async function logActivity(actor: Caller | null, action: string, opts: { institution_id?: string | null; target_type?: string; target_id?: string; details?: Record<string, unknown> } = {}) {
  await db.collection('activity_logs').add({
    action,
    actor_uid: actor?.uid ?? null,
    actor_email: actor?.email ?? 'system',
    institution_id: opts.institution_id ?? null,
    target_type: opts.target_type ?? null,
    target_id: opts.target_id ?? null,
    details: opts.details ?? {},
    created_at: now(),
  });
}

/** Keep custom claims in sync with the Firestore user doc (used by RTDB/Storage rules and the Android app). */
export async function syncClaims(uid: string, data: { role?: Role | null; institution_id?: string | null; institution_type?: string | null }) {
  const user = await auth.getUser(uid);
  const current = user.customClaims || {};
  await auth.setCustomUserClaims(uid, {
    ...current,
    role: data.role ?? null,
    institution_id: data.institution_id ?? null,
    institution_type: data.institution_type ?? null,
  });
}

/* ---------------- validation ---------------- */
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_RE = /^[+]?[0-9\s-]{10,15}$/;

export function str(v: unknown, field: string, opts: { min?: number; max?: number; optional?: boolean; re?: RegExp } = {}): string {
  if (v === undefined || v === null || v === '') {
    if (opts.optional) return '';
    throw new HttpsError('invalid-argument', `${field} is required.`);
  }
  if (typeof v !== 'string') throw new HttpsError('invalid-argument', `${field} must be text.`);
  const s = v.trim();
  if (opts.min !== undefined && s.length < opts.min) throw new HttpsError('invalid-argument', `${field} is too short.`);
  if (s.length > (opts.max ?? 500)) throw new HttpsError('invalid-argument', `${field} is too long.`);
  if (opts.re && s && !opts.re.test(s)) throw new HttpsError('invalid-argument', `${field} is invalid.`);
  return s;
}

export function oneOf<T extends string>(v: unknown, list: readonly T[], field: string): T {
  if (typeof v !== 'string' || !list.includes(v as T)) throw new HttpsError('invalid-argument', `${field} must be one of: ${list.join(', ')}.`);
  return v as T;
}

export function obj(v: unknown, field = 'data'): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpsError('invalid-argument', `${field} is required.`);
  return v as Record<string, unknown>;
}

export async function getInstitution(id: string) {
  if (!id || typeof id !== 'string' || id.includes('/')) throw new HttpsError('invalid-argument', 'institution_id is invalid.');
  const snap = await db.doc(`institutions/${id}`).get();
  if (!snap.exists) throw new HttpsError('not-found', 'Institution not found.');
  return snap;
}

export async function getUserDoc(uid: string) {
  if (!uid || typeof uid !== 'string' || uid.includes('/')) throw new HttpsError('invalid-argument', 'uid is invalid.');
  const snap = await db.doc(`users/${uid}`).get();
  if (!snap.exists) throw new HttpsError('not-found', 'User not found.');
  return snap;
}

export function genInstitutionId(type: 'school' | 'college'): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += alphabet[Math.floor(Math.random() * alphabet.length)];
  return `${type === 'college' ? 'COL' : 'SCH'}-${s}`;
}

/** Secure invitation: a Firebase password-setup link (no password ever chosen by the Main Admin). */
export async function inviteLink(email: string): Promise<string> {
  return auth.generatePasswordResetLink(email);
}

/** Collect FCM tokens from user docs (supports `fcm_token` string and `fcm_tokens` array). */
export function tokensOf(data: FirebaseFirestore.DocumentData): string[] {
  const out: string[] = [];
  if (typeof data.fcm_token === 'string' && data.fcm_token) out.push(data.fcm_token);
  if (Array.isArray(data.fcm_tokens)) data.fcm_tokens.forEach((t: unknown) => typeof t === 'string' && t && out.push(t));
  return out;
}

/** Android notification channel ids created by the SBT app (must match exactly or Android 8+ drops to a default channel). */
export const FCM_CHANNELS = ['trips', 'alerts', 'announcements', 'general'] as const;
export type FcmChannel = (typeof FCM_CHANNELS)[number];

/** Map a notification/data `type` to the app's channel. SOS/alert/emergency → `alerts` (high importance). */
export function channelForType(type: string | undefined | null): FcmChannel {
  switch (type) {
    case 'sos': case 'alert': case 'emergency': return 'alerts';
    case 'trip_started': case 'trip_completed': case 'trip': return 'trips';
    case 'announcement': case 'maintenance': return 'announcements';
    default: return 'general';
  }
}

/** FCM `data.type` values the Android app understands (contract): admin-only types are folded in. */
export function appDataType(type: string): string {
  if (type === 'emergency') return 'alert';
  if (type === 'maintenance') return 'announcement';
  return type;
}

function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  let t: NodeJS.Timeout | undefined;
  return Promise.race([p, new Promise<never>((_, rej) => { t = setTimeout(() => rej(new Error(msg)), ms); })]).finally(() => clearTimeout(t));
}

/** Send to many tokens in chunks of 500; prunes tokens FCM reports as invalid. */
export async function pushToUsers(
  users: { uid: string; tokens: string[] }[],
  payload: { title: string; body: string; data?: Record<string, string>; highPriority?: boolean; channel?: FcmChannel },
): Promise<{ tokenCount: number; success: number; failure: number; errors: string[] }> {
  const pairs: { uid: string; token: string }[] = [];
  const seen = new Set<string>();
  users.forEach((u) => u.tokens.forEach((t) => { if (!seen.has(t)) { seen.add(t); pairs.push({ uid: u.uid, token: t }); } }));
  let success = 0;
  let failure = 0;
  const errors = new Set<string>();
  const invalid: { uid: string; token: string }[] = [];
  for (let i = 0; i < pairs.length; i += 500) {
    const chunk = pairs.slice(i, i + 500);
    const timeoutMs = Number(process.env.PUSH_TIMEOUT_MS) || 60000;
    const res = await withTimeout(messaging.sendEachForMulticast({
      tokens: chunk.map((p) => p.token),
      notification: { title: payload.title, body: payload.body },
      data: payload.data,
      android: { priority: payload.highPriority ? 'high' : 'normal', notification: { channelId: payload.channel ?? (payload.highPriority ? 'alerts' : channelForType(payload.data?.type)) } }, // channel ids match the Android app
    }), timeoutMs, `FCM did not respond within ${timeoutMs / 1000}s`);
    success += res.successCount;
    failure += res.failureCount;
    res.responses.forEach((r, idx) => {
      if (r.success) return;
      const code = r.error?.code || 'unknown';
      errors.add(code);
      if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') invalid.push(chunk[idx]!);
    });
  }
  // Prune dead tokens so future sends are accurate.
  await Promise.all(invalid.map(async ({ uid, token }) => {
    const ref = db.doc(`users/${uid}`);
    const snap = await ref.get();
    if (!snap.exists) return;
    const upd: Record<string, unknown> = { fcm_tokens: FieldValue.arrayRemove(token) };
    if (snap.get('fcm_token') === token) upd.fcm_token = FieldValue.delete();
    await ref.update(upd).catch(() => undefined);
  }));
  return { tokenCount: pairs.length, success, failure, errors: [...errors] };
}

export async function adminRecipients(): Promise<{ uid: string; tokens: string[] }[]> {
  const snap = await db.collection('users').where('role', '==', 'admin').get();
  return snap.docs.filter((d) => (d.get('status') ?? 'active') === 'active').map((d) => ({ uid: d.id, tokens: tokensOf(d.data()) }));
}
