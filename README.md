# SBT — Main Admin Web Dashboard

Production-ready **Main Admin** dashboard for **SBT (School Bus Tracker)**. The platform owner manages every school and college, their administrators, users, buses, trips, SOS alerts and notifications from one place.

> Only the Main Admin web dashboard lives here. School, driver and student experiences are in the separate **Kotlin Android app**. Both use the same Firebase project: **`school-bus-tracker-app-sanjay`**.

## Stack

| Layer | Tech |
|---|---|
| Web | React 19 + TypeScript + Vite, React Router, lucide icons (no UI framework, custom design system) |
| Auth | Firebase Authentication (email/password) + custom claims |
| Permanent data | Cloud Firestore |
| Live data | Firebase Realtime Database (`bus_locations`, `active_trips`, `driver_status`, `sos_alerts`) |
| Trusted backend | Cloud Functions v2 (Node 22, Admin SDK) — every privileged operation |
| Push | Firebase Cloud Messaging (sent only from Cloud Functions) |
| Maps | Google Maps JavaScript API |
| Files | Firebase Storage (institution logos) |

## Features (PRD map)

| PRD § | Where |
|---|---|
| 3 Admin auth: login, forgot password, persistence, logout, validation, admin-only | `src/pages/Login.tsx`, `ForgotPassword.tsx`, `src/context/AuthContext.tsx`, `adminRecordLogin` |
| 4 Overview: 8 stat cards (Firestore aggregation counts), recent institutions/users, live map, active trips, SOS, activity, notifications, quick actions, date + institution filters | `src/pages/Overview.tsx` |
| 5 Institutions: searchable/filterable table, add (logo, auto ID, optional admin invite), edit, activate/deactivate/suspend, CSV | `Institutions.tsx`, `InstitutionForm.tsx`, `functions/src/institutions.ts` |
| 6 Institution details: tabs Overview / Administrators / Users / Buses / Routes / Trips / Activity, notification history | `InstitutionDetail.tsx` |
| 7 User management: search, role/institution/status/approval filters, approve/reject, activate/suspend, change role, change institution, last login | `Users.tsx`, `UserModal.tsx`, `functions/src/users.ts` |
| 8 School administrators: invite, assign/reassign, view, activate/deactivate access, secure reset link | `SchoolAdmins.tsx`, `InviteAdminModal.tsx` |
| 9 Live tracking: RTDB listeners, efficient marker diffing, driver/institution/reg no/speed/trip status/last GPS, search & filters, bus details | `LiveTracking.tsx`, `BusMap.tsx` |
| 10 Trips: active/completed/cancelled tabs, search/filter, detail page with live map and route path | `Trips.tsx`, `TripDetail.tsx` |
| 11 SOS: realtime alerts, map, details, acknowledge, resolve (note required) — never silently dismissed; sound + toast on new alert | `SosAlerts.tsx`, `functions/src/sos.ts` |
| 12 Notifications: all institutions / selected institutions / selected users / user groups, type, history, delivery + failure counts | `Notifications.tsx`, `functions/src/notifications.ts` |
| 13 Reports: institution-wise counts, active vs inactive, trips, emergencies, registrations, date filters, CSV, limitation notices | `Reports.tsx` |
| 14 Settings: platform info & config, admin profile, change password, notification prefs, map defaults, appearance, logout | `Settings.tsx`, `functions/src/settings.ts` |
| 15 Navigation: collapsible sidebar, mobile drawer, profile + logout at bottom | `src/components/Layout.tsx` |
| 17 Security | `firestore.rules`, `database.rules.json`, `storage.rules`, Cloud Functions |
| 18 Design system (light + dark) | `src/styles/global.css` |

## Setup

### 1. Prerequisites
- Node 22+, `npm i -g firebase-tools`, `firebase login`
- Firebase project on the **Blaze** plan (required for Cloud Functions)

### 2. Firebase Console checklist
1. **Realtime Database — re-enable it.** As of Dec 2026 the instance `school-bus-tracker-app-sanjay-default-rtdb` responds *"has been deactivated"*. Open Console → Realtime Database and reactivate it (or create the default instance), otherwise live tracking/SOS cannot work.
2. **Authentication** → enable *Email/Password*.
3. **Firestore** → create database (note its location; set `FIRESTORE_REGION` in `functions/src/config.ts` to match, e.g. `asia-south1` or `us-central1` for `nam5`).
4. **Storage** → enable (for institution logos).
5. **Google Maps** → in Google Cloud Console enable *Maps JavaScript API*, create a browser key restricted to your hosting domain(s).

