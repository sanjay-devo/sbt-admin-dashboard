import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { doc, getDoc, setDoc, updateDoc, collection, getDocs, query, where, arrayUnion, arrayRemove, writeBatch, serverTimestamp } from 'firebase/firestore';

const env = await initializeTestEnvironment({
  projectId: 'demo-sbt',
  firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 },
});

await env.withSecurityRulesDisabled(async (c) => {
  const db = c.firestore();
  await setDoc(doc(db, 'users/admin1'), { role: 'admin', status: 'active' });
  await setDoc(doc(db, 'users/school1'), { role: 'school', institution_id: 'SCH-A', status: 'active', approval_status: 'approved' });
  await setDoc(doc(db, 'users/driver1'), { role: 'driver', institution_id: 'SCH-A', status: 'active', approval_status: 'approved' });
  await setDoc(doc(db, 'users/driverB'), { role: 'driver', institution_id: 'SCH-B', status: 'active', approval_status: 'approved' });
  await setDoc(doc(db, 'institutions/SCH-A'), { name: 'A', status: 'active' });
  await setDoc(doc(db, 'institutions/SCH-B'), { name: 'B', status: 'suspended' });
  await setDoc(doc(db, 'buses/b1'), { institution_id: 'SCH-A' });
  await setDoc(doc(db, 'buses/b2'), { institution_id: 'SCH-B' });
  // Android / Department fixtures
  await setDoc(doc(db, 'institutions/COL-C'), { name: 'C', status: 'active', institution_type: 'college' });
  await setDoc(doc(db, 'users/schoolC'), { role: 'school', institution_id: 'COL-C', status: 'active', approval_status: 'approved' });
  await setDoc(doc(db, 'users/student1'), { role: 'student', institution_id: 'SCH-A', status: 'active', approval_status: 'approved', fcm_tokens: ['t0'] });
  await setDoc(doc(db, 'users/studentSusp'), { role: 'student', institution_id: 'SCH-A', status: 'suspended', approval_status: 'approved' });
  await setDoc(doc(db, 'users/pendA'), { role: 'user', approval_status: 'pending', status: 'active', requested_institution_id: 'SCH-A', name: 'P' });
  await setDoc(doc(db, 'users/pendC'), { role: 'user', approval_status: 'pending', status: 'active', requested_institution_id: 'COL-C', name: 'Q' });
  await setDoc(doc(db, 'users/driver1'), { role: 'driver', institution_id: 'SCH-A', status: 'active', approval_status: 'approved', assigned_bus_id: 'b1' });
  await setDoc(doc(db, 'buses/b1'), { institution_id: 'SCH-A', driver_id: 'driver1' });
  await setDoc(doc(db, 'buses/bC'), { institution_id: 'COL-C' });
  await setDoc(doc(db, 'routes/r1'), { institution_id: 'SCH-A', name: 'R1', stops: [] });
  await setDoc(doc(db, 'routes/rC'), { institution_id: 'COL-C', name: 'RC', stops: [] });
  await setDoc(doc(db, 'trips/tA'), { institution_id: 'SCH-A', bus_id: 'b1', driver_id: 'driver1', status: 'active' });
  await setDoc(doc(db, 'sos_alerts/sA'), { institution_id: 'SCH-A', bus_id: 'b1', driver_id: 'driver1', status: 'active' });
  await setDoc(doc(db, 'sos_alerts/sC'), { institution_id: 'COL-C', status: 'active' });
  await setDoc(doc(db, 'notifications/nAll'), { target_audience: 'all_institutions', roles: ['school'], title: 'x' });
  await setDoc(doc(db, 'notifications/nInst'), { target_audience: 'user_group', institution_ids: ['SCH-A'], roles: ['driver'], title: 'x' });
  await setDoc(doc(db, 'notifications/nUser'), { target_audience: 'selected_users', user_ids: ['student1'], title: 'x' });
});

const admin = env.authenticatedContext('admin1', { role: 'admin' });
const adminNoClaim = env.authenticatedContext('admin1', {});
const school = env.authenticatedContext('school1', { role: 'school', institution_id: 'SCH-A' });
const driver = env.authenticatedContext('driver1', { role: 'driver', institution_id: 'SCH-A' });
const driverB = env.authenticatedContext('driverB', { role: 'driver', institution_id: 'SCH-B' });
const anon = env.unauthenticatedContext();
const newbie = env.authenticatedContext('new1', {});
const fakeAdmin = env.authenticatedContext('school1', { role: 'school', institution_id: 'SCH-A' });

