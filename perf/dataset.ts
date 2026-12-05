// Synthetic dataset sized like a mid-size deployment. Deterministic (no Math.random).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { fs, Timestamp } from './fakeFirestore';
import { rt } from './fakeDatabase';

export const N = { institutions: 40, users: 6000, buses: 200, routes: 200, locations: 150, activeTrips: 60, sos: 3, trips: 1500, notifications: 120, activity: 400 };
const token = (i: number) => 'f'.repeat(140) + String(i).padStart(12, '0');
const T0 = Date.UTC(2026, 0, 1) / 1000;

export function seed() {
  fs.data.clear();
  const col = (name: string) => { const m = new Map<string, any>(); fs.data.set(name, m); return m; };
  const inst = col('institutions');
  for (let i = 0; i < N.institutions; i++) inst.set(`I${i}`, { institution_id: `I${i}`, name: `Institution ${i}`, institution_type: i % 3 ? 'school' : 'college', status: i % 7 ? 'active' : 'inactive', city: 'Bhopal', state: 'MP', email: `i${i}@x.in`, created_at: new Timestamp(T0 + i * 86400) });
  const users = col('users');
  // ~2 department admins per institution, one driver per bus, ~100 pending registrations, the rest students.
  const roleOf = (i: number) => (i === 0 ? 'admin' : i <= 2 * N.institutions ? 'school' : i % 30 === 7 ? 'driver' : i % 60 === 1 ? 'user' : 'student');
  for (let i = 0; i < N.users; i++) {
    const role = roleOf(i);
    users.set(`U${i}`, { uid: `U${i}`, name: `User ${i}`, email: `user${i}@example.com`, phone: `+91 98${String(i).padStart(8, '0')}`, role, institution_id: role === 'admin' || role === 'user' ? null : `I${i % N.institutions}`, status: i % 50 === 0 ? 'suspended' : 'active', approval_status: role === 'user' ? 'pending' : 'approved', created_at: new Timestamp(T0 + i * 600), last_login: new Timestamp(T0 + i * 700), fcm_tokens: [token(i)] });
  }
  const buses = col('buses');
  for (let i = 0; i < N.buses; i++) buses.set(`B${i}`, { bus_id: `B${i}`, registration_number: `MP04 ${1000 + i}`, institution_id: `I${i % N.institutions}`, driver_id: `U${7 + 30 * i}`, route_id: `R${i}`, status: 'active', created_at: new Timestamp(T0) });
  const routes = col('routes');
  for (let i = 0; i < N.routes; i++) routes.set(`R${i}`, { route_id: `R${i}`, name: `Route ${i}`, institution_id: `I${i % N.institutions}`, stops: [{ name: 'A', latitude: 23.2, longitude: 77.4, order: 0 }, { name: 'B', latitude: 23.3, longitude: 77.5, order: 1 }] });
  const trips = col('trips');
  for (let i = 0; i < N.trips; i++) trips.set(`T${i}`, { trip_id: `T${i}`, bus_id: `B${i % N.buses}`, institution_id: `I${i % N.institutions}`, driver_id: `U${7 + 30 * (i % N.buses)}`, status: i % 10 ? 'completed' : 'cancelled', start_time: new Timestamp(T0 + i * 3600) });
  const notifs = col('notifications');
  for (let i = 0; i < N.notifications; i++) notifs.set(`N${i}`, { title: `Notice ${i}`, message: 'Hello', target_audience: 'all_institutions', institution_ids: [], user_ids: [], status: 'sent', sent_by: 'U0', created_at: new Timestamp(T0 + i * 7200) });
  const act = col('activity_logs');
  for (let i = 0; i < N.activity; i++) act.set(`A${i}`, { action: 'user_activated', actor_email: 'admin@x.in', institution_id: `I${i % N.institutions}`, created_at: new Timestamp(T0 + i * 900) });
  const sosFs = col('sos_alerts');
  for (let i = 0; i < 50; i++) sosFs.set(`S${i}`, { alert_id: `S${i}`, bus_id: `B${i}`, institution_id: `I${i % N.institutions}`, driver_id: `U${7 + 30 * i}`, status: 'resolved', created_at: new Timestamp(T0 + i * 86400) });
  for (const s of ['platform', 'map', 'notifications']) (fs.data.get('settings') || col('settings')).set(s, {});

  rt.tree = { bus_locations: {}, active_trips: {}, sos_alerts: {}, driver_status: {} };
  const now = Date.now();
  for (let i = 0; i < N.locations; i++) rt.tree.bus_locations[`B${i}`] = { bus_id: `B${i}`, latitude: 23.2 + i / 1000, longitude: 77.4 + i / 1000, speed: 30, heading: 90, updated_at: now, driver_id: `U${7 + 30 * i}`, institution_id: `I${i % N.institutions}`, is_active: true };
  for (let i = 0; i < N.activeTrips; i++) rt.tree.active_trips[`AT${i}`] = { trip_id: `AT${i}`, bus_id: `B${i}`, driver_id: `U${7 + 30 * i}`, institution_id: `I${i % N.institutions}`, status: 'active', start_time: now - 600000 };
  for (let i = 0; i < N.sos; i++) rt.tree.sos_alerts[`RS${i}`] = { alert_id: `RS${i}`, bus_id: `B${i}`, driver_id: `U${7 + 30 * i}`, institution_id: `I${i}`, latitude: 23.2, longitude: 77.4, status: 'active', created_at: now - 60000 };
}
