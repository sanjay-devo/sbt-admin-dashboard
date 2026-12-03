#!/usr/bin/env node
/**
 * Bootstrap (or promote) a Main Admin. Run locally — NEVER ship the service account to the browser.
 *
 *   1. Firebase Console → Project settings → Service accounts → Generate new private key
 *   2. export GOOGLE_APPLICATION_CREDENTIALS=/absolute/path/service-account.json
 *   3. cd functions && npm install && node scripts/create-admin.mjs admin@example.com "Admin Name"
 *
 * If the email has no account yet, one is created and a password-setup link is printed.
 */
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const [, , email, name = 'Main Admin'] = process.argv;
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Usage: node scripts/create-admin.mjs <email> ["Full Name"]');
  process.exit(1);
}

initializeApp({ credential: applicationDefault(), projectId: process.env.GCLOUD_PROJECT || 'school-bus-tracker-app-sanjay' });
const auth = getAuth();
const db = getFirestore();

let user;
let created = false;
try {
  user = await auth.getUserByEmail(email);
} catch (e) {
  if (e.code !== 'auth/user-not-found') throw e;
  user = await auth.createUser({ email, displayName: name });
  created = true;
}
await auth.setCustomUserClaims(user.uid, { ...(user.customClaims || {}), role: 'admin', institution_id: null, institution_type: null });
const ref = db.doc(`users/${user.uid}`);
const snap = await ref.get();
await ref.set({
  uid: user.uid, name: snap.get?.('name') || name, email, phone: snap.get?.('phone') || '', role: 'admin',
  institution_id: null, institution_type: null, status: 'active', approval_status: 'approved',
  ...(snap.exists ? {} : { created_at: FieldValue.serverTimestamp(), last_login: null }),
  updated_at: FieldValue.serverTimestamp(),
}, { merge: true });
await auth.updateUser(user.uid, { disabled: false });
await auth.revokeRefreshTokens(user.uid);

console.log(`✔ ${email} is now a Main Admin (uid ${user.uid}).`);
if (created) console.log(`Set password here: ${await auth.generatePasswordResetLink(email)}`);
process.exit(0);
