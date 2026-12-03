import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { orderBy, limit } from 'firebase/firestore';
import { Building2, School, GraduationCap, Users, UserRound, Bus, Route as RouteIcon, Ban, Plus, Send, UserPlus, MapPinned, Download, Siren } from 'lucide-react';
import { useData, busLabel } from '../context/DataContext';
import { useCollection, useCount, useRtdbList, useTick } from '../lib/hooks';
import { mapActiveTrip, mapBusLocation } from '../lib/rtdb';
import { fmtDate, fmtNum, inRange, timeAgo, cap, toMillis } from '../lib/format';
import { usePlatformSettings } from '../lib/settings';
import type { ActivityDoc, NotificationDoc } from '../lib/types';
import { Empty, ErrorState, Loading, Logo, PageHead, Stat, StatusBadge, Avatar } from '../components/ui';
import BusMap, { type MapPoint } from '../components/BusMap';

export default function Overview() {
  useTick(20000);
  const nav = useNavigate();
  const { institutions, institutionsLoading, institutionsError, instMap, users, usersLoading, userMap, busMap, liveSos } = useData();
  const { settings } = usePlatformSettings();
  const [inst, setInst] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const instF: [string, '==', unknown][] = inst ? [['institution_id', '==', inst]] : [];
  const k = inst || 'all';
  const cInst = useCount('institutions', [], 'all');
  const cSchools = useCount('institutions', [['institution_type', '==', 'school'], ['status', '==', 'active']], 'as');
  const cColleges = useCount('institutions', [['institution_type', '==', 'college'], ['status', '==', 'active']], 'ac');
  const cStudents = useCount('users', [['role', '==', 'student'], ...instF], 'st' + k);
  const cDrivers = useCount('users', [['role', '==', 'driver'], ...instF], 'dr' + k);
  const cBuses = useCount('buses', instF, 'bu' + k);
  const cSusp = useCount('users', [['status', '==', 'suspended'], ...instF], 'su' + k);

  const locs = useRtdbList('bus_locations', mapBusLocation);
  const activeTrips = useRtdbList('active_trips', mapActiveTrip);
  const notifs = useCollection<NotificationDoc>('notifications', [orderBy('created_at', 'desc'), limit(5)], 'recent');
  const activity = useCollection<ActivityDoc>('activity_logs', [orderBy('created_at', 'desc'), limit(40)], 'recent');

  const staleMs = settings.platform.gps_stale_minutes * 60000;
  const tripsF = activeTrips.data.filter((t) => !inst || t.institution_id === inst || busMap.get(t.bus_id || '')?.institution_id === inst);
  const locsF = locs.data.filter((l) => !inst || l.institution_id === inst || busMap.get(l.bus_id)?.institution_id === inst);
  const onlineBuses = locsF.filter((l) => l.updated_at && Date.now() - l.updated_at < staleMs);
  const sosF = liveSos.filter((s) => !inst || s.institution_id === inst);

  const recentInst = useMemo(() => institutions.filter((i) => (!inst || i.id === inst) && inRange(i.created_at, from, to)).slice(0, 6), [institutions, inst, from, to]);
  const recentUsers = useMemo(
    () => [...users].filter((u) => (!inst || u.institution_id === inst) && inRange(u.created_at, from, to)).sort((a, b) => toMillis(b.created_at) - toMillis(a.created_at)).slice(0, 8),
    [users, inst, from, to],
  );
  const activityF = activity.data.filter((a) => (!inst || a.institution_id === inst) && inRange(a.created_at, from, to)).slice(0, 8);

  const points: MapPoint[] = locsF.map((l) => {
    const b = busMap.get(l.bus_id);
    const stale = !l.updated_at || Date.now() - l.updated_at > staleMs;
    return { id: l.bus_id, lat: l.latitude, lng: l.longitude, title: `${busLabel(b, l.bus_id)} · ${instMap.get(l.institution_id || b?.institution_id || '')?.name || ''}`, kind: stale ? 'bus-idle' : 'bus' };
  });

  const v = (c: { count: number | null; error: string | null }) => (c.error ? '—' : c.count === null ? null : fmtNum(c.count));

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
            <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
            <input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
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
        <Stat label="Total Buses" icon={<Bus size={14} />} value={v(cBuses)} sub={`${onlineBuses.length} reporting GPS now`} onClick={() => nav('/live-tracking')} />
        <Stat label="Active Trips" icon={<RouteIcon size={14} />} value={activeTrips.loading ? null : activeTrips.error ? '—' : fmtNum(tripsF.length)} sub="Live from Realtime Database" onClick={() => nav('/trips?status=active')} />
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

      {sosF.length > 0 && (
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
                  <div className="caption">{userMap.get(s.driver_id || '')?.name || s.driver_id || 'Unknown driver'} · {timeAgo(s.created_at)}</div>
                </div>
                <Link to={`/sos?alert=${s.id}`} className="btn btn-soft btn-sm">View</Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid grid-2 section">
        <div className="card">
          <div className="card-head"><span className="h3">Live bus tracking</span><Link to="/live-tracking" className="btn btn-ghost btn-sm">Open</Link></div>
          <div className="card-body">
            <div className="row small muted" style={{ marginBottom: 10, gap: 16 }}>
              <span>{onlineBuses.length} online</span><span>{locsF.length - onlineBuses.length} stale/offline</span>
            </div>
            {locs.error ? <ErrorState error={locs.error} /> : <BusMap points={points} height={280} fitKey={'ov' + inst} onSelect={() => nav('/live-tracking')} />}
          </div>
        </div>
        <div className="card">
          <div className="card-head"><span className="h3">Active trips</span><Link to="/trips?status=active" className="btn btn-ghost btn-sm">All trips</Link></div>
          {activeTrips.loading ? <Loading /> : activeTrips.error ? <ErrorState error={activeTrips.error} /> : !tripsF.length ? <Empty title="No active trips" text="Trips started from the driver app appear here in real time." /> : (
            <ul className="list">
              {tripsF.slice(0, 7).map((t) => (
                <li key={t.trip_id} className="list-item clickable" style={{ cursor: 'pointer' }} onClick={() => nav(`/trips/${t.trip_id}`)}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="truncate">{busLabel(busMap.get(t.bus_id || ''), t.bus_id)} · {userMap.get(t.driver_id || '')?.name || 'Driver'}</div>
                    <div className="caption truncate">{instMap.get(t.institution_id || busMap.get(t.bus_id || '')?.institution_id || '')?.name || '—'} · started {timeAgo(t.started_at)}</div>
                  </div>
                  <StatusBadge value="active" />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="grid grid-2 section">
        <div className="card">
          <div className="card-head"><span className="h3">Recently registered institutions</span><Link to="/institutions" className="btn btn-ghost btn-sm">View all</Link></div>
          {institutionsLoading ? <Loading /> : institutionsError ? <ErrorState error={institutionsError} /> : !recentInst.length ? <Empty title="No institutions" text="Add your first school or college." /> : (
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
          {usersLoading ? <Loading /> : !recentUsers.length ? <Empty title="No users yet" /> : (
            <ul className="list">
              {recentUsers.map((u) => (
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
          {activity.loading ? <Loading /> : activity.error ? <ErrorState error={activity.error} /> : !activityF.length ? <Empty title="No activity yet" text="Admin actions are logged here automatically." /> : (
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
          {notifs.loading ? <Loading /> : notifs.error ? <ErrorState error={notifs.error} /> : !notifs.data.length ? <Empty title="No notifications sent" /> : (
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