let pass = 0, fail = 0;
const t = async (name, p) => { try { await p; pass++; console.log('✓', name); } catch (e) { fail++; console.log('✗', name, e.message); } };

await t('admin lists all users', assertSucceeds(getDocs(collection(admin.firestore(), 'users'))));
await t('admin (doc role, no claim) lists users', assertSucceeds(getDocs(collection(adminNoClaim.firestore(), 'users'))));
await t('anon cannot read users', assertFails(getDocs(collection(anon.firestore(), 'users'))));
await t('school cannot list all users', assertFails(getDocs(collection(school.firestore(), 'users'))));
await t('school lists own institution users', assertSucceeds(getDocs(query(collection(school.firestore(), 'users'), where('institution_id', '==', 'SCH-A')))));
await t('user cannot self-promote role', assertFails(updateDoc(doc(fakeAdmin.firestore(), 'users/school1'), { role: 'admin' })));
await t('user cannot change own status', assertFails(updateDoc(doc(driver.firestore(), 'users/driver1'), { status: 'active', approval_status: 'approved', institution_id: 'SCH-B' })));
await t('user can update own name', assertSucceeds(updateDoc(doc(driver.firestore(), 'users/driver1'), { name: 'D' })));
await t('self-register as student blocked (must be role user)', assertFails(setDoc(doc(newbie.firestore(), 'users/new1'), { role: 'student', institution_id: 'SCH-A', approval_status: 'pending' })));
await t('self-register as admin blocked', assertFails(setDoc(doc(env.authenticatedContext('new2', {}).firestore(), 'users/new2'), { role: 'admin' })));
await t('self-register as school blocked', assertFails(setDoc(doc(env.authenticatedContext('new3', {}).firestore(), 'users/new3'), { role: 'school' })));
await t('client cannot write institutions (even admin)', assertFails(setDoc(doc(admin.firestore(), 'institutions/X'), { name: 'x' })));
await t('school reads own institution', assertSucceeds(getDoc(doc(school.firestore(), 'institutions/SCH-A'))));
await t('school cannot read other institution', assertFails(getDoc(doc(school.firestore(), 'institutions/SCH-B'))));
await t('driver reads own bus', assertSucceeds(getDoc(doc(driver.firestore(), 'buses/b1'))));
await t('driver cannot read other inst bus', assertFails(getDoc(doc(driver.firestore(), 'buses/b2'))));
await t('suspended institution driver blocked', assertFails(getDoc(doc(driverB.firestore(), 'buses/b2'))));
await t('school creates bus in own inst', assertSucceeds(setDoc(doc(school.firestore(), 'buses/b3'), { institution_id: 'SCH-A' })));
await t('school cannot create bus in other inst', assertFails(setDoc(doc(school.firestore(), 'buses/b4'), { institution_id: 'SCH-B' })));
await t('settings write blocked for admin client', assertFails(setDoc(doc(admin.firestore(), 'settings/map'), { a: 1 })));
await t('activity logs admin-only', assertFails(getDocs(collection(school.firestore(), 'activity_logs'))));

// ---------- Android contract (2026-12-03) ----------
const reg = { uid: 'new1', name: 'New', email: 'n@x.in', phone: '+919999999999', role: 'user', status: 'active', approval_status: 'pending', is_institution_admin: false,
  requested_institution_id: 'SCH-A', requested_institution_name: 'A', student_code: 'S1', terms_accepted_at: Date.now(), created_at: serverTimestamp(), fcm_tokens: [] };
