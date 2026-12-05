import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { where, orderBy, limit } from 'firebase/firestore';
import { ArrowLeft, Pencil, CheckCircle2, Power, Ban, UserPlus } from 'lucide-react';
import { useData, busLabel, routeLabel } from '../context/DataContext';
import { useCollection, useRtdbList } from '../lib/hooks';
import { mapActiveTrip } from '../lib/rtdb';
import { useAdminActions } from '../lib/useActions';
import { cap, fmtDate, fmtDateTime, fmtKm, normTripStatus, timeAgo } from '../lib/format';
import type { ActivityDoc, NotificationDoc, TripDoc, UserDoc } from '../lib/types';
import { Avatar, DataTable, Empty, ErrorState, Loading, Logo, PageHead, Stat, StatusBadge, Tabs, SearchInput, type Column } from '../components/ui';
import InstitutionForm from '../components/InstitutionForm';
import InviteAdminModal from '../components/InviteAdminModal';
import UserModal from '../components/UserModal';

type Tab = 'overview' | 'admins' | 'users' | 'buses' | 'routes' | 'trips' | 'activity';

export default function InstitutionDetail() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const { instMap, institutionsLoading, users, buses, routes, userMap, busMap, routeMap } = useData();
  const inst = instMap.get(id);
  const actions = useAdminActions();
  const [tab, setTab] = useState<Tab>('overview');
  const [edit, setEdit] = useState(false);
  const [invite, setInvite] = useState(false);
  const [openUser, setOpenUser] = useState<UserDoc | null>(null);
  const [uq, setUq] = useState('');
  const [urole, setUrole] = useState('');

  const trips = useCollection<TripDoc>('trips', [where('institution_id', '==', id), orderBy('start_time', 'desc'), limit(300)], 'i' + id, !!id);
  const activity = useCollection<ActivityDoc>('activity_logs', [where('institution_id', '==', id), orderBy('created_at', 'desc'), limit(100)], 'i' + id, !!id);
  const notifs = useCollection<NotificationDoc>('notifications', [where('institution_ids', 'array-contains', id), orderBy('created_at', 'desc'), limit(50)], 'i' + id, !!id);
  const live = useRtdbList('active_trips', mapActiveTrip);

  const iUsers = useMemo(() => users.filter((u) => u.institution_id === id), [users, id]);
  const admins = iUsers.filter((u) => u.role === 'school');
  const students = iUsers.filter((u) => u.role === 'student');
  const drivers = iUsers.filter((u) => u.role === 'driver');
  const iBuses = buses.filter((b) => b.institution_id === id);
  const iRoutes = routes.filter((r) => r.institution_id === id);
  const activeLive = live.data.filter((t) => t.institution_id === id || busMap.get(t.bus_id || '')?.institution_id === id);
  const usersF = iUsers.filter((u) => (!urole || u.role === urole) && (!uq || [u.name, u.email, u.phone].some((x) => (x || '').toLowerCase().includes(uq.toLowerCase()))));

  if (institutionsLoading) return <Loading />;
  if (!inst) return <Empty title="Institution not found" text="It may have been removed or the link is incorrect." action={<Link className="btn btn-primary" to="/institutions">Back to institutions</Link>} />;

  const primaryAdmin = userMap.get(inst.admin_uid || '') || admins[0];

  const userCols: Column<UserDoc>[] = [
    { key: 'n', label: 'Name', render: (u) => <div className="row"><Avatar name={u.name} src={u.photo_url} /><div><div>{u.name || '—'}</div><div className="caption">{u.email}</div></div></div> },
    { key: 'p', label: 'Phone', render: (u) => u.phone || '—' },
    { key: 'r', label: 'Role', render: (u) => cap(u.role) },
    { key: 'a', label: 'Approval', render: (u) => <StatusBadge value={u.approval_status || 'approved'} /> },
    { key: 's', label: 'Status', render: (u) => <StatusBadge value={u.status || 'active'} /> },
    { key: 'l', label: 'Last login', render: (u) => timeAgo(u.last_login) },
  ];
  const tripCols: Column<TripDoc>[] = [
    { key: 'id', label: 'Trip ID', render: (t) => <span className="mono">{t.trip_id || t.id}</span> },
    { key: 'b', label: 'Bus', render: (t) => busLabel(busMap.get(t.bus_id || ''), t.bus_id) },
    { key: 'd', label: 'Driver', render: (t) => userMap.get(t.driver_id || '')?.name || t.driver_id || '—' },
    { key: 'r', label: 'Route', render: (t) => routeLabel(routeMap.get(t.route_id || ''), t.route_id) },
    { key: 's', label: 'Start', render: (t) => fmtDateTime(t.start_time) },
    { key: 'e', label: 'End', render: (t) => fmtDateTime(t.end_time) },
    { key: 'st', label: 'Status', render: (t) => <StatusBadge value={normTripStatus(t.status)} /> },
    { key: 'di', label: 'Distance', align: 'right', render: (t) => fmtKm(t.distance) },
  ];

  return (
    <>
      <button className="btn btn-ghost btn-sm" style={{ marginBottom: 12 }} onClick={() => nav('/institutions')}><ArrowLeft size={14} /> Institutions</button>
      <div className="row" style={{ gap: 14, marginBottom: 8, alignItems: 'flex-start' }}>
        <Logo lg name={inst.name} src={inst.logo_url} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <PageHead
            title={inst.name}
            sub={<span className="row row-wrap" style={{ gap: 8 }}><span>{cap(inst.institution_type)}</span><span className="mono">{inst.institution_id || inst.id}</span><StatusBadge value={inst.status} /></span>}
            actions={<>
              <button className="btn btn-secondary btn-sm" onClick={() => setEdit(true)}><Pencil size={14} /> Edit</button>
              {inst.status !== 'active' && <button className="btn btn-primary btn-sm" disabled={!!actions.busy} onClick={() => actions.setInstitutionStatus(inst, 'active')}><CheckCircle2 size={14} /> Activate</button>}
              {inst.status === 'active' && <button className="btn btn-secondary btn-sm" disabled={!!actions.busy} onClick={() => actions.setInstitutionStatus(inst, 'inactive')}><Power size={14} /> Deactivate</button>}
              {inst.status !== 'suspended' && <button className="btn btn-danger btn-sm" disabled={!!actions.busy} onClick={() => actions.setInstitutionStatus(inst, 'suspended')}><Ban size={14} /> Suspend</button>}
            </>}
          />
        </div>
      </div>

      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'admins', label: 'Administrators', count: admins.length },
          { id: 'users', label: 'Users', count: iUsers.length },
          { id: 'buses', label: 'Buses', count: iBuses.length },
          { id: 'routes', label: 'Routes', count: iRoutes.length },
          { id: 'trips', label: 'Trips', count: trips.data.length },
          { id: 'activity', label: 'Activity' },
        ]}
      />

      {tab === 'overview' && (
        <>
          <div className="grid grid-4 section">
            <Stat label="Students" value={students.length} />
            <Stat label="Drivers" value={drivers.length} />
            <Stat label="Buses" value={iBuses.length} />
            <Stat label="Routes" value={iRoutes.length} />
            <Stat label="Active trips" value={live.loading ? null : activeLive.length} sub="Live" />
            <Stat label="Total trips" value={trips.loading ? null : trips.data.length} sub={trips.data.length >= 300 ? 'Showing latest 300' : undefined} />
            <Stat label="Completed trips" value={trips.loading ? null : trips.data.filter((t) => normTripStatus(t.status) === 'completed').length} />
            <Stat label="Administrators" value={admins.length} />
          </div>
          <div className="grid grid-2 section">
            <div className="card">
              <div className="card-head"><span className="h3">Institution profile</span></div>
              <div className="card-body">
                <dl className="kv">
                  <dt>Contact person</dt><dd>{inst.contact_person || '—'}</dd>
                  <dt>Email</dt><dd>{inst.email || '—'}</dd>
                  <dt>Phone</dt><dd>{inst.phone || '—'}</dd>
                  <dt>Address</dt><dd>{[inst.address, inst.city, inst.state, inst.pin_code].filter(Boolean).join(', ') || '—'}</dd>
                  <dt>Registered</dt><dd>{fmtDateTime(inst.created_at)}</dd>
                  <dt>Last updated</dt><dd>{fmtDateTime(inst.updated_at)}</dd>
                  <dt>Account status</dt><dd><StatusBadge value={inst.status} /></dd>
                </dl>
              </div>
            </div>
            <div className="card">
              <div className="card-head"><span className="h3">Institution administrator</span><button className="btn btn-ghost btn-sm" onClick={() => setInvite(true)}><UserPlus size={14} /> Invite</button></div>
              <div className="card-body">
                {primaryAdmin ? (
                  <dl className="kv">
                    <dt>Name</dt><dd>{primaryAdmin.name || '—'}</dd>
                    <dt>Email</dt><dd>{primaryAdmin.email || '—'}</dd>
                    <dt>Phone</dt><dd>{primaryAdmin.phone || '—'}</dd>
                    <dt>Status</dt><dd><StatusBadge value={primaryAdmin.status || 'active'} /></dd>
                    <dt>Last login</dt><dd>{fmtDateTime(primaryAdmin.last_login)}</dd>
                  </dl>
                ) : <Empty title="No administrator" text="Invite an administrator to manage this institution from the Android app." />}
              </div>
            </div>
          </div>
          <div className="grid grid-2 section">
            <div className="card">
              <div className="card-head"><span className="h3">Recent activity</span></div>
              {activity.loading ? <Loading /> : activity.error ? <ErrorState error={activity.error} /> : !activity.data.length ? <Empty title="No activity yet" /> : (
                <ul className="list">{activity.data.slice(0, 6).map((a) => <li key={a.id} className="list-item"><div style={{ flex: 1 }}><div>{cap(a.action)}</div><div className="caption">{a.actor_email || 'system'} · {timeAgo(a.created_at)}</div></div></li>)}</ul>
              )}
            </div>
            <div className="card">
              <div className="card-head"><span className="h3">Notification history</span></div>
              {notifs.loading ? <Loading /> : notifs.error ? <ErrorState error={notifs.error} /> : !notifs.data.length ? <Empty title="No notifications sent to this institution" /> : (
                <ul className="list">{notifs.data.slice(0, 6).map((n) => <li key={n.id} className="list-item"><div style={{ flex: 1, minWidth: 0 }}><div className="truncate">{n.title}</div><div className="caption">{cap(n.notification_type)} · {fmtDateTime(n.created_at)}</div></div><StatusBadge value={n.status} /></li>)}</ul>
              )}
            </div>
          </div>
        </>
      )}

      {tab === 'admins' && (
        <div className="card">
          <div className="card-head"><span className="h3">Administrators</span><button className="btn btn-primary btn-sm" onClick={() => setInvite(true)}><UserPlus size={14} /> Invite administrator</button></div>
          <DataTable rows={admins} columns={userCols} onRowClick={setOpenUser} empty={<Empty title="No administrators" />} />
        </div>
      )}

      {tab === 'users' && (
        <>
          <div className="toolbar">
            <SearchInput value={uq} onChange={setUq} placeholder="Search name, email, phone" />
            <select className="select" value={urole} onChange={(e) => setUrole(e.target.value)} aria-label="Role"><option value="">All roles</option><option value="school">School admin</option><option value="driver">Driver</option><option value="student">Student</option></select>
          </div>
          <div className="card"><DataTable rows={usersF} columns={userCols} onRowClick={setOpenUser} empty={<Empty title="No users" />} /></div>
        </>
      )}

      {tab === 'buses' && (
        <div className="card">
          <DataTable
            rows={iBuses}
            empty={<Empty title="No buses" text="Buses are added by the institution in the Android app." />}
            columns={[
              { key: 'n', label: 'Registration no.', render: (b) => busLabel(b, b.id) },
              { key: 'd', label: 'Driver', render: (b) => userMap.get(b.driver_id || '')?.name || '—' },
              { key: 'r', label: 'Route', render: (b) => routeLabel(routeMap.get(b.route_id || ''), b.route_id || undefined) },
              { key: 'c', label: 'Capacity', render: (b) => b.capacity ?? '—' },
              { key: 's', label: 'Status', render: (b) => <StatusBadge value={b.status || 'active'} /> },
              { key: 'l', label: '', align: 'right', render: (b) => <Link className="btn btn-ghost btn-sm" to={`/live-tracking?bus=${b.id}`} onClick={(e) => e.stopPropagation()}>Track</Link> },
            ]}
          />
        </div>
      )}

      {tab === 'routes' && (
        <div className="card">
          <DataTable
            rows={iRoutes}
            empty={<Empty title="No routes" text="Routes are created by the institution in the Android app." />}
            columns={[
              { key: 'n', label: 'Route', render: (r) => routeLabel(r, r.id) },
              { key: 'b', label: 'Bus', render: (r) => busLabel(busMap.get(r.bus_id || ''), r.bus_id || undefined) },
              { key: 's', label: 'Stops', render: (r) => (Array.isArray(r.stops) ? r.stops.length : '—') },
              { key: 'st', label: 'Status', render: (r) => <StatusBadge value={r.status || 'active'} /> },
              { key: 'c', label: 'Created', render: (r) => fmtDate(r.created_at) },
            ]}
          />
        </div>
      )}

      {tab === 'trips' && (
        <div className="card"><DataTable rows={trips.data} columns={tripCols} loading={trips.loading} error={trips.error} onRowClick={(t) => nav(`/trips/${t.id}`)} empty={<Empty title="No trips recorded" />} /></div>
      )}

      {tab === 'activity' && (
        <div className="card">
          {activity.loading ? <Loading /> : activity.error ? <ErrorState error={activity.error} /> : !activity.data.length ? <Empty title="No activity yet" /> : (
            <ul className="list">
              {activity.data.map((a) => (
                <li key={a.id} className="list-item">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div>{cap(a.action)}{a.target_type ? <span className="muted"> · {a.target_type} {a.target_id}</span> : null}</div>
                    <div className="caption">{a.actor_email || 'system'} · {fmtDateTime(a.created_at)}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {edit && <InstitutionForm initial={inst} onClose={() => setEdit(false)} />}
      {invite && <InviteAdminModal institutionId={inst.id} onClose={() => setInvite(false)} />}
      {openUser && <UserModal user={openUser} onClose={() => setOpenUser(null)} />}
    </>
  );
}
