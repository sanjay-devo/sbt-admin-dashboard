import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { assertAdmin, db, now, logActivity, str, oneOf, obj, EMAIL_RE, PHONE_RE } from './helpers';

function numIn(v: unknown, field: string, min: number, max: number): number {
  const n = Number(v);
  if (!isFinite(n) || n < min || n > max) throw new HttpsError('invalid-argument', `${field} must be between ${min} and ${max}.`);
  return n;
}
const bool = (v: unknown, field: string) => { if (typeof v !== 'boolean') throw new HttpsError('invalid-argument', `${field} must be true/false.`); return v; };

/** Platform settings are stored at /settings/{platform|map|notifications}; only Main Admin can write. */
export const updatePlatformSettings = onCall(async (req) => {
  const caller = await assertAdmin(req);
  const d = obj(req.data);
  const section = oneOf(d.section, ['platform', 'map', 'notifications'] as const, 'section');
  const v = obj(d.values, 'values');
  let values: Record<string, unknown>;
  if (section === 'platform') {
    values = {
      name: str(v.name, 'Platform name', { min: 2, max: 100 }),
      support_email: str(v.support_email, 'Support email', { optional: true, re: EMAIL_RE, max: 150 }),
      support_phone: str(v.support_phone, 'Support phone', { optional: true, re: PHONE_RE }),
      gps_stale_minutes: Math.round(numIn(v.gps_stale_minutes, 'GPS stale threshold', 1, 60)),
    };
  } else if (section === 'map') {
    values = { default_lat: numIn(v.default_lat, 'Latitude', -90, 90), default_lng: numIn(v.default_lng, 'Longitude', -180, 180), default_zoom: Math.round(numIn(v.default_zoom, 'Zoom', 3, 20)) };
  } else {
    values = { notify_on_sos: bool(v.notify_on_sos, 'notify_on_sos'), notify_on_user_registration: bool(v.notify_on_user_registration, 'notify_on_user_registration') };
  }
  await db.doc(`settings/${section}`).set({ ...values, updated_at: now(), updated_by: caller.uid }, { merge: true });
  await logActivity(caller, 'settings_updated', { target_type: 'settings', target_id: section });
  return { ok: true };
});
