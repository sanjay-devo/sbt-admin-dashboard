// Mobile-viewport smoke test of the admin dashboard against the Emulator Suite (project demo-sbt).
// Prereqs: emulators running (auth, firestore, database, functions, storage) and the dashboard dev server with
//   VITE_USE_EMULATORS=true VITE_FIREBASE_PROJECT_ID=demo-sbt VITE_FIREBASE_API_KEY=fake npm run dev -- --port 5173
// Run: BASE=http://127.0.0.1:5173/ node tests/smoke.mobile.mjs   (needs `playwright` + chromium)
import { chromium } from 'playwright';
import * as adminApp from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';
process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
const BASE = process.env.BASE || 'http://127.0.0.1:5173/';
const SHOTS = process.env.SHOTS || '/tmp/smoke-shots';
const RUN = Date.now().toString(36); // unique emails so the script can be re-run against the same emulators

adminApp.initializeApp({ projectId: 'demo-sbt' }, 'smoke');
const A = adminApp.getApp('smoke');
const afs = getFirestore(A), aau = getAuth(A);

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { cond ? pass++ : fail++; console.log(cond ? '✓' : '✗', name, extra); };

// Seed: Main Admin + a pending Android registration that requested an institution not in the list.
async function user(email, password, name) {
  try { return await aau.getUserByEmail(email); } catch { return aau.createUser({ email, password, displayName: name }); }
}
const adm = await user('smoke-admin@sbt.test', 'Admin@12345', 'Smoke Admin');
await aau.setCustomUserClaims(adm.uid, { role: 'admin', institution_id: null, institution_type: null });
await afs.doc(`users/${adm.uid}`).set({ uid: adm.uid, name: 'Smoke Admin', email: 'smoke-admin@sbt.test', role: 'admin', status: 'active', approval_status: 'approved', created_at: Timestamp.now() }, { merge: true });
const newbie = await user('smoke-newbie@sbt.test', 'User@12345', 'Neha Newbie');
// fresh pending state each run
await afs.doc(`users/${newbie.uid}`).set({ uid: newbie.uid, name: 'Neha Newbie', email: 'smoke-newbie@sbt.test', role: 'user', status: 'active', approval_status: 'pending', institution_id: null, institution_type: null, requested_institution_id: null, requested_institution_name: 'Sunrise Public School', created_at: Timestamp.now() });

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|favicon/i.test(m.text())) errors.push(m.text()); });
const shot = (n) => page.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: false });
const noOverflow = async () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const toast = async (re, timeout = 25000) => { try { await page.locator('.toast', { hasText: re }).first().waitFor({ timeout }); return true; } catch { return false; } };

// Login
await page.goto(BASE + 'login');
await page.fill('input[type=email]', 'smoke-admin@sbt.test');
await page.fill('input[type=password]', 'Admin@12345');
await page.click('button.btn-primary.btn-block');
await page.waitForSelector('.topbar', { timeout: 30000 });
ok('login → dashboard', true);

// Sidebar is an off-canvas drawer on mobile
const sb = await page.locator('.sidebar').boundingBox();
ok('sidebar hidden off-canvas at 390px', !!sb && sb.x + sb.width <= 1, JSON.stringify(sb));
ok('hamburger visible', await page.locator('button[aria-label="Open navigation"]').isVisible());
await page.click('button[aria-label="Open navigation"]');
await page.waitForTimeout(300);
const sb2 = await page.locator('.sidebar').boundingBox();
ok('drawer opens', !!sb2 && sb2.x >= -1);
await shot('01-drawer');
await page.locator('.sidebar .nav-item', { hasText: 'Institutions' }).click();
await page.locator('h1', { hasText: 'Institutions' }).waitFor({ timeout: 20000 });
await page.waitForTimeout(800);
const sb3 = await page.locator('.sidebar').boundingBox();
ok('drawer closes after navigation', !!sb3 && sb3.x + sb3.width <= 1, JSON.stringify({ sb3, url: page.url(), cls: await page.locator('.sidebar').getAttribute('class') }));

// Every page renders without horizontal overflow
for (const [path, title] of [['', 'Overview'], ['institutions', 'Institutions'], ['users', 'User Management'], ['school-admins', 'School Administrators'], ['live-tracking', 'Live Bus Tracking'], ['trips', 'Trips'], ['sos', 'SOS Alerts'], ['notifications', 'Notifications'], ['reports', 'Reports'], ['settings', 'Settings']]) {
  await page.goto(BASE + path);
  await page.locator('h1', { hasText: title }).first().waitFor({ timeout: 20000 }).catch(() => undefined);
  await page.waitForTimeout(600);
  ok(`${title}: renders, no horizontal overflow`, (await page.locator('h1', { hasText: title }).count()) > 0 && await noOverflow());
  if (['institutions', 'users'].includes(path)) await shot(`02-${path}`);
}
// Filters: date filters are labelled
await page.goto(BASE + 'institutions');
await page.locator('h1', { hasText: 'Institutions' }).waitFor();
ok('Institutions: date filters have visible labels', (await page.locator('.date-filter-label', { hasText: 'Registered from' }).isVisible()) && (await page.locator('.date-filter-label', { hasText: 'Registered to' }).isVisible()));

