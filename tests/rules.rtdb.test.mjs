const NS = 'demo-sbt-default-rtdb', BASE = 'http://127.0.0.1:9000';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (uid, claims) => uid ? `${b64({alg:'none',typ:'JWT'})}.${b64({ sub: uid, user_id: uid, uid, iat: Math.floor(Date.now()/1000), exp: Math.floor(Date.now()/1000)+3600, aud:'demo-sbt', iss:'https://securetoken.google.com/demo-sbt', ...claims })}.` : null;
async function req(method, path, uid, claims, body) {
  const h = { 'Content-Type': 'application/json' };
  let q = '';
  if (uid === 'owner') h.Authorization = 'Bearer owner'; else if (uid) q = '&auth=' + tok(uid, claims);
  const r = await fetch(`${BASE}/${path}.json?ns=${NS}${q}`, { method, headers: h, body: body !== undefined && body !== null ? JSON.stringify(body) : undefined });
  return r.status;
}
import { readFileSync } from 'fs';
let s = await fetch(`${BASE}/.settings/rules.json?ns=${NS}`, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: readFileSync(new URL('../database.rules.json', import.meta.url),'utf8') });
console.log('rules load', s.status, s.status !== 200 ? await s.text() : '');
await req('PUT', 'bus_locations/b1', 'owner', null, { latitude: 1, longitude: 2, institution_id: 'SCH-A', driver_id: 'driver1' });
// Server-written mirror of buses/{id}.driver_id (Cloud Function onBusWritten)
await req('PUT', 'bus_assignments', 'owner', null, { b1: { bus_id: 'b1', driver_id: 'driver1', institution_id: 'SCH-A', status: 'active' }, b2: { bus_id: 'b2', driver_id: 'driver2', institution_id: 'SCH-A', status: 'active' }, bB: { bus_id: 'bB', driver_id: 'driverB', institution_id: 'SCH-B' } });
await req('PUT', 'bus_locations/bB', 'owner', null, { latitude: 1, longitude: 2, institution_id: 'SCH-B', driver_id: 'driverB' });
const A = { role: 'admin' }, S = { role: 'school', institution_id: 'SCH-A' }, D = { role: 'driver', institution_id: 'SCH-A' }, D2 = { role: 'driver', institution_id: 'SCH-A' }, DB = { role: 'driver', institution_id: 'SCH-B' }, ST = { role: 'student', institution_id: 'SCH-A' }, SB = { role: 'student', institution_id: 'SCH-B' };
let pass=0, fail=0;
const t = async (name, p, ok) => { const st = await p; const good = ok ? st === 200 : st !== 200; good ? pass++ : fail++; console.log(good ? '✓' : '✗', name, st); };
await t('RTDB admin reads all bus_locations', req('GET','bus_locations','admin1',A), true);
await t('RTDB school cannot read all bus_locations', req('GET','bus_locations','school1',S), false);
await t('RTDB driver reads own-inst bus', req('GET','bus_locations/b1','driver1',D), true);
await t('RTDB other-inst driver cannot read bus', req('GET','bus_locations/b1','driverB',DB), false);
await t('RTDB driver writes own-inst location', req('PUT','bus_locations/b1','driver1',D,{ bus_id:'b1', latitude: 23.2, longitude: 77.4, accuracy: 5, speed: 30, heading: 90, timestamp: Date.now(), updated_at: { '.sv': 'timestamp' }, institution_id:'SCH-A', driver_id:'driver1', trip_id:'t1', is_active: true }), true);
await t('RTDB other-inst driver cannot hijack bus', req('PUT','bus_locations/b1','driverB',DB,{ latitude: 1, longitude: 1, institution_id:'SCH-B' }), false);
await t('RTDB invalid latitude rejected', req('PUT','bus_locations/b1','driver1',D,{ latitude: 200, longitude: 1, institution_id:'SCH-A', driver_id:'driver1' }), false);
await t('RTDB driver raises SOS', req('PUT','sos_alerts/s1','driver1',D,{ alert_id:'s1', driver_id:'driver1', driver_name:'D', bus_id:'b1', institution_id:'SCH-A', trip_id:'t1', latitude: 23.2, longitude: 77.4, message:'help', status:'active', created_at: { '.sv': 'timestamp' } }), true);
await t('RTDB driver cannot spoof SOS for another driver', req('PUT','sos_alerts/s2','driver1',D,{ driver_id:'x', institution_id:'SCH-A', status:'active' }), false);
await t('RTDB anon cannot read SOS', req('GET','sos_alerts',null,null), false);
await t('RTDB admin reads SOS', req('GET','sos_alerts','admin1',A), true);
await t('RTDB root write blocked', req('PUT','hack','admin1',A,{a:1}), false);