await t('self-register as role user, pending (contract doc)', assertSucceeds(setDoc(doc(newbie.firestore(), 'users/new1'), reg)));
const n5 = env.authenticatedContext('new5', {});
await t('self-register with requested name only (id null)', assertSucceeds(setDoc(doc(n5.firestore(), 'users/new5'), { ...reg, uid: 'new5', requested_institution_id: null, requested_institution_name: 'Not listed College' })));
const n4 = env.authenticatedContext('new4', {});
await t('self-register cannot preset institution_id', assertFails(setDoc(doc(n4.firestore(), 'users/new4'), { ...reg, uid: 'new4', institution_id: 'SCH-A' })));
const n6 = env.authenticatedContext('new6', {});
await t('web /register doc (institution_id/type null) allowed', assertSucceeds(setDoc(doc(n6.firestore(), 'users/new6'), { uid: 'new6', name: 'Web', email: 'w@x.in', phone: '', role: 'user', status: 'active', approval_status: 'pending', is_institution_admin: false, institution_id: null, institution_type: null, created_at: serverTimestamp() })));
await t('self-register cannot preset approved', assertFails(setDoc(doc(n4.firestore(), 'users/new4'), { ...reg, uid: 'new4', approval_status: 'approved' })));
await t('self-register cannot preset assigned_bus_id', assertFails(setDoc(doc(n4.firestore(), 'users/new4'), { ...reg, uid: 'new4', assigned_bus_id: 'b1' })));
await t('self-register cannot set is_institution_admin', assertFails(setDoc(doc(n4.firestore(), 'users/new4'), { ...reg, uid: 'new4', is_institution_admin: true })));
await t('cannot create someone else\'s doc', assertFails(setDoc(doc(n4.firestore(), 'users/other'), { ...reg, uid: 'other' })));
await t('pending user reads own doc', assertSucceeds(getDoc(doc(newbie.firestore(), 'users/new1'))));
await t('pending user cannot change own requested institution directly', assertFails(updateDoc(doc(newbie.firestore(), 'users/new1'), { requested_institution_id: 'COL-C' })));
await t('pending user cannot self-approve', assertFails(updateDoc(doc(newbie.firestore(), 'users/new1'), { approval_status: 'approved' })));
const student = env.authenticatedContext('student1', { role: 'student', institution_id: 'SCH-A' });
await t('user arrayUnion own fcm_tokens', assertSucceeds(updateDoc(doc(student.firestore(), 'users/student1'), { fcm_tokens: arrayUnion('tok-1'), updated_at: serverTimestamp() })));
await t('user arrayRemove own fcm_tokens', assertSucceeds(updateDoc(doc(student.firestore(), 'users/student1'), { fcm_tokens: arrayRemove('tok-1') })));
await t('user cannot add fcm_tokens to another user', assertFails(updateDoc(doc(student.firestore(), 'users/driver1'), { fcm_tokens: arrayUnion('x') })));
await t('student cannot self-assign bus', assertFails(updateDoc(doc(student.firestore(), 'users/student1'), { assigned_bus_id: 'b1' })));
// Department (role school) and pending registrations
await t('department lists pending users requesting its institution', assertSucceeds(getDocs(query(collection(school.firestore(), 'users'), where('role', '==', 'user'), where('requested_institution_id', '==', 'SCH-A')))));
await t('department reads pending user doc of its institution', assertSucceeds(getDoc(doc(school.firestore(), 'users/pendA'))));
await t('department cannot read pending user of another institution', assertFails(getDoc(doc(school.firestore(), 'users/pendC'))));
await t('department cannot list pending users of other institution', assertFails(getDocs(query(collection(school.firestore(), 'users'), where('role', '==', 'user'), where('requested_institution_id', '==', 'COL-C')))));
await t('department cannot list all pending users', assertFails(getDocs(query(collection(school.firestore(), 'users'), where('role', '==', 'user')))));
await t('driver cannot read pending users', assertFails(getDoc(doc(driver.firestore(), 'users/pendA'))));
await t('department cannot approve pending user directly (callable only)', assertFails(updateDoc(doc(school.firestore(), 'users/pendA'), { role: 'student', approval_status: 'approved', institution_id: 'SCH-A' })));
await t('department sets student assignment fields', assertSucceeds(updateDoc(doc(school.firestore(), 'users/student1'), { assigned_bus_id: 'b1', assigned_route_id: 'r1', pickup_stop: 'Gate 1', drop_stop: 'Main', pickup_stop_index: 0, updated_at: serverTimestamp() })));
await t('department cannot assign bus of another institution', assertFails(updateDoc(doc(school.firestore(), 'users/student1'), { assigned_bus_id: 'bC' })));
await t('department cannot assign route of another institution', assertFails(updateDoc(doc(school.firestore(), 'users/student1'), { assigned_route_id: 'rC' })));
await t('department cannot assign non-existent bus', assertFails(updateDoc(doc(school.firestore(), 'users/student1'), { assigned_bus_id: 'nope' })));
await t('department cannot change student role', assertFails(updateDoc(doc(school.firestore(), 'users/student1'), { role: 'driver' })));
await t('department cannot change student name/email', assertFails(updateDoc(doc(school.firestore(), 'users/student1'), { name: 'Hacked' })));
await t('department deactivates own student', assertSucceeds(updateDoc(doc(school.firestore(), 'users/student1'), { status: 'inactive' })));
await t('department re-activates own student', assertSucceeds(updateDoc(doc(school.firestore(), 'users/student1'), { status: 'active' })));
await t('department cannot suspend', assertFails(updateDoc(doc(school.firestore(), 'users/student1'), { status: 'suspended' })));
await t('department cannot un-suspend Main-Admin suspension', assertFails(updateDoc(doc(school.firestore(), 'users/studentSusp'), { status: 'active' })));
await t('department cannot edit another institution admin', assertFails(updateDoc(doc(school.firestore(), 'users/schoolC'), { assigned_bus_id: null })));
const schoolC = env.authenticatedContext('schoolC', { role: 'school', institution_id: 'COL-C' });
await t('other department cannot assign SCH-A student', assertFails(updateDoc(doc(schoolC.firestore(), 'users/student1'), { assigned_bus_id: 'bC' })));
// student_assignments + driver assignment batches
const asg = { student_id: 'student1', student_name: 'S', institution_id: 'SCH-A', bus_id: 'b1', route_id: 'r1', pickup_stop: 'Gate 1', drop_stop: 'Main', status: 'active', created_at: serverTimestamp(), updated_at: serverTimestamp() };
{
  const b = writeBatch(school.firestore());
  b.set(doc(school.firestore(), 'student_assignments/student1'), asg);
  b.update(doc(school.firestore(), 'users/student1'), { assigned_bus_id: 'b1', assigned_route_id: 'r1', pickup_stop: 'Gate 1', drop_stop: 'Main' });
  await t('department batch: student_assignments + user assignment', assertSucceeds(b.commit()));
}
await t('student_assignments doc id must equal student uid', assertFails(setDoc(doc(school.firestore(), 'student_assignments/xyz'), asg)));
await t('student_assignments for a driver blocked', assertFails(setDoc(doc(school.firestore(), 'student_assignments/driver1'), { ...asg, student_id: 'driver1' })));
await t('student_assignments with other-inst bus blocked', assertFails(setDoc(doc(school.firestore(), 'student_assignments/student1'), { ...asg, bus_id: 'bC' })));
await t('other department cannot write SCH-A assignment', assertFails(setDoc(doc(schoolC.firestore(), 'student_assignments/student1'), { ...asg, institution_id: 'COL-C' })));
await t('student reads own assignment', assertSucceeds(getDoc(doc(student.firestore(), 'student_assignments/student1'))));
{
  const b = writeBatch(school.firestore());
  b.update(doc(school.firestore(), 'buses/b3'), { driver_id: 'driver1', driver_name: 'D', driver_phone: '1', route_id: 'r1', updated_at: serverTimestamp() });
  b.update(doc(school.firestore(), 'buses/b1'), { driver_id: null, driver_name: null, driver_phone: null });
  b.update(doc(school.firestore(), 'users/driver1'), { assigned_bus_id: 'b3', assigned_route_id: 'r1' });
  await t('department batch: driver moved to another bus', assertSucceeds(b.commit()));
}
await t('department cannot set a student as bus driver', assertFails(updateDoc(doc(school.firestore(), 'buses/b3'), { driver_id: 'student1' })));
await t('department cannot set other-inst route on bus', assertFails(updateDoc(doc(school.firestore(), 'buses/b3'), { route_id: 'rC' })));
await t('department creates route', assertSucceeds(setDoc(doc(school.firestore(), 'routes/r2'), { institution_id: 'SCH-A', name: 'R2', status: 'active', stops: [{ name: 'a', latitude: 1, longitude: 1, order: 0 }, { name: 'b', latitude: 2, longitude: 2, order: 1 }] })));
await t('department cannot move bus to another institution', assertFails(updateDoc(doc(school.firestore(), 'buses/b3'), { institution_id: 'COL-C' })));
// trips
await t('department queries own-institution trips', assertSucceeds(getDocs(query(collection(school.firestore(), 'trips'), where('institution_id', '==', 'SCH-A')))));
await t('student queries own-institution trips', assertSucceeds(getDocs(query(collection(student.firestore(), 'trips'), where('institution_id', '==', 'SCH-A'), where('bus_id', '==', 'b1')))));
await t('trips query without institution filter is denied (app must filter by institution_id)', assertFails(getDocs(query(collection(driver.firestore(), 'trips'), where('bus_id', '==', 'b3'), where('status', '==', 'active')))));
await t('driver duplicate-check query with institution filter', assertSucceeds(getDocs(query(collection(driver.firestore(), 'trips'), where('institution_id', '==', 'SCH-A'), where('bus_id', '==', 'b3'), where('status', '==', 'active')))));
await t('driver starts trip on assigned bus', assertSucceeds(setDoc(doc(driver.firestore(), 'trips/b3_202612031000'), { trip_id: 'b3_202612031000', institution_id: 'SCH-A', bus_id: 'b3', driver_id: 'driver1', status: 'active', start_time: serverTimestamp() })));
await t('driver cannot start trip on unassigned bus', assertFails(setDoc(doc(driver.firestore(), 'trips/b1_x'), { institution_id: 'SCH-A', bus_id: 'b1', driver_id: 'driver1', status: 'active' })));
await t('driver completes own trip', assertSucceeds(updateDoc(doc(driver.firestore(), 'trips/b3_202612031000'), { status: 'completed', end_time: serverTimestamp(), distance: 3.2 })));
await t('driver cannot reassign trip bus', assertFails(updateDoc(doc(driver.firestore(), 'trips/b3_202612031000'), { bus_id: 'b1' })));
await t('other-institution department cannot read trip', assertFails(getDoc(doc(schoolC.firestore(), 'trips/tA'))));
// SOS
await t('department lists own SOS', assertSucceeds(getDocs(query(collection(school.firestore(), 'sos_alerts'), where('institution_id', '==', 'SCH-A')))));
await t('department acknowledges own SOS', assertSucceeds(updateDoc(doc(school.firestore(), 'sos_alerts/sA'), { status: 'acknowledged', acknowledged_by: 'school1', acknowledged_at: serverTimestamp(), updated_at: serverTimestamp() })));
await t('department cannot touch other-inst SOS', assertFails(updateDoc(doc(school.firestore(), 'sos_alerts/sC'), { status: 'acknowledged' })));
await t('admin web lists all SOS', assertSucceeds(getDocs(collection(admin.firestore(), 'sos_alerts'))));
await t('admin web lists pending role=user registrations', assertSucceeds(getDocs(query(collection(admin.firestore(), 'users'), where('approval_status', '==', 'pending')))));
// notifications (the app's three queries)
await t('notifications: user_ids array-contains me', assertSucceeds(getDocs(query(collection(student.firestore(), 'notifications'), where('user_ids', 'array-contains', 'student1')))));
await t('notifications: institution_ids array-contains myInst', assertSucceeds(getDocs(query(collection(student.firestore(), 'notifications'), where('institution_ids', 'array-contains', 'SCH-A')))));
await t('notifications: all_institutions', assertSucceeds(getDocs(query(collection(student.firestore(), 'notifications'), where('target_audience', '==', 'all_institutions')))));
await t('notifications: other institution query denied', assertFails(getDocs(query(collection(student.firestore(), 'notifications'), where('institution_ids', 'array-contains', 'COL-C')))));
await t('notifications: pending user cannot read', assertFails(getDocs(query(collection(newbie.firestore(), 'notifications'), where('target_audience', '==', 'all_institutions')))));
await t('notifications: client cannot write', assertFails(setDoc(doc(school.firestore(), 'notifications/x'), { title: 'x' })));
// public institution list is via callable only
await t('anon cannot list institutions directly', assertFails(getDocs(collection(anon.firestore(), 'institutions'))));

console.log(`\n${pass} passed, ${fail} failed`);
await env.cleanup();
process.exit(fail ? 1 : 0);