### 3. Configure the web app
```bash
cp .env.example .env      # Firebase web config is prefilled; add VITE_GOOGLE_MAPS_API_KEY
npm install
```

### 4. Deploy the backend (functions + rules + indexes) — REQUIRED

> **If the dashboard shows "Server functions not reachable — Cloud Functions are not deployed"** (older builds showed `internal [0]`)
> when creating an institution or approving a user, the Cloud Functions are not deployed: every callable
> (`createInstitution`, `setUserApproval`, …) answers HTTP 404 and the browser reports it as a CORS failure.
> Deploy them with **one** of the two options below.

Deploy functions and rules together whenever the Android app is updated (new rules depend on the `onBusWritten` function).

#### Option A — GitHub Actions (no local tools needed)
Workflow: `.github/workflows/firebase-deploy.yml` ("Deploy Firebase backend"). It runs on manual dispatch and on every push to `main`
that touches `functions/**`, `*.rules`, `database.rules.json`, `firestore.indexes.json` or `firebase.json`, and deploys
functions, Firestore rules + indexes, Realtime Database rules and Storage rules to `school-bus-tracker-app-sanjay`.

1. **Blaze plan** — Firebase Console → ⚙ Usage and billing → *Modify plan* → **Blaze** (Cloud Functions cannot deploy on Spark).
2. **Service account** — Google Cloud Console → IAM & Admin → Service Accounts (project `school-bus-tracker-app-sanjay`) → *Create service account*
   (e.g. `github-deployer`) and grant these roles:
   - **Firebase Admin**
   - **Cloud Functions Admin**
   - **Service Account User**
   - **Cloud Build Editor**
   - **Artifact Registry Admin**
   - **Service Usage Consumer** (lets the deploy check required APIs)
   - **Cloud Scheduler Admin** — only if scheduled functions are added later (none today)

   The very first functions deploy also enables APIs (Cloud Functions, Cloud Build, Artifact Registry, Cloud Run, Eventarc, Pub/Sub)
   and grants Eventarc/Pub/Sub service agents their roles. Either run that first deploy once with Option B as the project owner,
   or temporarily add **Service Usage Admin**, **Eventarc Admin**, **Cloud Run Admin**, **Pub/Sub Admin** and **Project IAM Admin**
   to the service account and remove them after the first successful run.
3. **Key** — open the service account → *Keys* → *Add key* → *Create new key* → JSON. Keep the file out of git.
4. **Repo secret** — GitHub → `sanjay-devo/sbt-admin-dashboard` → Settings → Secrets and variables → Actions → *New repository secret*:
   name **`FIREBASE_SERVICE_ACCOUNT`**, value = the whole JSON file contents.
5. **Run it** — Actions → *Deploy Firebase backend* → *Run workflow* (branch `main`). The last step calls `listPublicInstitutions` and fails if functions still return 404.

#### Option B — from your computer
```bash
npm i -g firebase-tools
firebase login
cd functions && npm install && cd ..
firebase deploy --project school-bus-tracker-app-sanjay --only functions,firestore,database,storage
```

#### After deploying (Firebase Console, once)
- **Authentication → Settings → Authorized domains** → add **`sanjay-devo.github.io`** (otherwise sign-in from the live site is blocked).
- **Realtime Database** → reactivate the default instance `school-bus-tracker-app-sanjay-default-rtdb` if it says *deactivated* (live tracking and SOS need it).
- **Storage** → *Get started* if not enabled yet (only needed for institution logos — the logo is optional).
- Verify: `curl -X POST -H 'Content-Type: application/json' -d '{"data":{}}' https://asia-south1-school-bus-tracker-app-sanjay.cloudfunctions.net/listPublicInstitutions` must return JSON, not 404.

### 5. Create the first Main Admin (local script, never in the browser)
```bash
# Console → Project settings → Service accounts → Generate new private key (keep it OUT of git)
export GOOGLE_APPLICATION_CREDENTIALS=/absolute/path/service-account.json
cd functions && node scripts/create-admin.mjs you@example.com "Your Name"
```
This sets the `admin` custom claim + `/users/{uid}` doc. If the account is new it prints a password-setup link. The `/register` page creates a standard `user` account with pending approval. It never grants admin access. To promote an account, update `users/{uid}.role` to `admin` in Firestore Console; on the next login the trusted Cloud Function synchronizes the Firebase Auth custom claim. Never change the role from client-side code.

