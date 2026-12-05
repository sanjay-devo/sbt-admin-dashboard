import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { orderBy, limit } from 'firebase/firestore';
import { Download, MapPinned } from 'lucide-react';
import { useData, busLabel, routeLabel } from '../context/DataContext';
import { useCollection, useDebounced } from '../lib/hooks';
import { useActiveTrips } from '../lib/live';
import { useUsers } from '../lib/users';
import { fmtDateTime, fmtKm, inRange, normTripStatus, toMillis } from '../lib/format';
import { downloadCsv } from '../lib/csv';
import type { TripDoc } from '../lib/types';
import { DataTable, Empty, PageHead, SearchInput, StatusBadge, Tabs, type Column, DateFilter } from '../components/ui';

type Tab = 'all' | 'active' | 'completed' | 'cancelled';

export default function Trips() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const { instMap, busMap, routeMap, institutions } = useData();
  const [max, setMax] = useState(500);
  const trips = useCollection<TripDoc>('trips', [orderBy('start_time', 'desc'), limit(max)], 'all' + max);
  const live = useActiveTrips();
  const [tab, setTab] = useState<Tab>((params.get('status') as Tab) || 'all');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [inst, setInst] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  // Merge live RTDB active trips (may not be mirrored to Firestore yet).
  const merged: TripDoc[] = useMemo(() => {
    const byId = new Map(trips.data.map((t) => [t.id, t]));
    live.list.forEach((l) => {
      const ex = byId.get(l.trip_id);
      if (ex) byId.set(l.trip_id, { ...ex, status: 'active' });
      else byId.set(l.trip_id, { id: l.trip_id, trip_id: l.trip_id, bus_id: l.bus_id, driver_id: l.driver_id, institution_id: l.institution_id, route_id: l.route_id, start_time: l.started_at, status: 'active' });
    });
    return [...byId.values()].sort((a, b) => toMillis(b.start_time) - toMillis(a.start_time));
  }, [trips.data, live.list]);
  // Only the drivers of the listed trips are read.
  const userMap = useUsers(useMemo(() => merged.map((t) => t.driver_id), [merged]));

  const instOf = (t: TripDoc) => t.institution_id || busMap.get(t.bus_id || '')?.institution_id || '';
  const rows = merged.filter((t) => {
    const st = normTripStatus(t.status);
    if (tab !== 'all' && st !== tab) return false;
    if (inst && instOf(t) !== inst) return false;
    if (!inRange(t.start_time, from, to)) return false;
    const s = dq.trim().toLowerCase();
    return !s || [t.trip_id, t.id, busLabel(busMap.get(t.bus_id || ''), t.bus_id), userMap.get(t.driver_id || '')?.name, instMap.get(instOf(t))?.name, routeLabel(routeMap.get(t.route_id || ''), t.route_id)]
      .some((x) => (x || '').toLowerCase().includes(s));
  });
  const count = (s: Tab) => merged.filter((t) => normTripStatus(t.status) === s).length;

  const cols: Column<TripDoc>[] = [
    { key: 'id', label: 'Trip ID', render: (t) => <span className="mono nowrap">{t.trip_id || t.id}</span> },
    { key: 'i', label: 'Institution', render: (t) => instMap.get(instOf(t))?.name || '—' },
    { key: 'b', label: 'Bus', render: (t) => <span className="nowrap">{busLabel(busMap.get(t.bus_id || ''), t.bus_id)}</span> },
    { key: 'd', label: 'Driver', render: (t) => userMap.get(t.driver_id || '')?.name || t.driver_id || '—' },
    { key: 'r', label: 'Route', render: (t) => routeLabel(routeMap.get(t.route_id || ''), t.route_id) },
    { key: 's', label: 'Start time', render: (t) => <span className="nowrap">{fmtDateTime(t.start_time)}</span> },
    { key: 'e', label: 'End time', render: (t) => <span className="nowrap">{fmtDateTime(t.end_time)}</span> },
    { key: 'st', label: 'Status', render: (t) => <StatusBadge value={normTripStatus(t.status)} /> },
    { key: 'di', label: 'Distance', align: 'right', render: (t) => fmtKm(t.distance) },
  ];

  const exportCsv = () => downloadCsv(`trips-${tab}-${new Date().toISOString().slice(0, 10)}`, rows.map((t) => ({
    trip_id: t.trip_id || t.id, institution: instMap.get(instOf(t))?.name, institution_id: instOf(t), bus: busLabel(busMap.get(t.bus_id || ''), t.bus_id), driver: userMap.get(t.driver_id || '')?.name,
    route: routeLabel(routeMap.get(t.route_id || ''), t.route_id), start_time: fmtDateTime(t.start_time), end_time: fmtDateTime(t.end_time), status: normTripStatus(t.status), distance_km: t.distance ?? '',
  })));

  return (
    <>
      <PageHead title="Trips" sub="Global trip history across all institutions"
        actions={<><button className="btn btn-secondary" onClick={() => nav('/live-tracking?state=active')}><MapPinned size={16} /> Monitor on map</button><button className="btn btn-secondary" onClick={exportCsv} disabled={!rows.length}><Download size={16} /> Export CSV</button></>} />
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'all', label: 'All', count: merged.length }, { id: 'active', label: 'Active', count: count('active') }, { id: 'completed', label: 'Completed', count: count('completed') }, { id: 'cancelled', label: 'Cancelled', count: count('cancelled') }]} />
      <div className="toolbar">
        <SearchInput value={q} onChange={setQ} placeholder="Search trip ID, bus, driver, route" />
        <select className="select" value={inst} onChange={(e) => setInst(e.target.value)} aria-label="Institution"><option value="">All institutions</option>{institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
        <DateFilter label="From" value={from} onChange={setFrom} />
        <DateFilter label="To" value={to} onChange={setTo} />
      </div>
      <div className="card">
        <DataTable rows={rows} columns={cols} loading={trips.loading} error={trips.error} onRowClick={(t) => nav(`/trips/${t.id}`)} empty={<Empty title="No trips found" text="Trips recorded by drivers in the Android app appear here." />} />
        {trips.data.length >= max && <div className="pager" style={{ justifyContent: 'center' }}><button className="btn btn-soft btn-sm" onClick={() => setMax((m) => m + 500)}>Load older trips</button></div>}
      </div>
    </>
  );
}
