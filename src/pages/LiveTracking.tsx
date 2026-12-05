import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { X } from 'lucide-react';
import { useData, busLabel, routeLabel } from '../context/DataContext';
import { useDebounced, useTick } from '../lib/hooks';
import { useActiveTrips, useBusLocations, useOpenSos } from '../lib/live';
import { useUsers } from '../lib/users';
import { usePlatformSettings } from '../lib/settings';
import { fmtDateTime, fmtSpeed, timeAgo } from '../lib/format';
import { Empty, ErrorState, PageHead, SearchInput, StatusBadge } from '../components/ui';
import BusMap, { type MapPoint } from '../components/BusMap';

interface Row { id: string; label: string; institution_id?: string; driver_id?: string | null; route_id?: string | null; lat?: number; lng?: number; speed?: number; updated_at?: number; online: boolean; trip_id?: string; hasLocation: boolean }

/** Re-use the previous object when every input is identical, so memoised rows/markers skip work. */
function useIdentityCache<V>() {
  return useRef(new Map<string, { deps: unknown[]; v: V }>()).current;
}
function cached<V>(cache: Map<string, { deps: unknown[]; v: V }>, id: string, deps: unknown[], make: () => V): V {
  const hit = cache.get(id);
  if (hit && hit.deps.length === deps.length && hit.deps.every((d, i) => d === deps[i])) return hit.v;
  const v = make();
  cache.set(id, { deps, v });
  return v;
}

const BusRow = memo(function BusRow({ r, selected, instName, driverName, onSelect }: { r: Row; selected: boolean; instName?: string; driverName?: string; onSelect: (id: string) => void; tick: number }) {
  return (
    <div className={`bus-item ${selected ? 'selected' : ''}`} onClick={() => onSelect(r.id)}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span style={{ fontWeight: 500 }}>{r.label}</span>
        <StatusBadge value={r.online ? 'online' : 'offline'} label={r.online ? 'Live' : r.hasLocation ? 'Stale' : 'No GPS'} />
      </div>
      <div className="caption truncate">{instName || '—'} · {driverName || 'No driver'}</div>
      <div className="caption">{fmtSpeed(r.speed)} · {r.updated_at ? timeAgo(r.updated_at) : 'never'}{r.trip_id ? ' · on trip' : ''}</div>
    </div>
  );
});

