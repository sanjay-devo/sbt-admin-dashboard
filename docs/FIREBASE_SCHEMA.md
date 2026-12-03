# SBT Firebase data contract (web + Android)

All field names are **snake_case**. Timestamps written by Cloud Functions are Firestore `Timestamp`s; the dashboard also accepts epoch millis or ISO strings written by the app.

## Roles
`admin` · `school` · `driver` · `student` — no other roles. Schools **and** colleges use `school`; tell them apart with `institution_type` (`school` | `college`). Approval is a separate field, never a role.

## Firestore

### `/users/{uid}`
| field | type | notes |
|---|---|---|
| uid, name, email, phone | string | |
| role | string | `admin` \| `school` \| `driver` \| `student` (set by Cloud Functions; self-registration may only create `driver`/`student`) |
| institution_id | string \| null | null for `admin` |
| institution_type | string \| null | copied from the institution |
| status | string | `active` \| `inactive` \| `suspended` |
| approval_status | string | `pending` \| `approved` \| `rejected` |
| is_institution_admin | bool | true for institution administrators |
| fcm_token / fcm_tokens | string / string[] | device push tokens (app writes these) |
| photo_url | string | optional |
| created_at, last_login | timestamp | |

### `/institutions/{institution_id}`
Doc ID = `institution_id` (auto-generated, `SCH-XXXXXX` / `COL-XXXXXX`).
`institution_id, name, institution_type, email, phone, address, city, state, pin_code, contact_person, logo_url, admin_uid, status (active|inactive|suspended), created_at, updated_at`

### `/buses/{busId}`
`bus_id, registration_number, bus_number, institution_id, driver_id, route_id, capacity, status, created_at`

### `/routes/{routeId}`
`route_id, name, institution_id, bus_id, stops[], status, created_at`

### `/trips/{tripId}`
`trip_id, institution_id, bus_id, driver_id, route_id, start_time, end_time, status (active|completed|cancelled|scheduled), distance (km), trip_type, path[] ({latitude, longitude})`
Legacy statuses `started`/`ongoing` and `ended` are understood as active/completed.

### `/student_assignments/{assignmentId}`
`student_id, institution_id, bus_id, route_id, stop, created_at`

### `/sos_alerts/{alertId}` (permanent record, mirrored from RTDB by `onSosCreated`)
`alert_id, institution_id, bus_id, driver_id, trip_id, latitude, longitude, message, status (active|acknowledged|resolved), created_at, acknowledged_at, acknowledged_by, resolved_at, resolved_by, resolution_note`

### `/notifications/{notificationId}` (written by `sendNotification`)
`title, message, target_audience (all_institutions|selected_institutions|selected_users|user_group), notification_type (general|announcement|alert|maintenance|emergency), institution_ids[], user_ids[], roles[], status (queued|sent|partial|failed|no_recipients), recipient_count, token_count, success_count, failure_count, error, sent_by, created_at`
The app can query its own notifications with `where('institution_ids','array-contains', myInstitution)`, `where('user_ids','array-contains', uid)` or `where('target_audience','==','all_institutions')`.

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
| `/bus_locations/{busId}` | `latitude, longitude, speed (km/h), heading, updated_at (ms), driver_id, institution_id, trip_id, is_active` | driver app |
| `/active_trips/{tripId}` | `trip_id, bus_id, driver_id, institution_id, route_id, start_time (ms), status, path/{pushId}: {latitude, longitude}` | driver app |
| `/driver_status/{driverId}` | `online, status, bus_id, institution_id, updated_at` | driver app |
| `/sos_alerts/{alertId}` | `driver_id, bus_id, institution_id, trip_id, latitude, longitude, message, status, created_at (ms)` | driver app creates; admin updates via function |

`institution_id` is **required** on every RTDB record — rules use it with the user's `institution_id` custom claim for isolation. Claims are issued by Cloud Functions when an account is approved/assigned.

## Custom claims (set by Cloud Functions only)
`{ role, institution_id, institution_type }`
