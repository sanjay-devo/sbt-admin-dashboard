import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onValueCreated } from 'firebase-functions/v2/database';
import { RTDB_REGION } from './config';
import { assertAdmin, db, rtdb, now, logActivity, str, oneOf, obj, pushToUsers, adminRecipients, tokensOf } from './helpers';

const num = (v: unknown) => { const n = typeof v === 'string' ? parseFloat(v) : (v as number); return typeof n === 'number' && isFinite(n) ? n : null; };

/** Mirror every live SOS from Realtime Database into Firestore (permanent record) and alert admins. */
export const onSosCreated = onValueCreated({ ref: '/sos_alerts/{alertId}', region: RTDB_REGION }, async (event) => {
  const id = event.params.alertId;
  const v = (event.data.val() || {}) as Record<string, unknown>;
  const institutionId = (v.institution_id ?? v.institutionId ?? null) as string | null;
  const record = {
    alert_id: id,
    institution_id: institutionId,
    bus_id: (v.bus_id ?? v.busId ?? null) as string | null,
    driver_id: (v.driver_id ?? v.driverId ?? null) as string | null,
    driver_name: typeof (v.driver_name ?? v.driverName) === 'string' ? String(v.driver_name ?? v.driverName).slice(0, 200) : null,
    trip_id: (v.trip_id ?? v.tripId ?? null) as string | null,
    latitude: num(v.latitude ?? v.lat),
    longitude: num(v.longitude ?? v.lng),
    message: typeof v.message === 'string' ? v.message.slice(0, 1000) : null,
    status: 'active',
    created_at: now(),
    raised_at_ms: num(v.created_at ?? v.timestamp) ?? Date.now(),
  };
  // Everything after the mirror write is independent: run it in parallel (was 7 sequential round-trips
  // before the push went out — latency matters most for an SOS).
  // Use the module's pinned RTDB instance (event.data.ref would initialise a second instance → FATAL in the emulator).
  const [, , , prefs, recipients, dept, bus] = await Promise.all([
    db.doc(`sos_alerts/${id}`).set(record, { merge: true }),
    v.status ? null : rtdb.ref(`sos_alerts/${id}`).update({ status: 'active' }),
    logActivity(null, 'sos_raised', { institution_id: institutionId, target_type: 'sos_alert', target_id: id }),
    db.doc('settings/notifications').get(),
    adminRecipients(),
    institutionId ? db.collection('users').where('institution_id', '==', institutionId).where('role', '==', 'school').get() : null,
    record.bus_id ? db.doc(`buses/${record.bus_id}`).get() : null,
  ]);
  if (prefs.exists && prefs.get('notify_on_sos') === false) return;
  dept?.docs.filter((d) => (d.get('status') ?? 'active') === 'active').forEach((d) => recipients.push({ uid: d.id, tokens: tokensOf(d.data()) }));
  let busLabel = record.bus_id || 'a bus';
  if (bus?.exists) busLabel = bus.get('registration_number') || bus.get('bus_number') || busLabel;
  const labelWrite = db.doc(`sos_alerts/${id}`).set({ bus_number: busLabel === 'a bus' ? null : busLabel }, { merge: true }).catch(() => undefined);
  await pushToUsers(recipients, {
    title: 'SOS alert',
    body: `Emergency raised on ${busLabel}${record.driver_name ? ` by ${record.driver_name}` : ''}. Open SBT to respond.`,
    data: { type: 'sos', alert_id: id, ...(record.bus_id ? { bus_id: record.bus_id } : {}), ...(record.trip_id ? { trip_id: record.trip_id } : {}) },
    highPriority: true, channel: 'alerts',
  }).catch(() => undefined);
  await labelWrite;
});

export const updateSosAlert = onCall(async (req) => {
  const caller = await assertAdmin(req);
  const d = obj(req.data);
  const id = str(d.alert_id, 'alert_id');
  if (id.includes('/') || id.includes('.')) throw new HttpsError('invalid-argument', 'alert_id is invalid.');
  const status = oneOf(d.status, ['acknowledged', 'resolved'] as const, 'status');
  const note = str(d.note, 'Resolution note', { optional: status !== 'resolved', min: status === 'resolved' ? 5 : 0, max: 1000 });

  const fsRef = db.doc(`sos_alerts/${id}`);
  const rtRef = rtdb.ref(`sos_alerts/${id}`);
  const [fsSnap, rtSnap] = await Promise.all([fsRef.get(), rtRef.get()]);
  if (!fsSnap.exists && !rtSnap.exists()) throw new HttpsError('not-found', 'Alert not found.');
  const current = (fsSnap.get('status') as string) || (rtSnap.child('status').val() as string) || 'active';
  if (current === 'resolved') throw new HttpsError('failed-precondition', 'This alert is already resolved.');
  if (status === 'acknowledged' && current === 'acknowledged') return { ok: true };

  const fsUpd: Record<string, unknown> = { status, updated_at: now() };
  const rtUpd: Record<string, unknown> = { status };
  if (status === 'acknowledged') { fsUpd.acknowledged_at = now(); fsUpd.acknowledged_by = caller.uid; rtUpd.acknowledged_at = Date.now(); rtUpd.acknowledged_by = caller.uid; }
  if (status === 'resolved') {
    fsUpd.resolved_at = now(); fsUpd.resolved_by = caller.uid; fsUpd.resolution_note = note;
    rtUpd.resolved_at = Date.now(); rtUpd.resolved_by = caller.uid; rtUpd.resolution_note = note;
    if (current === 'active') { fsUpd.acknowledged_at = now(); fsUpd.acknowledged_by = caller.uid; }
  }
  if (!fsSnap.exists && rtSnap.exists()) {
    const v = rtSnap.val() || {};
    Object.assign(fsUpd, { alert_id: id, institution_id: v.institution_id ?? null, bus_id: v.bus_id ?? null, driver_id: v.driver_id ?? null, latitude: num(v.latitude), longitude: num(v.longitude), created_at: now() });
  }
  await fsRef.set(fsUpd, { merge: true });
  if (rtSnap.exists()) await rtRef.update(rtUpd);
  await logActivity(caller, `sos_${status}`, { institution_id: (fsSnap.get('institution_id') as string) ?? (rtSnap.child('institution_id').val() as string) ?? null, target_type: 'sos_alert', target_id: id, details: note ? { note } : {} });
  return { ok: true };
});