export default function LiveTracking() {
  const tick = useTick(10000);
  const [params, setParams] = useSearchParams();
  const { buses, busMap, instMap, routeMap, institutions, busesLoading } = useData();
  const { settings } = usePlatformSettings();
  const locs = useBusLocations();
  const trips = useActiveTrips();
  const { list: liveSos } = useOpenSos();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [inst, setInst] = useState('');
  const [state, setState] = useState<'' | 'active' | 'inactive'>('');
  const selected = params.get('bus');
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const select = useCallback((id: string | null) => {
    const p = new URLSearchParams(paramsRef.current);
    if (id) p.set('bus', id); else p.delete('bus');
    setParams(p, { replace: true });
  }, [setParams]);
  const onMapSelect = useCallback((id: string) => select(id.startsWith('sos:') ? null : id), [select]);

  const staleMs = settings.platform.gps_stale_minutes * 60000;
  const tripByBus = useMemo(() => { const m = new Map<string, string>(); trips.list.forEach((t) => t.bus_id && m.set(t.bus_id, t.trip_id)); return m; }, [trips.list]);

  // Only the drivers shown here are read (was: every user on the platform).
  const driverIdsKey = useMemo(() => {
    const ids = new Set<string>();
    buses.forEach((b) => b.driver_id && ids.add(b.driver_id));
    locs.list.forEach((l) => l.driver_id && ids.add(l.driver_id));
    return [...ids].sort().join(',');
  }, [buses, locs.list]);
  const userMap = useUsers(useMemo(() => (driverIdsKey ? driverIdsKey.split(',') : []), [driverIdsKey]));

  const rowCache = useIdentityCache<Row>();
  const rows: Row[] = useMemo(() => {
    const ids = new Set<string>([...buses.map((b) => b.id), ...locs.byKey.keys()]);
    const now = Date.now();
    return [...ids].map((id) => {
      const b = busMap.get(id);
      const l = locs.byKey.get(id);
      const online = !!l?.updated_at && now - l.updated_at < staleMs && l.is_active !== false;
      const trip = l?.trip_id || tripByBus.get(id);
      return cached(rowCache, id, [b, l, online, trip], () => ({
        id, label: busLabel(b, id), institution_id: b?.institution_id || l?.institution_id, driver_id: b?.driver_id || l?.driver_id, route_id: b?.route_id,
        lat: l?.latitude, lng: l?.longitude, speed: l?.speed, updated_at: l?.updated_at, online, trip_id: trip, hasLocation: !!l,
      }));
    });
    // `tick` re-evaluates online/stale every 10 s even without GPS traffic.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buses, busMap, locs.byKey, tripByBus, staleMs, tick]);

  const filtered = useMemo(() => {
    const s = dq.trim().toLowerCase();
    return rows
      .filter((r) => {
        if (inst && r.institution_id !== inst) return false;
        if (state === 'active' && !r.online) return false;
        if (state === 'inactive' && r.online) return false;
        if (!s) return true;
        return [r.label, r.id, userMap.get(r.driver_id || '')?.name, instMap.get(r.institution_id || '')?.name].some((x) => (x || '').toLowerCase().includes(s));
      })
      .sort((a, b) => Number(b.online) - Number(a.online) || (b.updated_at || 0) - (a.updated_at || 0));
  }, [rows, inst, state, dq, userMap, instMap]);

  const pointCache = useIdentityCache<MapPoint>();
  const points: MapPoint[] = useMemo(() => [
    ...filtered.filter((r) => r.hasLocation).map((r) => {
      const driver = userMap.get(r.driver_id || '')?.name;
      return cached(pointCache, r.id, [r, driver, tick], () => ({
        id: r.id, lat: r.lat!, lng: r.lng!, kind: (r.online ? 'bus' : 'bus-idle') as MapPoint['kind'],
        title: `${r.label} · ${driver || 'No driver'} · ${fmtSpeed(r.speed)} · ${timeAgo(r.updated_at)}`,
      }));
    }),
    ...liveSos.filter((s) => s.latitude !== undefined && s.longitude !== undefined && (!inst || s.institution_id === inst)).map((s) => cached(pointCache, 'sos:' + s.id, [s, busMap, tick], () => ({
      id: 'sos:' + s.id, lat: s.latitude!, lng: s.longitude!, kind: 'sos' as const, title: `SOS · ${busLabel(busMap.get(s.bus_id || ''), s.bus_id)} · ${timeAgo(s.created_at)}`,
    }))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [filtered, liveSos, inst, userMap, busMap, tick]);

  const sel = selected ? rows.find((r) => r.id === selected) : undefined;
  const online = useMemo(() => rows.filter((r) => r.online).length, [rows]);
  const selDriver = userMap.get(sel?.driver_id || '');

  return (
    <>
      <PageHead title="Live Bus Tracking" sub={`${online} of ${rows.length} buses reporting GPS · updates in real time`} />
      <div className="toolbar">
        <SearchInput value={q} onChange={setQ} placeholder="Search bus, driver, institution" />
        <select className="select" value={inst} onChange={(e) => setInst(e.target.value)} aria-label="Institution"><option value="">All institutions</option>{institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
        <select className="select" value={state} onChange={(e) => setState(e.target.value as typeof state)} aria-label="Bus state"><option value="">Active & inactive</option><option value="active">Active (live GPS)</option><option value="inactive">Inactive / stale</option></select>
      </div>
      {locs.error && <div className="section"><ErrorState error={locs.error} /></div>}
      <div className="tracking">
        <div className="card tracking-list">
          {(busesLoading || locs.loading) && !rows.length ? <BusListSkeleton /> : !filtered.length ? <Empty title="No buses" text={rows.length ? 'No buses match these filters.' : 'Buses added in the Android app and GPS from driver devices appear here.'} /> : filtered.map((r) => (
            <BusRow key={r.id} r={r} selected={selected === r.id} instName={instMap.get(r.institution_id || '')?.name} driverName={userMap.get(r.driver_id || '')?.name} onSelect={select} tick={tick} />
          ))}
        </div>
        <div style={{ position: 'relative', minHeight: 420 }}>
          <BusMap points={points} selectedId={selected} onSelect={onMapSelect} fitKey={'lt' + inst + state} />
          {sel && (
            <div className="card" style={{ position: 'absolute', top: 12, left: 12, width: 'min(320px, calc(100% - 24px))', zIndex: 5 }}>
              <div className="card-head" style={{ padding: '12px 16px' }}>
                <span className="h3">{sel.label}</span>
                <button className="btn btn-ghost btn-icon" onClick={() => select(null)} aria-label="Close"><X size={16} /></button>
              </div>
              <div className="card-body" style={{ padding: '12px 16px' }}>
                <dl className="kv" style={{ gridTemplateColumns: '110px 1fr', fontSize: 13 }}>
                  <dt>Institution</dt><dd>{instMap.get(sel.institution_id || '')?.name || '—'}</dd>
                  <dt>Driver</dt><dd>{selDriver?.name || '—'}{selDriver?.phone ? ` · ${selDriver.phone}` : ''}</dd>
                  <dt>Registration</dt><dd>{busMap.get(sel.id)?.registration_number || busMap.get(sel.id)?.bus_number || sel.id}</dd>
                  <dt>Route</dt><dd>{routeLabel(routeMap.get(sel.route_id || ''), sel.route_id || undefined)}</dd>
                  <dt>Speed</dt><dd>{fmtSpeed(sel.speed)}</dd>
                  <dt>Trip status</dt><dd>{sel.trip_id ? <StatusBadge value="active" label="On trip" /> : <StatusBadge value="inactive" label="No active trip" />}</dd>
                  <dt>Last GPS</dt><dd>{sel.updated_at ? `${fmtDateTime(sel.updated_at)} (${timeAgo(sel.updated_at)})` : 'No GPS data'}</dd>
                  {sel.lat !== undefined && <><dt>Position</dt><dd className="mono">{sel.lat.toFixed(5)}, {sel.lng!.toFixed(5)}</dd></>}
                </dl>
                <div className="row" style={{ marginTop: 12 }}>
                  {sel.trip_id && <Link className="btn btn-soft btn-sm" to={`/trips/${sel.trip_id}`}>Trip details</Link>}
                  {sel.institution_id && <Link className="btn btn-ghost btn-sm" to={`/institutions/${sel.institution_id}`}>Institution</Link>}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function BusListSkeleton() {
  return (
    <div aria-busy="true">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="bus-item" aria-hidden="true">
          <span className="skeleton" style={{ display: 'block', width: '45%', marginBottom: 8 }} />
          <span className="skeleton" style={{ display: 'block', width: '70%', height: 12 }} />
        </div>
      ))}
    </div>
  );
}
