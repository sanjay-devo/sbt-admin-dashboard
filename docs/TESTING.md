# Testing report

## "internal [0]" fix, optional logo, mobile layout, deploy workflow — 5 Dec 2026 (Emulator Suite, project `demo-sbt`, Temurin JRE 21 aarch64, Node 22)
| suite | result |
|---|---|
| `tests/rules.firestore.test.mjs` | **87 / 87 passed** |
| `tests/rules.rtdb.test.mjs` | **40 / 40 passed** |
| `tests/functions.e2e.test.mjs` (auth + firestore + database + functions) | **58 / 58 passed** (6 new: institution create with `logo_url` omitted / `null` / `''`, set a Storage logo, clear it with `''`, non-Storage URL rejected) |
| `tests/smoke.mobile.mjs` (Playwright, Chromium, 390×844 mobile viewport, dev server on emulators) | **29 / 29 passed** |
| `functions`: `tsc` | OK |
| web: `tsc -b` + `vite build` | OK |

Root cause of the user-visible `internal [0]`: the Cloud Functions were never deployed to `school-bus-tracker-app-sanjay`
(`createInstitution`, `setUserApproval`, `listPublicInstitutions` → HTTP 404 in asia-south1 and us-central1, no CORS headers).
The browser blocks the response, the Firebase SDK reports HTTP status 0 as code `internal` with message `internal [0]`, and the
old error mapper only matched the exact message `internal`, so the raw text leaked into the toast.

Mobile smoke covers: login · sidebar is an off-canvas drawer (hamburger, opens, closes on navigation) · all 10 sidebar pages render with no
horizontal overflow · labelled date filters · add institution **without a logo** (initials placeholder in the list) · a blocked
`createInstitution` request shows "Server functions not reachable …" (never `internal [0]`) · approve panel: Approve disabled until role +
institution are chosen, "Create “<requested name>”" shortcut pre-fills the form, Approve enabled after it, approval writes role/institution ·
no page errors. Flake fixed: the SOS-mirror e2e check now polls up to 20 s instead of a fixed 3.5 s sleep (cold trigger start).

---
## Android ⇄ backend connection update — 3 Dec 2026 (Emulator Suite, project `demo-sbt`, Java 21, Node 22)
| suite | result |
|---|---|
| `tests/rules.firestore.test.mjs` | **87 / 87 passed** (incl. the web `/register` doc shape) |
| `tests/rules.rtdb.test.mjs` | **40 / 40 passed** |
| `tests/functions.e2e.test.mjs` (auth + firestore + database + functions emulators) | **52 / 52 passed** |
| `functions`: `tsc` | OK |
| web: `tsc -b` + `vite build` | OK |

New coverage: self-registration only as pending `role:"user"` with no privileged/assignment fields (institution_id, approval, is_institution_admin, assigned_bus_id all rejected) · own `fcm_tokens` arrayUnion/arrayRemove (not others') · Department lists/reads pending registrations for **its** institution only (query + get; other institution and unfiltered list denied) · Department can't approve by direct write (callable only) · Department edits only assignment fields + active/inactive of its own students/drivers (other-institution bus/route, missing bus, role/name changes, suspend / un-suspend all denied) · `student_assignments` id = student uid, student of same institution, same-institution bus/route; batch with user assignment · driver move between buses in one batch; non-driver as bus driver denied · driver trips only for its assigned bus, can't re-point a trip · trips queries must filter by `institution_id` · Department SOS list/acknowledge (own only) · the app's three notification queries · RTDB: driver writes `bus_locations`/`active_trips`(+path append)/`driver_status`/SOS only for the bus in server-written `bus_assignments`; spoofed `driver_id`, unassigned bus, claim-less (pending) users denied; students read own-institution bus/trip; Department `orderByChild('institution_id').equalTo(mine)` list queries allowed, other institution denied; `bus_assignments` not client-writable.
Functions e2e additions: registration as `user` stays pending and is logged with the requested institution · Main Admin approve requires a role and defaults to the requested institution · `onBusWritten` mirrors driver assignments (incl. reassignment) · `listPublicInstitutions` works signed-out and returns only public fields · `requestInstitution` · `departmentApproveUser` (role, institution, claims) / cross-institution approve & reject denied / `departmentRejectUser` · `departmentSetUserStatus` toggles Auth disabled, other institution denied · `sendInstitutionNotification` scoped to own institution · `onTripWritten` fires · SOS mirror carries `driver_name` and `bus_number`.
Bugs fixed while testing: `onSosCreated` used `event.data.ref` which initialised a second RTDB instance (FATAL "Database initialized multiple times" in the emulator) → now uses the pinned instance; FCM sends had no timeout in triggers/callables (could hang when credentials are unavailable) → every batch now times out (`PUSH_TIMEOUT_MS`, default 60 s).
FCM delivery itself is not emulated (no real devices) — channel ids and payloads were verified by code review only.

---
## Earlier report (initial dashboard build)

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
