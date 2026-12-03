import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { doc, getDoc, setDoc, updateDoc, collection, getDocs, query, where } from 'firebase/firestore';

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
await t('self-register as student pending', assertSucceeds(setDoc(doc(newbie.firestore(), 'users/new1'), { role: 'student', institution_id: 'SCH-A', approval_status: 'pending' })));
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
console.log(`\n${pass} passed, ${fail} failed`);
await env.cleanup();
process.exit(fail ? 1 : 0);
