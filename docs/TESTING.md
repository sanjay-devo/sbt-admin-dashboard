# Testing report

All tests ran against the **Firebase Emulator Suite** (Auth, Firestore, Realtime Database, Cloud Functions) with project `demo-sbt`, plus headless-Chromium UI checks. Results from 3 Dec 2026.

## 1. Security rules — `tests/rules.*.test.mjs` → 33/33 passed
**Firestore (21)**: admin (claim *or* server-side doc role) reads all users · anonymous blocked · school admin can only list its own institution's users · users cannot self-promote role or change status/approval/institution · users can edit their own name · Android self-registration allowed only as pending driver/student (admin/school self-registration blocked) · even admins cannot write `institutions`/`settings` directly (Cloud Functions only) · institution isolation for buses (own ✓, other ✗) · members of a **suspended** institution are blocked · school admin creates buses only in own institution · `activity_logs` admin-only.

**Realtime Database (12)**: admin reads all `bus_locations` / `sos_alerts` · school cannot read the whole tree · driver reads/writes only its institution's buses · cross-institution hijack blocked · invalid coordinates rejected · driver raises SOS only as itself · anonymous blocked · root writes blocked.

## 2. Cloud Functions end-to-end — `tests/functions.e2e.test.mjs` → all passed
Admin login + `adminRecordLogin` · create school (auto ID `SCH-XXXXXX`) with administrator invite (custom claims + user doc + invite link) · create college · duplicate email rejected · invalid PIN rejected · edit institution · suspend / deactivate / activate · non-admin calling admin functions → `permission-denied` · admin cannot change own role · new registration normalised by `onUserCreated` · approve → claims issued · suspend/activate user disables/enables Firebase Auth · change role · change institution (institution_type follows) · invite administrator · reassign administrator · deactivate/activate admin access · secure password-reset link · settings save + validation · SOS raised in RTDB mirrored to Firestore by `onSosCreated` · acknowledge updates RTDB + Firestore · resolve without note rejected · notification history records recipients/devices/failures (FCM is not emulated, so the **failed** path with error is what was verified locally).

## 3. UI (headless Chromium, desktop 1440 px, tablet 820 px, mobile 390 px)
Login validation · non-admin account denied ("This account does not have Main Admin access") · admin login · every sidebar page renders with real emulator data and no console/page errors · institution detail tabs · add-institution form validation · user profile modal · trip detail · dark mode · collapsed sidebar · mobile drawer · no horizontal overflow on any page at 390 px · logout returns to login and protected routes redirect to `/login`.

## Fixes made during testing
- Functions now pin the RTDB URL explicitly (`https://<project>-default-rtdb.firebaseio.com`) so SOS updates always reach the live copy.
- `sendNotification` has a hard timeout and always records a final status + failure count (never stuck in "queued").
- Mobile layout: grid columns use `minmax(0, 1fr)` to prevent horizontal overflow.

## Needs your Firebase project (cannot be tested without it)
- **Real FCM delivery** — requires deployed functions and Android devices that store `fcm_token`/`fcm_tokens`.
- **Google Maps** — requires `VITE_GOOGLE_MAPS_API_KEY`; without it the map areas show a clear "Map unavailable" state.
- **Realtime Database** — the production instance currently reports *deactivated*; reactivate it in the Firebase Console.