// Create an institution WITHOUT a logo
await page.locator('button', { hasText: 'Add institution' }).first().click();
const modal = page.locator('.modal');
await modal.waitFor();
const fill = async (label, value) => modal.locator('.field', { has: page.locator('label', { hasText: new RegExp('^' + label) }) }).locator('input,select').first().fill(value);
await fill('Institution name', 'Green Valley School');
await fill('Email', `greenvalley-${RUN}@sbt.test`);
await fill('Contact number', '+91 9876501234');
await fill('Contact person', 'Anita Rao');
await fill('Address', '12 MG Road, Indore');
await fill('City', 'Indore');
await modal.locator('select[aria-label="State"]').selectOption('Madhya Pradesh');
await fill('PIN code', '452001');
await modal.locator('label.checkbox input').uncheck();
ok('logo marked optional', await modal.getByText('Upload logo (optional)').isVisible());
await shot('03-add-institution');
await modal.locator('.modal-foot button', { hasText: 'Create institution' }).click();
ok('institution created without logo', await toast(/Institution created/), '');
await page.waitForTimeout(800);
ok('new institution listed with initials placeholder', (await page.locator('tr', { hasText: 'Green Valley School' }).locator('.logo', { hasText: 'GV' }).count()) > 0);

// Unreachable functions → clear message, never "internal [0]"
await page.route('**/createInstitution', (r) => r.abort('failed'));
await page.locator('button', { hasText: 'Add institution' }).first().click();
await modal.waitFor();
await fill('Institution name', 'Offline Test School');
await fill('Email', `offline-${RUN}@sbt.test`);
await fill('Contact number', '+91 9876501299');
await fill('Contact person', 'Test Person');
await fill('Address', '1 Test Road, Bhopal');
await fill('City', 'Bhopal');
await modal.locator('select[aria-label="State"]').selectOption('Madhya Pradesh');
await fill('PIN code', '462001');
await modal.locator('label.checkbox input').uncheck();
await modal.locator('.modal-foot button', { hasText: 'Create institution' }).click();
const alertText = await modal.locator('.alert.danger').textContent({ timeout: 20000 }).catch(() => '');
ok('network failure shows "Server functions not reachable"', /Server functions not reachable/.test(alertText || '') && !/internal \[0\]/.test(alertText || ''), JSON.stringify(alertText));
await shot('04-unreachable');
await page.unroute('**/createInstitution');
await modal.locator('.modal-head button[aria-label="Close"]').click();

// Approve panel: requested institution not in list → create shortcut → approve
await page.goto(BASE + 'users');
await page.locator('tr', { hasText: 'Neha Newbie' }).first().click();
const um = page.locator('.modal').first();
await um.waitFor();
const approveBtn = um.getByRole('button', { name: 'Approve', exact: true });
ok('Approve disabled before role + institution', await approveBtn.isDisabled());
await um.locator('select[aria-label="Approve as role"]').selectOption('student');
ok('Approve still disabled without institution', await approveBtn.isDisabled());
ok('create-requested-institution shortcut shown', await um.locator('button', { hasText: 'Create “Sunrise Public School”' }).isVisible());
await shot('05-approve-panel');
await um.locator('button', { hasText: 'Create “Sunrise Public School”' }).click();
const im = page.locator('.modal').nth(1);
await im.waitFor();
const ifill = async (label, value) => im.locator('.field', { has: page.locator('label', { hasText: new RegExp('^' + label) }) }).locator('input,select').first().fill(value);
ok('institution name prefilled from request', (await im.locator('.field', { has: page.locator('label', { hasText: /^Institution name/ }) }).locator('input').inputValue()) === 'Sunrise Public School');
await ifill('Email', `sunrise-${RUN}@sbt.test`);
await ifill('Contact number', '+91 9876505555');
await ifill('Contact person', 'K. Mehta');
await ifill('Address', '5 Station Road, Bhopal');
await ifill('City', 'Bhopal');
await im.locator('select[aria-label="State"]').selectOption('Madhya Pradesh');
await ifill('PIN code', '462002');
await im.locator('label.checkbox input').uncheck();
await im.locator('.modal-foot button', { hasText: 'Create institution' }).click();
ok('requested institution created', await toast(/Institution created/));
await page.waitForTimeout(1500);
ok('Approve enabled once role + institution chosen', await approveBtn.isEnabled());
await approveBtn.click();
ok('registration approved', await toast(/Registration approved/));
const nd = await afs.doc(`users/${newbie.uid}`).get();
ok('user doc → student of the new institution', nd.get('role') === 'student' && !!nd.get('institution_id') && nd.get('approval_status') === 'approved');

ok('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
await browser.close();
console.log(`SMOKE: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
