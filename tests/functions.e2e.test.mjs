// End-to-end test of every Cloud Function against the Emulator Suite (project demo-sbt).
// 1) firebase emulators:start --only auth,firestore,database,functions --project demo-sbt
// 2) FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_DATABASE_EMULATOR_HOST=127.0.0.1:9000 GCLOUD_PROJECT=demo-sbt \
//      node ../functions/scripts/create-admin.mjs admin@sbt.test "Test Admin"   (then set password Admin@12345 in the Auth emulator UI)
// 3) node functions.e2e.test.mjs   (same env vars)
// Note: FCM is not emulated, so sendNotification records status "failed" locally — that is the failure path being verified.
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from 'firebase/auth';
import { getFunctions, connectFunctionsEmulator, httpsCallable } from 'firebase/functions';
import { getFirestore, connectFirestoreEmulator, doc, getDoc, setDoc } from 'firebase/firestore';
import * as adminApp from 'firebase-admin/app';
import { getFirestore as aFs, Timestamp } from 'firebase-admin/firestore';
import { getDatabase as aDb } from 'firebase-admin/database';
import { getAuth as aAuth } from 'firebase-admin/auth';

adminApp.initializeApp({ projectId: 'demo-sbt', databaseURL: 'http://127.0.0.1:9000?ns=demo-sbt-default-rtdb' }, 'adm');
const A = adminApp.getApp('adm');
const afs = aFs(A), adb = aDb(A), aau = aAuth(A);

const app = initializeApp({ apiKey: 'fake', projectId: 'demo-sbt', authDomain: 'x' });
const auth = getAuth(app); connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
const fn = getFunctions(app, 'asia-south1'); connectFunctionsEmulator(fn, '127.0.0.1', 5001);
const db = getFirestore(app); connectFirestoreEmulator(db, '127.0.0.1', 8080);
const call = (n, d) => httpsCallable(fn, n)(d).then((r) => r.data);
let pass = 0, fail = 0;
const ok = (name, cond, extra='') => { cond ? pass++ : fail++; console.log(cond ? '✓' : '✗', name, extra); };
const rejects = async (name, p, code) => { try { await p; ok(name, false, 'did not reject'); } catch (e) { ok(name, !code || e.code === 'functions/' + code, e.code + ' ' + e.message); } };

await signInWithEmailAndPassword(auth, 'admin@sbt.test', 'Admin@12345');
ok('admin login', !!auth.currentUser);
const rl = await call('adminRecordLogin', {}); ok('adminRecordLogin', rl.role === 'admin');

const inst = { name: 'Delhi Public School Bhopal', institution_type: 'school', email: 'dps@sbt.test', phone: '+91 9876543210', address: 'Kolar Road, Bhopal', city: 'Bhopal', state: 'Madhya Pradesh', pin_code: '462042', contact_person: 'R. Sharma', status: 'active' };
const c1 = await call('createInstitution', { institution: inst, admin: { name: 'Ritu Sharma', email: 'ritu@sbt.test', phone: '9876500001' } });
ok('createInstitution + admin invite', /^SCH-[A-Z0-9]{6}$/.test(c1.institution_id) && !!c1.invite_link && !!c1.admin_uid, c1.institution_id);
const c2 = await call('createInstitution', { institution: { ...inst, name: 'LNCT College', institution_type: 'college', email: 'lnct@sbt.test', pin_code: '462021', contact_person: 'A. Jain' } });
ok('createInstitution college (no admin)', /^COL-/.test(c2.institution_id));
await rejects('duplicate institution email rejected', call('createInstitution', { institution: inst }), 'already-exists');
await rejects('invalid PIN rejected', call('createInstitution', { institution: { ...inst, email: 'z@sbt.test', pin_code: '12' } }), 'invalid-argument');
const ri = await afs.doc(`institutions/${c1.institution_id}`).get();
ok('institution doc fields', ri.get('institution_id') === c1.institution_id && ri.get('admin_uid') === c1.admin_uid && ri.get('status') === 'active');
const adminUser = await aau.getUser(c1.admin_uid);
ok('institution admin claims', adminUser.customClaims.role === 'school' && adminUser.customClaims.institution_id === c1.institution_id && adminUser.customClaims.institution_type === 'school');
const adoc = await afs.doc(`users/${c1.admin_uid}`).get();
ok('institution admin user doc', adoc.get('role') === 'school' && adoc.get('approval_status') === 'approved');