// ---------- Android contract (2026-12-03): own-bus checks via bus_assignments ----------
await t('RTDB same-inst driver cannot write a bus not assigned to them', req('PUT','bus_locations/b1','driver2',D2,{ latitude: 1, longitude: 1, institution_id:'SCH-A', driver_id:'driver2' }), false);
await t('RTDB driver2 writes own assigned bus b2', req('PUT','bus_locations/b2','driver2',D2,{ latitude: 1, longitude: 1, institution_id:'SCH-A', driver_id:'driver2' }), true);
await t('RTDB driver cannot write location with spoofed driver_id', req('PUT','bus_locations/b1','driver1',D,{ latitude: 1, longitude: 1, institution_id:'SCH-A', driver_id:'driver2' }), false);
await t('RTDB driver PATCH is_active=false on own bus (end trip)', req('PATCH','bus_locations/b1','driver1',D,{ is_active: false }), true);
await t('RTDB unapproved (no claims) user cannot write bus', req('PUT','bus_locations/b1','driver1',{},{ latitude: 1, longitude: 1, institution_id:'SCH-A', driver_id:'driver1' }), false);
await t('RTDB student reads own-inst bus location', req('GET','bus_locations/b1','student1',ST), true);
await t('RTDB student of other inst cannot read bus', req('GET','bus_locations/b1','studentB',SB), false);
await t('RTDB student cannot write bus location', req('PUT','bus_locations/b1','student1',ST,{ latitude: 1, longitude: 1, institution_id:'SCH-A', driver_id:'student1' }), false);
await t('RTDB department queries own-inst bus_locations', req('GET','bus_locations','school1',S).then(() => fetch(`${BASE}/bus_locations.json?ns=${NS}&orderBy=%22institution_id%22&equalTo=%22SCH-A%22&auth=${tok('school1',S)}`)).then((r) => r.status), true);
await t('RTDB department cannot query other inst bus_locations', fetch(`${BASE}/bus_locations.json?ns=${NS}&orderBy=%22institution_id%22&equalTo=%22SCH-B%22&auth=${tok('school1',S)}`).then((r) => r.status), false);
await t('RTDB client cannot write bus_assignments', req('PUT','bus_assignments/b1','school1',S,{ driver_id:'school1', institution_id:'SCH-A' }), false);
await t('RTDB driver reads own bus_assignment', req('GET','bus_assignments/b1','driver1',D), true);
// active_trips
const trip = { trip_id:'t1', bus_id:'b1', driver_id:'driver1', institution_id:'SCH-A', route_id:'r1', start_time: Date.now(), status:'active', last_update: Date.now() };
await t('RTDB driver creates active_trip for own bus', req('PUT','active_trips/t1','driver1',D,trip), true);
await t('RTDB driver appends path point', req('POST','active_trips/t1/path','driver1',D,{ latitude: 23.1, longitude: 77.1, t: Date.now() }), true);
await t('RTDB driver cannot create active_trip for unassigned bus', req('PUT','active_trips/t2','driver1',D,{ ...trip, trip_id:'t2', bus_id:'b2' }), false);
await t('RTDB driver2 cannot modify driver1 trip', req('PATCH','active_trips/t1','driver2',D2,{ last_update: 1 }), false);
await t('RTDB student reads own-inst active trip', req('GET','active_trips/t1','student1',ST), true);
await t('RTDB driver removes own active_trip (end)', req('DELETE','active_trips/t1','driver1',D), true);
// driver_status
await t('RTDB driver writes own status', req('PUT','driver_status/driver1','driver1',D,{ online: true, status:'on_trip', bus_id:'b1', institution_id:'SCH-A', trip_id:'t1', updated_at: { '.sv': 'timestamp' } }), true);
await t('RTDB driver sets offline (onDisconnect-style child write)', req('PUT','driver_status/driver1/online','driver1',D,false), true);
await t('RTDB driver cannot write another driver status', req('PUT','driver_status/driver2','driver1',D,{ online: true, institution_id:'SCH-A' }), false);
await t('RTDB driver status with unassigned bus rejected', req('PUT','driver_status/driver1','driver1',D,{ online: true, bus_id:'b2', institution_id:'SCH-A' }), false);
await t('RTDB department reads driver_status of own inst', req('GET','driver_status/driver1','school1',S), true);
// SOS
await t('RTDB driver cannot raise SOS for unassigned bus', req('PUT','sos_alerts/s3','driver1',D,{ driver_id:'driver1', bus_id:'b2', institution_id:'SCH-A', status:'active' }), false);
await t('RTDB driver cannot overwrite existing SOS', req('PATCH','sos_alerts/s1','driver1',D,{ status:'resolved' }), false);
await t('RTDB department acknowledges own-inst SOS', req('PATCH','sos_alerts/s1','school1',S,{ status:'acknowledged', acknowledged_by:'school1' }), true);
await t('RTDB department queries own-inst SOS', fetch(`${BASE}/sos_alerts.json?ns=${NS}&orderBy=%22institution_id%22&equalTo=%22SCH-A%22&auth=${tok('school1',S)}`).then((r) => r.status), true);
await t('RTDB other-inst user cannot read SOS', req('GET','sos_alerts/s1','studentB',SB), false);

console.log(`RTDB: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
