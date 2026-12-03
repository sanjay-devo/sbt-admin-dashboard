# SBT Firebase data contract (web + Android)

All field names are **snake_case**. Timestamps written by Cloud Functions are Firestore `Timestamp`s; the dashboard also accepts epoch millis or ISO strings written by the app.

The Android-app side of this contract (screens, access resolution, query shapes) is also summarised in `SHARED_CONTRACT_ANDROID.md` (kept beside this repo); this file is the backend's source of truth.

## Roles
`admin` · `school` · `driver` · `student` · `user` — no other stored roles.
- `school` = an institution's **Department** (the Android app shows "Department"). Schools **and** colleges use `school`; tell them apart with `institution_type` (`school` | `college`). The app also tolerates a legacy stored `department`.
- `user` = a fresh self-registration from the Android app, waiting to be approved as driver/student. It has no dashboard (the app shows "Pending assignment").
- `admin` = Main Admin (web dashboard only; the app shows "Use the SBT Admin Website").
- Approval is `approval_status` (`pending|approved|rejected`), account state is `status` (`active|inactive|suspended`) — never roles.

### Registration → approval flow
1. App: `createUserWithEmailAndPassword` → `users/{uid}` with `role:"user", status:"active", approval_status:"pending", is_institution_admin:false, requested_institution_id` (from `listPublicInstitutions()`, or `null` + free-text `requested_institution_name`). Rules reject any privileged/assignment field at create.
2. `onUserCreated` logs `registration_pending` and pushes to Main Admins **and** the requested institution's Department.
3. Approval, either:
   - Department in the app: `departmentApproveUser({uid, role:'driver'|'student'})` (only for requests to its own institution) / `departmentRejectUser({uid})`; or
   - Main Admin on the web: Users → profile → *Approve as* role + institution (defaults to the requested one) → `setUserApproval({uid, approval_status:'approved', role, institution_id})`.
4. Approval sets `role, institution_id, institution_type, approval_status:"approved", status:"active"` and the custom claims. The app must then call `getIdToken(true)`.

## Firestore

### `/users/{uid}`
| field | type | notes |
|---|---|---|
| uid, name, email, phone | string | |
| role | string | `admin` \| `school` \| `driver` \| `student` \| `user`. Client may only create `user`; changed by Cloud Functions |
| institution_id | string \| null | null for `admin` and pending `user`s. Functions only |
| institution_type | string \| null | copied from the institution. Functions only |
| requested_institution_id / requested_institution_name | string \| null | set by the app at registration; changed via `requestInstitution` |
| status | string | `active` \| `inactive` \| `suspended`. Functions; Department may toggle active/inactive of its own drivers/students (never suspended) |
| approval_status | string | `pending` \| `approved` \| `rejected`. Functions only |
| is_institution_admin | bool | true for Department users. Functions only |
| assigned_bus_id, assigned_route_id | string \| null | **Department** of that institution (or Main Admin). Must reference a bus/route of the same institution |
| pickup_stop, drop_stop, pickup_stop_index | string, string, int | students; written by Department |
| student_code, address, photo_url, terms_accepted_at | | optional, from registration |
| fcm_token / fcm_tokens | string / string[] | device push tokens; the app uses `arrayUnion` on login, `arrayRemove` on logout (≤ 20) |
| created_at, updated_at, last_login, approved_by, approval_updated_at | | |

Self-editable by the owner: `name, phone, photo_url, address, fcm_token, fcm_tokens, last_login, updated_at` — nothing else.
Readable by: owner · Main Admin · Department/drivers of the same institution · Department of the institution a pending `user` requested (`where('role','==','user').where('requested_institution_id','==', myInstitution)`).

### `/institutions/{institution_id}`
Doc ID = `institution_id` (auto-generated, `SCH-XXXXXX` / `COL-XXXXXX`).
`institution_id, name, institution_type, email, phone, address, city, state, pin_code, contact_person, logo_url, admin_uid, status (active|inactive|suspended), created_at, updated_at`