await call('updateInstitution', { institution_id: c1.institution_id, fields: { city: 'Bhopal (MP)', contact_person: 'Ritu Sharma' } });
ok('updateInstitution', (await afs.doc(`institutions/${c1.institution_id}`).get()).get('contact_person') === 'Ritu Sharma');
await call('setInstitutionStatus', { institution_id: c2.institution_id, status: 'suspended' });
ok('suspend institution', (await afs.doc(`institutions/${c2.institution_id}`).get()).get('status') === 'suspended');
await call('setInstitutionStatus', { institution_id: c2.institution_id, status: 'active' });
await call('setInstitutionStatus', { institution_id: c2.institution_id, status: 'inactive' });
ok('deactivate institution', (await afs.doc(`institutions/${c2.institution_id}`).get()).get('status') === 'inactive');
await call('setInstitutionStatus', { institution_id: c2.institution_id, status: 'active' });

// Student self-registers (as Android app would) → pending
await signOut(auth);
const sc = await createUserWithEmailAndPassword(auth, 'student1@sbt.test', 'Student@123');
await setDoc(doc(db, 'users', sc.user.uid), { uid: sc.user.uid, name: 'Aarav Patel', email: 'student1@sbt.test', phone: '9000000001', role: 'student', institution_id: c1.institution_id, approval_status: 'pending', status: 'active' });
let blocked = false; try { await setDoc(doc(db, 'users', sc.user.uid), { role: 'admin' }, { merge: true }); } catch { blocked = true; }
ok('student cannot self-promote', blocked);
await rejects('non-admin cannot call createInstitution', call('createInstitution', { institution: { ...inst, email: 'q@sbt.test' } }), 'permission-denied');
await rejects('non-admin cannot change own role', call('setUserRole', { uid: sc.user.uid, role: 'admin' }), 'permission-denied');
await signOut(auth);
await signInWithEmailAndPassword(auth, 'admin@sbt.test', 'Admin@12345');
await new Promise((r) => setTimeout(r, 2500));
ok('onUserCreated normalised student', (await afs.doc(`users/${sc.user.uid}`).get()).get('institution_type') === 'school');

await call('setUserApproval', { uid: sc.user.uid, approval_status: 'approved' });
const sClaims = (await aau.getUser(sc.user.uid)).customClaims;
ok('approve registration → claims', sClaims.role === 'student' && sClaims.institution_id === c1.institution_id);
await call('setUserStatus', { uid: sc.user.uid, status: 'suspended' });
ok('suspend user disables auth', (await aau.getUser(sc.user.uid)).disabled === true);
await call('setUserStatus', { uid: sc.user.uid, status: 'active' });
ok('activate user enables auth', (await aau.getUser(sc.user.uid)).disabled === false);
await rejects('admin cannot change own role', call('setUserRole', { uid: auth.currentUser.uid, role: 'school' }), 'failed-precondition');
await call('setUserRole', { uid: sc.user.uid, role: 'driver' });
ok('change role', (await aau.getUser(sc.user.uid)).customClaims.role === 'driver');
await call('setUserRole', { uid: sc.user.uid, role: 'student' });
await call('setUserInstitution', { uid: sc.user.uid, institution_id: c2.institution_id });
const su = await afs.doc(`users/${sc.user.uid}`).get();
ok('change institution updates type', su.get('institution_id') === c2.institution_id && su.get('institution_type') === 'college');
await call('setUserInstitution', { uid: sc.user.uid, institution_id: c1.institution_id });

const inv = await call('inviteInstitutionAdmin', { institution_id: c2.institution_id, admin: { name: 'Amit Jain', email: 'amit@sbt.test' } });
ok('inviteInstitutionAdmin', !!inv.invite_link && !inv.existing);
await call('assignInstitutionAdmin', { uid: inv.uid, institution_id: c1.institution_id });
ok('reassign admin', (await aau.getUser(inv.uid)).customClaims.institution_id === c1.institution_id);
await call('assignInstitutionAdmin', { uid: inv.uid, institution_id: c2.institution_id });
await call('setAdminAccess', { uid: inv.uid, enabled: false });
ok('deactivate admin access', (await aau.getUser(inv.uid)).disabled);
await call('setAdminAccess', { uid: inv.uid, enabled: true });
const rl2 = await call('generatePasswordResetLink', { uid: inv.uid });
ok('password reset link', /oobCode/.test(rl2.link));

await call('updatePlatformSettings', { section: 'map', values: { default_lat: 23.2599, default_lng: 77.4126, default_zoom: 12 } });
ok('settings saved', (await afs.doc('settings/map').get()).get('default_zoom') === 12);
await rejects('settings validation', call('updatePlatformSettings', { section: 'map', values: { default_lat: 500, default_lng: 1, default_zoom: 3 } }), 'invalid-argument');

