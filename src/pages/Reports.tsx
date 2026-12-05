import { useEffect, useMemo, useState } from 'react';
import { orderBy, limit, Timestamp } from 'firebase/firestore';
import { Download, Info } from 'lucide-react';
import { useData } from '../context/DataContext';
import { fetchCounts, peekCount, useCollection, useCount, useCountsVersion, type CountFilter } from '../lib/hooks';
import { cap, inRange, normTripStatus, fmtDateTime } from '../lib/format';
import { downloadCsv } from '../lib/csv';
import type { SosDoc, TripDoc } from '../lib/types';
import { Alert, BarList, ColumnChart, Loading, PageHead, Stat, ErrorState, DateFilter } from '../components/ui';
import { useInstitutionCounts } from './Institutions';

const TRIP_LIMIT = 5000;
const ROLE_KEYS = ['admin', 'school', 'driver', 'student'] as const;

export default function Reports() {
  const { institutions, busMap, instMap } = useData();
  const counts = useInstitutionCounts();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [inst, setInst] = useState('');
  const trips = useCollection<TripDoc>('trips', [orderBy('start_time', 'desc'), limit(TRIP_LIMIT)], 'rep');
  const sos = useCollection<SosDoc>('sos_alerts', [orderBy('created_at', 'desc'), limit(TRIP_LIMIT)], 'rep');
  const tripTotal = useCount('trips', []);
  const stamp = new Date().toISOString().slice(0, 10);
  const range = from || to ? `${from || '…'}_to_${to || '…'}` : 'all-time';

  const instRows = useMemo(() => institutions.filter((i) => !inst || i.id === inst).map((i) => ({
    institution_id: i.institution_id || i.id, name: i.name, type: i.institution_type, status: i.status,
    students: counts.get(i.id)?.students ?? 0, drivers: counts.get(i.id)?.drivers ?? 0, buses: counts.get(i.id)?.buses ?? 0,
  })), [institutions, counts, inst]);

  const instOfTrip = (t: TripDoc) => t.institution_id || busMap.get(t.bus_id || '')?.institution_id || '';
  const tripsF = trips.data.filter((t) => inRange(t.start_time, from, to) && (!inst || instOfTrip(t) === inst));
  const tStats = { total: tripsF.length, completed: 0, cancelled: 0, active: 0, other: 0 };
  tripsF.forEach((t) => { const s = normTripStatus(t.status); if (s === 'completed') tStats.completed++; else if (s === 'cancelled') tStats.cancelled++; else if (s === 'active') tStats.active++; else tStats.other++; });
  const tripsTruncated = trips.data.length >= TRIP_LIMIT;

  const sosF = sos.data.filter((s) => inRange(s.created_at, from, to) && (!inst || s.institution_id === inst));
  const sosBy = (k: string) => sosF.filter((s) => (s.status || 'active') === k).length;

  // Registration statistics from aggregation queries (role x 4, month x 12, totals) instead of
  // downloading up to 5,000 user documents. Date bounds apply to Firestore Timestamp `created_at`.
  const regBase: CountFilter[] = useMemo(() => [
    ...(inst ? [['institution_id', '==', inst] as CountFilter] : []),
    ...(from ? [['created_at', '>=', Timestamp.fromDate(new Date(from + 'T00:00:00'))] as CountFilter] : []),
    ...(to ? [['created_at', '<=', Timestamp.fromDate(new Date(to + 'T23:59:59.999'))] as CountFilter] : []),
  ], [inst, from, to]);
  const months = useMemo(() => {
    const end = to ? new Date(to + 'T00:00:00') : new Date();
    const start = from ? new Date(from + 'T00:00:00') : null;
    const out: { key: string; label: string; a: Date; b: Date }[] = [];
    for (let k = 11; k >= 0; k--) {
      const a = new Date(end.getFullYear(), end.getMonth() - k, 1);
      const b = new Date(end.getFullYear(), end.getMonth() - k + 1, 1);
      if (start && b <= start) continue;
      out.push({ key: `${a.getFullYear()}-${String(a.getMonth() + 1).padStart(2, '0')}`, label: a.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }), a, b });
    }
    return out;
  }, [from, to]);
  const instOnly: CountFilter[] = useMemo(() => (inst ? [['institution_id', '==', inst]] : []), [inst]);
  const regSpecs = useMemo(() => {
    const clip = (m: { a: Date; b: Date }): CountFilter[] => {
      const lo = from ? new Date(Math.max(m.a.getTime(), new Date(from + 'T00:00:00').getTime())) : m.a;
      const hiEnd = to ? new Date(Math.min(m.b.getTime() - 1, new Date(to + 'T23:59:59.999').getTime())) : new Date(m.b.getTime() - 1);
      return [...instOnly, ['created_at', '>=', Timestamp.fromDate(lo)], ['created_at', '<=', Timestamp.fromDate(hiEnd)]];
    };
    return {
      total: { path: 'users', filters: regBase },
      roles: ROLE_KEYS.map((r) => ({ path: 'users', filters: [...regBase, ['role', '==', r]] as CountFilter[] })),
      months: months.map((m) => ({ path: 'users', filters: clip(m) })),
      dated: from || to ? null : { path: 'users', filters: [...instOnly, ['created_at', '>=', Timestamp.fromMillis(0)]] as CountFilter[] },
    };
  }, [regBase, months, instOnly, from, to]);
  useEffect(() => {
    void fetchCounts([regSpecs.total, ...regSpecs.roles, ...regSpecs.months, ...(regSpecs.dated ? [regSpecs.dated] : [])]);
  }, [regSpecs]);
  useCountsVersion();
  const regTotal = peekCount('users', regSpecs.total.filters);
  const byRole = ROLE_KEYS.map((r, i) => ({ label: cap(r), value: peekCount('users', regSpecs.roles[i]!.filters) ?? 0 }));
  const byMonth = months.map((m, i) => ({ label: m.label, key: m.key, value: peekCount('users', regSpecs.months[i]!.filters) ?? 0 }));
  const datedCount = regSpecs.dated ? peekCount('users', regSpecs.dated.filters) : null;
  const noDate = regTotal !== null && datedCount !== null ? Math.max(0, regTotal - datedCount) : 0;
  const regLoading = regTotal === null;

  const active = institutions.filter((i) => i.status === 'active').length;
  const inactive = institutions.filter((i) => i.status === 'inactive').length;
  const suspended = institutions.filter((i) => i.status === 'suspended').length;

  const tripsByInst = useMemo(() => {
    const m = new Map<string, { total: number; completed: number; cancelled: number }>();
    tripsF.forEach((t) => { const k = instOfTrip(t) || 'unknown'; const c = m.get(k) || { total: 0, completed: 0, cancelled: 0 }; c.total++; const s = normTripStatus(t.status); if (s === 'completed') c.completed++; if (s === 'cancelled') c.cancelled++; m.set(k, c); });
    return [...m.entries()].map(([k, v]) => ({ institution_id: k, name: instMap.get(k)?.name || (k === 'unknown' ? 'Unassigned' : k), ...v })).sort((a, b) => b.total - a.total);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripsF.length, from, to, inst, instMap]);

  return (
    <>
      <PageHead title="Reports & Analytics" sub="Computed live from Firebase data" />
      <div className="toolbar">
        <select className="select" value={inst} onChange={(e) => setInst(e.target.value)} aria-label="Institution"><option value="">All institutions</option>{institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
        <DateFilter label="From" value={from} onChange={setFrom} />
        <DateFilter label="To" value={to} onChange={setTo} />
        {(from || to) && <button className="btn btn-ghost btn-sm" onClick={() => { setFrom(''); setTo(''); }}>Clear dates</button>}
      </div>
      {tripsTruncated && (
        <div className="section"><Alert kind="warning" icon={<Info size={18} />}>
          Some reports are based on partial data: {`the latest ${TRIP_LIMIT.toLocaleString()} trips (of ${tripTotal.count ?? '?'} total)`}. Counts may be lower than actual totals.
        </Alert></div>
      )}
      <div className="caption section">Date filters apply to trips (start time), SOS alerts and user registrations. Institution counts show current totals.</div>

      {/* Institution-wise counts */}
      <div className="card section">
        <div className="card-head"><span className="h3">Institution-wise students, drivers & buses</span>
          <button className="btn btn-secondary btn-sm" disabled={!instRows.length} onClick={() => downloadCsv(`institution-counts-${stamp}`, instRows)}><Download size={14} /> CSV</button></div>
        <div className="card-body grid grid-3">
          <div><div className="label" style={{ marginBottom: 10 }}>Students</div><BarList items={instRows.map((r) => ({ label: r.name, value: r.students })).sort((a, b) => b.value - a.value).slice(0, 10)} /></div>
          <div><div className="label" style={{ marginBottom: 10 }}>Drivers</div><BarList items={instRows.map((r) => ({ label: r.name, value: r.drivers })).sort((a, b) => b.value - a.value).slice(0, 10)} /></div>
          <div><div className="label" style={{ marginBottom: 10 }}>Buses</div><BarList items={instRows.map((r) => ({ label: r.name, value: r.buses })).sort((a, b) => b.value - a.value).slice(0, 10)} /></div>
        </div>
      </div>

      <div className="grid grid-2 section">
        <div className="card">
          <div className="card-head"><span className="h3">Active vs inactive institutions</span>
            <button className="btn btn-secondary btn-sm" disabled={!institutions.length} onClick={() => downloadCsv(`institution-status-${stamp}`, institutions.map((i) => ({ institution_id: i.institution_id || i.id, name: i.name, type: i.institution_type, status: i.status })))}><Download size={14} /> CSV</button></div>
          <div className="card-body"><BarList items={[{ label: 'Active', value: active, tone: 'success' }, { label: 'Inactive', value: inactive }, { label: 'Suspended', value: suspended, tone: 'danger' }]} /></div>
        </div>
        <div className="card">
          <div className="card-head"><span className="h3">Emergency reports</span>
            <button className="btn btn-secondary btn-sm" disabled={!sosF.length} onClick={() => downloadCsv(`sos-${range}-${stamp}`, sosF.map((s) => ({ alert_id: s.alert_id || s.id, institution: instMap.get(s.institution_id || '')?.name || s.institution_id, bus_id: s.bus_id, driver_id: s.driver_id, status: s.status, latitude: s.latitude, longitude: s.longitude, created_at: fmtDateTime(s.created_at), resolved_at: fmtDateTime(s.resolved_at), resolution_note: s.resolution_note })))}><Download size={14} /> CSV</button></div>
          <div className="card-body">
            {sos.loading ? <Loading /> : sos.error ? <ErrorState error={sos.error} /> : <>
              <div className="stat-value" style={{ marginTop: 0, marginBottom: 12 }}>{sosF.length} <span className="small muted">alerts</span></div>
              <BarList items={[{ label: 'Active', value: sosBy('active'), tone: 'danger' }, { label: 'Acknowledged', value: sosBy('acknowledged'), tone: 'warning' }, { label: 'Resolved', value: sosBy('resolved'), tone: 'success' }]} />
            </>}
          </div>
        </div>
      </div>

      {/* Trips */}
      <div className="card section">
        <div className="card-head"><span className="h3">Trips</span>
          <button className="btn btn-secondary btn-sm" disabled={!tripsByInst.length} onClick={() => downloadCsv(`trips-by-institution-${range}-${stamp}`, tripsByInst)}><Download size={14} /> CSV</button></div>
        <div className="card-body">
          {trips.loading ? <Loading /> : trips.error ? <ErrorState error={trips.error} /> : <>
            <div className="grid grid-4" style={{ marginBottom: 16 }}>
              <Stat label="Total trips" value={tStats.total} />
              <Stat label="Completed" value={tStats.completed} />
              <Stat label="Cancelled" value={tStats.cancelled} />
              <Stat label="Active / other" value={tStats.active + tStats.other} />
            </div>
            <div className="label" style={{ marginBottom: 10 }}>Trips by institution</div>
            <BarList items={tripsByInst.slice(0, 12).map((r) => ({ label: r.name, value: r.total }))} />
          </>}
        </div>
      </div>

      {/* Registrations */}
      <div className="card section">
        <div className="card-head"><span className="h3">User registration statistics</span>
          <button className="btn btn-secondary btn-sm" disabled={!regTotal} onClick={() => downloadCsv(`registrations-${range}-${stamp}`, [...byMonth.map((m) => ({ period: m.key, registrations: m.value })), ...byRole.map((r) => ({ period: `role:${r.label}`, registrations: r.value }))])}><Download size={14} /> CSV</button></div>
        <div className="card-body grid grid-2">
          <div><div className="label" style={{ marginBottom: 6 }}>By month (last 12)</div>{regLoading ? <Loading /> : <ColumnChart items={byMonth} />}{noDate > 0 && <div className="caption" style={{ marginTop: 8 }}>{noDate} user{noDate === 1 ? '' : 's'} without a registration timestamp excluded.</div>}</div>
          <div><div className="label" style={{ marginBottom: 10 }}>By role · {regLoading ? '…' : regTotal} total</div>{regLoading ? <Loading /> : <BarList items={byRole} />}</div>
        </div>
      </div>
    </>
  );
}