### `/buses/{busId}` — Department writes (own institution)
`bus_id, registration_number, bus_number, capacity, institution_id, driver_id, driver_name, driver_phone, route_id, route_name, status (active|inactive|maintenance), vehicle_model, created_at, updated_at`
`driver_id` must be a driver of the same institution; `route_id` a route of the same institution; `institution_id` can't change. Every write is mirrored by `onBusWritten` to RTDB `/bus_assignments/{busId}` (used by RTDB rules to check a driver's own bus).
Driver assignment = one batch: `buses/{new}.driver_id/driver_name/driver_phone`, clear the previous bus's `driver_id`, and `users/{driver}.assigned_bus_id/assigned_route_id`.

### `/routes/{routeId}` — Department writes (own institution)
`route_id, name, institution_id, bus_id, status (active|inactive), stops: [{name, latitude, longitude, order}], created_at, updated_at` (app validates ≥ 2 stops and coordinates)

### `/trips/{tripId}`
`trip_id, institution_id, bus_id, bus_number, driver_id, driver_name, route_id, route_name, status (active|completed|cancelled|scheduled), start_time, end_time, start_location, end_location, last_location_update (ms), distance (km), trip_type (pickup|drop|other), path[] ({latitude, longitude})`
Legacy statuses `started`/`ongoing` and `ended` are understood as active/completed.
- Driver may create a trip only with `driver_id == self` for **its assigned bus** (`users.assigned_bus_id` or `buses.driver_id`), and may update its own trip but not change `driver_id/bus_id/institution_id`. Suggested id `${busId}_${yyyyMMddHHmm}` (idempotent retry).
- **Queries must filter on `institution_id`** (rules are institution-scoped), e.g. duplicate check `where('institution_id','==',inst).where('bus_id','==',bus).where('status','==','active')`. A query without the institution filter is denied.
- `onTripWritten` pushes `trip_started` / `trip_completed` (channel `trips`) to the bus's assigned students and the institution's Department.

### `/student_assignments/{studentUid}` — Department writes
Doc id **= student uid** (one assignment per student). `student_id, student_name, institution_id, bus_id, route_id, pickup_stop, drop_stop, status (active|inactive), created_at, updated_at`
Rules require: `student_id == doc id`, the user is a `student` of that institution, bus/route belong to that institution. Write it in the same batch as the student's `users` assignment fields.

### `/sos_alerts/{alertId}` (permanent record, mirrored from RTDB by `onSosCreated`, same id)
`alert_id, institution_id, bus_id, bus_number, driver_id, driver_name, trip_id, latitude, longitude, message, status (active|acknowledged|resolved), created_at, raised_at_ms, acknowledged_at, acknowledged_by, resolved_at, resolved_by, resolution_note, updated_at`
Department (own institution) may update only `status (acknowledged|resolved), acknowledged_*, resolved_*, resolution_note, updated_at` and should mirror `status` to the RTDB node. Main Admin uses `updateSosAlert`. `onSosCreated` pushes `type:"sos"` (channel `alerts`, high priority) to Main Admins and the institution's active Department users.

### `/notifications/{notificationId}` (written by `sendNotification` / `sendInstitutionNotification`)
`title, message, target_audience (all_institutions|selected_institutions|selected_users|user_group), notification_type (general|announcement|alert|maintenance|emergency), institution_ids[], user_ids[], roles[], status (queued|sent|partial|failed|no_recipients), recipient_count, token_count, success_count, failure_count, error, sent_by, created_at`
Department notifications add `bus_id, sent_by_role:"school"` and are limited server-side to the Department's own institution.
The app (approved, active users) reads with exactly these queries: `where('user_ids','array-contains', uid)`, `where('institution_ids','array-contains', myInstitution)`, `where('target_audience','==','all_institutions')` (optionally `orderBy('created_at','desc')` — indexes provided). `roles` is used for **delivery** targeting; any member of a listed institution may read the record.

### `/settings/{platform|map|notifications}` — written only by `updatePlatformSettings`
- platform: `name, support_email, support_phone, gps_stale_minutes`
- map: `default_lat, default_lng, default_zoom`
- notifications: `notify_on_sos, notify_on_user_registration`

### `/activity_logs/{id}` — audit trail (Cloud Functions only)
`action, actor_uid, actor_email, institution_id, target_type, target_id, details, created_at`