// Seed transport data
const drivers = [];
for (const [i, name] of ['Ramesh Kumar', 'Suresh Yadav', 'Mahesh Verma'].entries()) {
  const u = await aau.createUser({ email: `driver${i}@sbt.test`, password: 'Driver@123' });
  const iid = i < 2 ? c1.institution_id : c2.institution_id;
  await afs.doc(`users/${u.uid}`).set({ uid: u.uid, name, email: `driver${i}@sbt.test`, phone: `98000000${i}0`, role: 'driver', institution_id: iid, institution_type: i < 2 ? 'school' : 'college', status: 'active', approval_status: 'approved', created_at: Timestamp.now(), fcm_token: 'fake-token-' + i });
  drivers.push({ uid: u.uid, iid });
}
const now = Date.now();
const buses = [['MP04 AB 1234', 23.2333, 77.4343, 32], ['MP04 CD 5678', 23.2599, 77.4126, 0], ['MP04 EF 9012', 23.2156, 77.3946, 41]];
for (const [i, [reg, lat, lng, spd]] of buses.entries()) {
  const d = drivers[i];
  await afs.doc(`buses/bus${i}`).set({ bus_id: `bus${i}`, registration_number: reg, institution_id: d.iid, driver_id: d.uid, route_id: `route${i}`, capacity: 40, status: 'active', created_at: Timestamp.now() });
  await afs.doc(`routes/route${i}`).set({ route_id: `route${i}`, name: ['Kolar – Campus', 'MP Nagar Loop', 'Ayodhya Bypass'][i], institution_id: d.iid, bus_id: `bus${i}`, stops: [1,2,3,4], status: 'active', created_at: Timestamp.now() });
  await adb.ref(`bus_locations/bus${i}`).set({ latitude: lat, longitude: lng, speed: spd, institution_id: d.iid, driver_id: d.uid, updated_at: i === 1 ? now - 3600e3 : now, trip_id: i === 1 ? null : `trip${i}` });
}
await adb.ref('active_trips/trip0').set({ trip_id: 'trip0', bus_id: 'bus0', driver_id: drivers[0].uid, institution_id: c1.institution_id, route_id: 'route0', start_time: now - 20 * 60e3, status: 'active' });
await adb.ref('active_trips/trip2').set({ trip_id: 'trip2', bus_id: 'bus2', driver_id: drivers[2].uid, institution_id: c2.institution_id, route_id: 'route2', start_time: now - 8 * 60e3, status: 'active' });
for (let k = 0; k < 6; k++) {
  const d = drivers[k % 3];
  await afs.doc(`trips/hist${k}`).set({ trip_id: `hist${k}`, institution_id: d.iid, bus_id: `bus${k % 3}`, driver_id: d.uid, route_id: `route${k % 3}`, start_time: Timestamp.fromMillis(now - (k + 1) * 86400e3), end_time: Timestamp.fromMillis(now - (k + 1) * 86400e3 + 50 * 60e3), status: k === 4 ? 'cancelled' : 'completed', distance: 12.4 + k, path: [{ latitude: 23.23, longitude: 77.43 }, { latitude: 23.24, longitude: 77.42 }, { latitude: 23.25, longitude: 77.41 }] });
}
// SOS from driver → onSosCreated mirrors it
await adb.ref('sos_alerts/sos1').set({ driver_id: drivers[0].uid, bus_id: 'bus0', institution_id: c1.institution_id, latitude: 23.2333, longitude: 77.4343, message: 'Engine smoke near Kolar', created_at: now });
await new Promise((r) => setTimeout(r, 3500));
const sos = await afs.doc('sos_alerts/sos1').get();
ok('SOS mirrored to Firestore', sos.exists && sos.get('status') === 'active');
await call('updateSosAlert', { alert_id: 'sos1', status: 'acknowledged' });
ok('SOS acknowledged (RTDB + Firestore)', (await adb.ref('sos_alerts/sos1/status').get()).val() === 'acknowledged' && (await afs.doc('sos_alerts/sos1').get()).get('status') === 'acknowledged');
await rejects('resolve needs note', call('updateSosAlert', { alert_id: 'sos1', status: 'resolved', note: '' }), 'invalid-argument');
await adb.ref('sos_alerts/sos2').set({ driver_id: drivers[2].uid, bus_id: 'bus2', institution_id: c2.institution_id, latitude: 23.2156, longitude: 77.3946, message: 'Student unwell', created_at: now - 60e3 });
await new Promise((r) => setTimeout(r, 2500));

const n = await call('sendNotification', { title: 'Holiday notice', message: 'Buses will not run on Monday due to the holiday.', target_audience: 'user_group', notification_type: 'announcement', institution_ids: [], user_ids: [], roles: ['driver'] });
ok('sendNotification records result', n.recipient_count === 3 && ['sent', 'partial', 'failed'].includes(n.status), JSON.stringify(n));
const nd = await afs.doc(`notifications/${n.notification_id}`).get();
ok('notification history doc', nd.get('token_count') === 3 && nd.get('failure_count') + nd.get('success_count') === 3);
const al = await afs.collection('activity_logs').get();
ok('activity logged', al.size > 10, al.size);
console.log(`\nE2E: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
