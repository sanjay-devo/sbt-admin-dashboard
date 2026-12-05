import { memo, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { orderBy, limit, where, Timestamp, type QueryConstraint } from 'firebase/firestore';
import { Building2, School, GraduationCap, Users, UserRound, Bus, Route as RouteIcon, Ban, Plus, Send, UserPlus, MapPinned, Download, Siren } from 'lucide-react';
import { useData, busLabel } from '../context/DataContext';
import { useCollection, useCount, useTick, type CountFilter } from '../lib/hooks';
import { useActiveTrips, useBusLocations, useOpenSos } from '../lib/live';
import { useLiveSelector } from '../lib/liveStore';
import { mapActiveTrip, mapBusLocation } from '../lib/rtdb';
import { useUsers } from '../lib/users';
import { fmtDate, fmtNum, inRange, timeAgo, cap } from '../lib/format';
import { usePlatformSettings } from '../lib/settings';
import type { ActivityDoc, NotificationDoc, UserDoc } from '../lib/types';
import { Empty, ErrorState, Logo, PageHead, Stat, StatusBadge, Avatar, DateFilter } from '../components/ui';
import BusMap, { type MapPoint } from '../components/BusMap';

const dayStart = (d: string) => Timestamp.fromDate(new Date(d + 'T00:00:00'));
const dayEnd = (d: string) => Timestamp.fromDate(new Date(d + 'T23:59:59.999'));
const v = (c: { count: number | null; error: string | null }) => (c.error ? '—' : c.count === null ? null : fmtNum(c.count));

/**
 * Overview. Static parts (counts, recent lists) render once; live parts (GPS map, active trips, SOS,
 * "reporting GPS now") are isolated components subscribed to the live store, so a GPS tick re-renders
 * only the map card and — when the number actually changes — the bus stat.
 * Counts are aggregation queries fetched once (cached 60 s, refreshed on tab focus) instead of polled every minute.
 */
export default function Overview() {
  useTick(60000);
  const nav = useNavigate();
  const { institutions, institutionsLoading, institutionsError, instMap } = useData();
  const [inst, setInst] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const instF: CountFilter[] = inst ? [['institution_id', '==', inst]] : [];
  const cInst = useCount('institutions', []);
  const cSchools = useCount('institutions', [['institution_type', '==', 'school'], ['status', '==', 'active']]);
  const cColleges = useCount('institutions', [['institution_type', '==', 'college'], ['status', '==', 'active']]);
  const cStudents = useCount('users', [['role', '==', 'student'], ...instF]);
  const cDrivers = useCount('users', [['role', '==', 'driver'], ...instF]);
  const cBuses = useCount('buses', instF);
  const cSusp = useCount('users', [['status', '==', 'suspended'], ...instF]);

  const notifs = useCollection<NotificationDoc>('notifications', [orderBy('created_at', 'desc'), limit(5)], 'recent');
  const activity = useCollection<ActivityDoc>('activity_logs', [orderBy('created_at', 'desc'), limit(40)], 'recent');
  // Newest 8 registrations straight from the server (was: download every user, sort client-side).
  const recentUsersQ: QueryConstraint[] = [
    ...(inst ? [where('institution_id', '==', inst)] : []),
    ...(from ? [where('created_at', '>=', dayStart(from))] : []),
    ...(to ? [where('created_at', '<=', dayEnd(to))] : []),
    orderBy('created_at', 'desc'), limit(8),
  ];
  const recentUsers = useCollection<UserDoc>('users', recentUsersQ, `recent|${inst}|${from}|${to}`);

  const recentInst = useMemo(() => institutions.filter((i) => (!inst || i.id === inst) && inRange(i.created_at, from, to)).slice(0, 6), [institutions, inst, from, to]);
  const activityF = useMemo(() => activity.data.filter((a) => (!inst || a.institution_id === inst) && inRange(a.created_at, from, to)).slice(0, 8), [activity.data, inst, from, to]);

  return (
    <>
      <PageHead
        title="Overview"
        sub="Platform-wide summary across all schools and colleges"
        actions={
          <div className="toolbar" style={{ margin: 0 }}>
            <select className="select" value={inst} onChange={(e) => setInst(e.target.value)} aria-label="Filter by institution">
              <option value="">All institutions</option>
              {institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </select>
            <DateFilter label="From" value={from} onChange={setFrom} />
            <DateFilter label="To" value={to} onChange={setTo} />
          </div>
        }
      />

      {cInst.error && <div className="section"><ErrorState error={cInst.error} /></div>}

      <div className="grid grid-4 section">
        <Stat label="Total Institutions" icon={<Building2 size={14} />} value={v(cInst)} onClick={() => nav('/institutions')} />
        <Stat label="Active Schools" icon={<School size={14} />} value={v(cSchools)} onClick={() => nav('/institutions?type=school&status=active')} />
        <Stat label="Active Colleges" icon={<GraduationCap size={14} />} value={v(cColleges)} onClick={() => nav('/institutions?type=college&status=active')} />
        <Stat label="Total Students" icon={<Users size={14} />} value={v(cStudents)} onClick={() => nav('/users?role=student')} />
        <Stat label="Total Drivers" icon={<UserRound size={14} />} value={v(cDrivers)} onClick={() => nav('/users?role=driver')} />
        <BusesStat value={v(cBuses)} inst={inst} />
        <ActiveTripsStat inst={inst} />
        <Stat label="Suspended Accounts" icon={<Ban size={14} />} value={v(cSusp)} onClick={() => nav('/users?status=suspended')} />
      </div>

      <div className="card card-pad section">
        <div className="row row-wrap" style={{ gap: 8 }}>
          <span className="small muted" style={{ marginRight: 4 }}>Quick actions</span>
          <Link to="/institutions?new=1" className="btn btn-primary btn-sm"><Plus size={14} /> Add institution</Link>
          <Link to="/school-admins?invite=1" className="btn btn-secondary btn-sm"><UserPlus size={14} /> Invite admin</Link>
          <Link to="/notifications?compose=1" className="btn btn-secondary btn-sm"><Send size={14} /> Send notification</Link>
          <Link to="/live-tracking" className="btn btn-secondary btn-sm"><MapPinned size={14} /> Live map</Link>
          <Link to="/reports" className="btn btn-secondary btn-sm"><Download size={14} /> Export reports</Link>
        </div>
      </div>

      <SosCard inst={inst} />

      <div className="grid grid-2 section">
        <LiveMapCard inst={inst} />
        <ActiveTripsCard inst={inst} />
      </div>

      <div className="grid grid-2 section">
        <div className="card">
          <div className="card-head"><span className="h3">Recently registered institutions</span><Link to="/institutions" className="btn btn-ghost btn-sm">View all</Link></div>
          {institutionsLoading && !institutions.length ? <ListSkeleton /> : institutionsError ? <ErrorState error={institutionsError} /> : !recentInst.length ? <Empty title="No institutions" text="Add your first school or college." /> : (
            <ul className="list">
              {recentInst.map((i) => (
                <li key={i.id} className="list-item" style={{ cursor: 'pointer' }} onClick={() => nav(`/institutions/${i.id}`)}>
                  <Logo name={i.name} src={i.logo_url} />
                  <div style={{ flex: 1, minWidth: 0 }}><div className="truncate">{i.name}</div><div className="caption">{cap(i.institution_type)} · {i.city || '—'} · {fmtDate(i.created_at)}</div></div>
                  <StatusBadge value={i.status} />
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="card">
          <div className="card-head"><span className="h3">Recent user registrations</span><Link to="/users" className="btn btn-ghost btn-sm">View all</Link></div>
          {recentUsers.loading && !recentUsers.data.length ? <ListSkeleton /> : recentUsers.error ? <ErrorState error={recentUsers.error} /> : !recentUsers.data.length ? <Empty title="No users yet" /> : (
            <ul className="list">
              {recentUsers.data.map((u) => (
                <li key={u.id} className="list-item" style={{ cursor: 'pointer' }} onClick={() => nav(`/users?user=${u.id}`)}>
                  <Avatar name={u.name} src={u.photo_url} />
                  <div style={{ flex: 1, minWidth: 0 }}><div className="truncate">{u.name || u.email || u.id}</div><div className="caption truncate">{cap(u.role)} · {instMap.get(u.institution_id || '')?.name || 'No institution'} · {timeAgo(u.created_at)}</div></div>
                  {u.approval_status === 'pending' ? <StatusBadge value="pending" /> : <StatusBadge value={u.status || 'active'} />}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="grid grid-2 section">
        <div className="card">
          <div className="card-head"><span className="h3">Institution activity</span></div>
          {activity.loading && !activity.data.length ? <ListSkeleton /> : activity.error ? <ErrorState error={activity.error} /> : !activityF.length ? <Empty title="No activity yet" text="Admin actions are logged here automatically." /> : (
            <ul className="list">
              {activityF.map((a) => (
                <li key={a.id} className="list-item">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="truncate">{cap(a.action)}{a.institution_id ? ` · ${instMap.get(a.institution_id)?.name || a.institution_id}` : ''}</div>
                    <div className="caption">{a.actor_email || 'system'} · {timeAgo(a.created_at)}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="card">
          <div className="card-head"><span className="h3">Recent notifications</span><Link to="/notifications" className="btn btn-ghost btn-sm">History</Link></div>
          {notifs.loading && !notifs.data.length ? <ListSkeleton /> : notifs.error ? <ErrorState error={notifs.error} /> : !notifs.data.length ? <Empty title="No notifications sent" /> : (
            <ul className="list">
              {notifs.data.map((n) => (
                <li key={n.id} className="list-item">
                  <div style={{ flex: 1, minWidth: 0 }}><div className="truncate">{n.title}</div><div className="caption truncate">{cap(n.target_audience)} · {timeAgo(n.created_at)}</div></div>
                  <StatusBadge value={n.status} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
}

function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <ul className="list" aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="list-item" aria-hidden="true">
          <div style={{ flex: 1 }}><span className="skeleton" style={{ display: 'block', width: '60%', marginBottom: 6 }} /><span className="skeleton" style={{ display: 'block', width: '40%', height: 12 }} /></div>
        </li>
      ))}
    </ul>
  );
}

function useStaleMs() {
  const { settings } = usePlatformSettings();
  return settings.platform.gps_stale_minutes * 60000;
}

/** "Total buses" + "N reporting GPS now": re-renders only when that number changes, not on every GPS fix. */
const BusesStat = memo(function BusesStat({ value, inst }: { value: string | null; inst: string }) {
  const nav = useNavigate();
  const { busMap } = useData();
  const staleMs = useStaleMs();
  useTick(20000); // re-evaluate staleness without GPS traffic
  const online = useLiveSelector('bus_locations', mapBusLocation, (s) => {
    const now = Date.now();
    let n = 0;
    for (const l of s.list) if ((!inst || l.institution_id === inst || busMap.get(l.bus_id)?.institution_id === inst) && l.updated_at && now - l.updated_at < staleMs) n++;
    return n;
  });
  return <Stat label="Total Buses" icon={<Bus size={14} />} value={value} sub={`${online} reporting GPS now`} onClick={() => nav('/live-tracking')} />;
});

const ActiveTripsStat = memo(function ActiveTripsStat({ inst }: { inst: string }) {
  const nav = useNavigate();
  const { busMap } = useData();
  const r = useLiveSelector('active_trips', mapActiveTrip, (s) => (s.loading ? -1 : s.error ? -2 : s.list.filter((t) => !inst || t.institution_id === inst || busMap.get(t.bus_id || '')?.institution_id === inst).length));
  return <Stat label="Active Trips" icon={<RouteIcon size={14} />} value={r === -1 ? null : r === -2 ? '—' : fmtNum(r)} sub="Live from Realtime Database" onClick={() => nav('/trips?status=active')} />;
});

const SosCard = memo(function SosCard({ inst }: { inst: string }) {
  useTick(20000);
  const { instMap, busMap } = useData();
  const { list } = useOpenSos();
  const sosF = useMemo(() => list.filter((s) => !inst || s.institution_id === inst), [list, inst]);
  const drivers = useUsers(useMemo(() => sosF.slice(0, 5).map((s) => s.driver_id), [sosF]));
  if (!sosF.length) return null;
  return (
    <div className="card section" style={{ borderColor: 'color-mix(in srgb, var(--danger) 40%, var(--border))' }}>
      <div className="card-head">
        <div className="row"><Siren size={16} style={{ color: 'var(--danger)' }} /><span className="h3">Emergency / SOS alerts</span></div>
        <Link to="/sos" className="btn btn-secondary btn-sm">Open SOS center</Link>
      </div>
      <ul className="list">
        {sosF.slice(0, 5).map((s) => (
          <li key={s.id} className="list-item">
            <StatusBadge value={s.status === 'active' ? 'sos' : s.status} label={cap(s.status)} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="truncate">{instMap.get(s.institution_id || '')?.name || 'Unknown institution'} · {busLabel(busMap.get(s.bus_id || ''), s.bus_id)}</div>
              <div className="caption">{drivers.get(s.driver_id || '')?.name || s.driver_id || 'Unknown driver'} · {timeAgo(s.created_at)}</div>
            </div>
            <Link to={`/sos?alert=${s.id}`} className="btn btn-soft btn-sm">View</Link>
          </li>
        ))}
      </ul>
    </div>
  );
});

const LiveMapCard = memo(function LiveMapCard({ inst }: { inst: string }) {
  const nav = useNavigate();
  const tick = useTick(20000);
  const { busMap, instMap } = useData();
  const staleMs = useStaleMs();
  const locs = useBusLocations();
  const cache = useRef(new Map<string, { l: unknown; stale: boolean; p: MapPoint }>()).current;
  const { points, online } = useMemo(() => {
    const now = Date.now();
    let online = 0;
    const points: MapPoint[] = [];
    for (const l of locs.list) {
      const b = busMap.get(l.bus_id);
      if (inst && l.institution_id !== inst && b?.institution_id !== inst) continue;
      const stale = !l.updated_at || now - l.updated_at > staleMs;
      if (l.updated_at && now - l.updated_at < staleMs) online++;
      const hit = cache.get(l.bus_id);
      if (hit && hit.l === l && hit.stale === stale) { points.push(hit.p); continue; }
      const p: MapPoint = { id: l.bus_id, lat: l.latitude, lng: l.longitude, title: `${busLabel(b, l.bus_id)} · ${instMap.get(l.institution_id || b?.institution_id || '')?.name || ''}`, kind: stale ? 'bus-idle' : 'bus' };
      cache.set(l.bus_id, { l, stale, p });
      points.push(p);
    }
    return { points, online };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locs.list, busMap, instMap, inst, staleMs, tick]);
  const goLive = useMemo(() => () => nav('/live-tracking'), [nav]);
  return (
    <div className="card">
      <div className="card-head"><span className="h3">Live bus tracking</span><Link to="/live-tracking" className="btn btn-ghost btn-sm">Open</Link></div>
      <div className="card-body">
        <div className="row small muted" style={{ marginBottom: 10, gap: 16 }}>
          <span>{online} online</span><span>{points.length - online} stale/offline</span>
        </div>
        {locs.error ? <ErrorState error={locs.error} /> : <BusMap points={points} height={280} fitKey={'ov' + inst} onSelect={goLive} />}
      </div>
    </div>
  );
});

const ActiveTripsCard = memo(function ActiveTripsCard({ inst }: { inst: string }) {
  useTick(20000);
  const nav = useNavigate();
  const { busMap, instMap } = useData();
  const trips = useActiveTrips();
  const tripsF = useMemo(() => trips.list.filter((t) => !inst || t.institution_id === inst || busMap.get(t.bus_id || '')?.institution_id === inst).slice(0, 7), [trips.list, inst, busMap]);
  const drivers = useUsers(useMemo(() => tripsF.map((t) => t.driver_id), [tripsF]));
  return (
    <div className="card">
      <div className="card-head"><span className="h3">Active trips</span><Link to="/trips?status=active" className="btn btn-ghost btn-sm">All trips</Link></div>
      {trips.loading ? <ListSkeleton /> : trips.error ? <ErrorState error={trips.error} /> : !tripsF.length ? <Empty title="No active trips" text="Trips started from the driver app appear here in real time." /> : (
        <ul className="list">
          {tripsF.map((t) => (
            <li key={t.trip_id} className="list-item clickable" style={{ cursor: 'pointer' }} onClick={() => nav(`/trips/${t.trip_id}`)}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="truncate">{busLabel(busMap.get(t.bus_id || ''), t.bus_id)} · {drivers.get(t.driver_id || '')?.name || 'Driver'}</div>
                <div className="caption truncate">{instMap.get(t.institution_id || busMap.get(t.bus_id || '')?.institution_id || '')?.name || '—'} · started {timeAgo(t.started_at)}</div>
              </div>
              <StatusBadge value="active" />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});