### 6. Run / deploy the website
```bash
npm run dev          # http://localhost:5173
npm run build        # outputs dist/
firebase deploy --only hosting
```

## Security model
- **Role verification:** the dashboard admits a user only if the server-set custom claim `role == "admin"` (or the server-protected `/users/{uid}.role`) says so. Users can never write their own `role`, `status`, `approval_status`, `institution_id` (enforced by Firestore rules).
- **Privileged operations** (create/edit institutions, status changes, roles, approvals, invitations, password reset links, notifications, SOS updates, settings) run only in Cloud Functions, which re-verify the caller is an active Main Admin and validate every input.
- **Isolation:** every institution-scoped document carries `institution_id`; rules restrict school/driver/student access to their own institution, and block members of inactive/suspended institutions.
- **Claims sync:** functions keep `role`, `institution_id`, `institution_type` claims in sync (used by Realtime Database and Storage rules) and revoke sessions when access changes.
- **Secrets:** no Admin SDK keys, private keys or FCM server credentials exist in frontend code. `.gitignore` excludes service-account files.
- **Accounts are disabled, not deleted**, when suspended/deactivated/rejected — data is preserved.

## Data contract with the Android app
See [`docs/FIREBASE_SCHEMA.md`](docs/FIREBASE_SCHEMA.md) — the Android app must use the same collection/paths and snake_case field names. In short:
- **Roles:** `admin` (this website) · `school` (= the app's **Department**, school or college) · `driver` · `student` · `user` (fresh registration, pending).
- **Registration:** the app creates `users/{uid}` as `role:"user", approval_status:"pending"` with a `requested_institution_id` picked from `listPublicInstitutions()`. It appears instantly under **Users → Pending approval** here (column *Requested: …*); approve it *as* driver/student/Department in an institution, or let that institution's Department approve it in the app (`departmentApproveUser`).
- **Department** manages only its own institution: buses, routes, `student_assignments`, and the assignment fields (`assigned_bus_id`, `assigned_route_id`, `pickup_stop`, `drop_stop`) + active/inactive of its own drivers/students.
- **Drivers** stream `bus_locations`, `active_trips`, `driver_status` and raise `sos_alerts` in Realtime Database for their assigned bus only (checked via the server-written `/bus_assignments` mirror). SOS raised in the app shows up on **SOS Alerts** here in real time and is mirrored to Firestore.
- **Push:** FCM channel ids `trips`, `alerts`, `announcements`, `general`.

## Testing
See [`docs/TESTING.md`](docs/TESTING.md) for results. Run locally (Java 21 + Node 22):
```bash
cd tests && npm install && cd ..
# security rules (Firestore + RTDB)
npx --prefix tests firebase emulators:exec --only firestore,database --project demo-sbt \
  "node tests/rules.firestore.test.mjs && node tests/rules.rtdb.test.mjs"
# Cloud Functions end-to-end (self-bootstraps the Main Admin in the Auth emulator)
(cd functions && npm run build) && echo PUSH_TIMEOUT_MS=3000 > functions/.env.local
FUNCTIONS_DISCOVERY_TIMEOUT=90 npx --prefix tests firebase emulators:exec --only auth,firestore,database,functions --project demo-sbt "node tests/functions.e2e.test.mjs"
```
Mobile smoke test (Playwright + Chromium, 390 px viewport) with the emulators and the dev server running:
```bash
firebase emulators:start --only auth,firestore,database,functions,storage --project demo-sbt
VITE_USE_EMULATORS=true VITE_FIREBASE_PROJECT_ID=demo-sbt VITE_FIREBASE_API_KEY=fake npx vite --port 5173 --base /
cd tests && npm i --no-save playwright && npx playwright install chromium && BASE=http://127.0.0.1:5173/ node smoke.mobile.mjs
```
Behind an HTTP proxy, unset `HTTP_PROXY`/`HTTPS_PROXY` for the emulator run.

## Live preview (GitHub Pages)
`.github/workflows/deploy-pages.yml` builds and publishes the dashboard on every push to `main`:
**https://sanjay-devo.github.io/sbt-admin-dashboard/**
Pages source: **Deploy from a branch → `gh-pages` / root**; add `sanjay-devo.github.io` under Firebase Console → Authentication → Settings → **Authorized domains**; optionally add a `GOOGLE_MAPS_API_KEY` Actions secret.