### `/reports/{reportId}`, `/invitations/{id}` — admin-only, written by the backend.

## Realtime Database
| path | fields | writer |
|---|---|---|
| `/bus_assignments/{busId}` | `bus_id, driver_id, institution_id, status, updated_at` | **Cloud Function `onBusWritten` only** (mirror of `buses/{id}`) |
| `/bus_locations/{busId}` | `bus_id, latitude, longitude, accuracy (m), speed (km/h), heading, updated_at (ServerValue.TIMESTAMP), timestamp (fix ms), driver_id, institution_id, trip_id, is_active` | driver of that bus |
| `/active_trips/{tripId}` | `trip_id, bus_id, driver_id, institution_id, route_id, start_time (ms), status, last_update (ms), path/{pushId}: {latitude, longitude, t}` | driver of that bus (Department of the institution may also end/clean up) |
| `/driver_status/{driverUid}` | `online, status (on_trip|idle|offline), bus_id, institution_id, trip_id, updated_at` | the driver itself (`onDisconnect` → `online:false`) |
| `/sos_alerts/{pushId}` | `alert_id, driver_id, driver_name, bus_id, institution_id, trip_id, latitude, longitude, message, status, created_at (ms)` | driver creates (once); Department/Main Admin update status |

Rules (`database.rules.json`):
- `institution_id` is **required** on every record and must equal the caller's `institution_id` custom claim. Claims are issued only on approval — **the app must `getIdToken(true)` after approval**; pending `user`s have no claims and can't touch RTDB.
- A driver writes `bus_locations/{busId}`, `active_trips` (by `bus_id`), `driver_status.bus_id` and SOS `bus_id` **only when `/bus_assignments/{busId}/driver_id == auth.uid`**, and `driver_id` in the payload must be itself.
- Everyone in the institution (students included) can read a single `bus_locations/{busId}`, `active_trips/{id}`, `driver_status/{uid}`, `sos_alerts/{id}` of their institution. Lists are readable by the Main Admin, or by members **with the query `orderByChild('institution_id').equalTo(myInstitution)`** (indexed).
- The Main Admin (`role` claim `admin`) reads/writes everything; the web dashboard therefore shows Android-raised SOS (RTDB live + Firestore history) and all pending registrations.

> Deploy note: buses that existed before `onBusWritten` was deployed get their `/bus_assignments` entry the next time the bus doc is written (e.g. re-save the driver assignment once), otherwise their driver can't stream location.

## Cloud Functions used by the Android app (region `asia-south1`)
| callable | caller | does |
|---|---|---|
| `listPublicInstitutions()` | anyone (no sign-in) | `{institutions:[{institution_id, name, institution_type, city}]}` — active only |
| `requestInstitution({institution_id})` | pending `user` | changes the requested institution |
| `departmentApproveUser({uid, role})` | active Department | approves a request to its institution as `driver`/`student`, sets claims |
| `departmentRejectUser({uid})` | active Department | rejects a request to its institution |
| `departmentSetUserStatus({uid, status})` | active Department | `active`/`inactive` for its own drivers/students (also disables Auth); can't undo a Main-Admin suspension |
| `sendInstitutionNotification({title, message, notification_type?, roles?, bus_id?})` | active Department | push + record, own institution only |

Triggers: `onUserCreated`, `onBusWritten`, `onTripWritten` (Firestore, `asia-south1`), `onSosCreated` (RTDB, `us-central1`).

## FCM
Android channel ids (must match the app): `trips`, `alerts` (SOS / alert / emergency, high priority), `announcements` (announcement / maintenance), `general` (everything else, e.g. registration, assignment).
`data` keys: `type` (`trip_started|trip_completed|sos|announcement|registration|assignment|alert|general`), `trip_id`, `bus_id`, `alert_id`, `notification_id` (+ `notification_type` with the admin's original type). Admin types `emergency`→`alert`, `maintenance`→`announcement` in `data.type`. Invalid tokens are pruned automatically; each FCM batch times out after `PUSH_TIMEOUT_MS` (default 60 s).

## Custom claims (set by Cloud Functions only)
`{ role, institution_id, institution_type }`
