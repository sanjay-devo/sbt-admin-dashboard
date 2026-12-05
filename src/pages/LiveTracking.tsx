import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { X } from 'lucide-react';
import { useData, busLabel, routeLabel } from '../context/DataContext';
import { useDebounced, useRtdbList, useTick } from '../lib/hooks';
import { mapActiveTrip, mapBusLocation } from '../lib/rtdb';
import { usePlatformSettings } from '../lib/settings';
import { fmtDateTime, fmtSpeed, timeAgo } from '../lib/format';
import { Empty, ErrorState, Loading, PageHead, SearchInput, StatusBadge } from '../components/ui';
import BusMap, { type MapPoint } from '../components/BusMap';

interface Row { id: string; label: string; institution_id?: string; driver_id?: string | null; route_id?: string | null; lat?: number; lng?: number; speed?: number; updated_at?: number; online: boolean; trip_id?: string; hasLocation: boolean }

export default function LiveTracking() {
  useTick(10000);
  const [params, setParams] = useSearchParams();
  const { buses, busMap, instMap, userMap, routeMap, institutions, liveSos, busesLoading } = useData();
  const { settings } = usePlatformSettings();
  const locs = useRtdbList('bus_locations', mapBusLocation);
  const trips = useRtdbList('active_trips', mapActiveTrip);
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [inst, setInst] = useState('');
  const [state, setState] = useState<'' | 'active' | 'inactive'>('');
  const selected = params.get('bus');
  const select = (id: string | null) => { if (id) params.set('bus', id); else params.delete('bus'); setParams(params, { replace: true }); };

  const staleMs = settings.platform.gps_stale_minutes * 60000;
  const tripByBus = useMemo(() => { const m = new Map<string, string>(); trips.data.forEach((t) => t.bus_id && m.set(t.bus_id, t.trip_id)); return m; }, [trips.data]);

  const rows: Row[] = useMemo(() => {
    const locMap = new Map(locs.data.map((l) => [l.bus_id, l]));
    const ids = new Set<string>([...buses.map((b) => b.id), ...locs.data.map((l) => l.bus_id)]);
    return [...ids].map((id) => {
      const b = busMap.get(id);
      const l = locMap.get(id);
      const online = !!l?.updated_at && Date.now() - l.updated_at < staleMs && l.is_active !== false;
      return {
        id, label: busLabel(b, id), institution_id: b?.institution_id || l?.institution_id, driver_id: b?.driver_id || l?.driver_id, route_id: b?.route_id,
        lat: l?.latitude, lng: l?.longitude, speed: l?.speed, updated_at: l?.updated_at, online, trip_id: l?.trip_id || tripByBus.get(id), hasLocation: !!l,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buses, busMap, locs.data, tripByBus, staleMs, Math.floor(Date.now() / 10000)]);

  const filtered = rows
    .filter((r) => {
      if (inst && r.institution_id !== inst) return false;
      if (state === 'active' && !r.online) return false;
      if (state === 'inactive' && r.online) return false;
      const s = dq.trim().toLowerCase();
      if (!s) return true;
      return [r.label, r.id, userMap.get(r.driver_id || '')?.name, instMap.get(r.institution_id || '')?.name].some((x) => (x || '').toLowerCase().includes(s));
    })
    .sort((a, b) => Number(b.online) - Number(a.online) || (b.updated_at || 0) - (a.updated_at || 0));

  const points: MapPoint[] = [
    ...filtered.filter((r) => r.hasLocation).map((r) => ({
      id: r.id, lat: r.lat!, lng: r.lng!, kind: (r.online ? 'bus' : 'bus-idle') as MapPoint['kind'],
      title: `${r.label} · ${userMap.get(r.driver_id || '')?.name || 'No driver'} · ${fmtSpeed(r.speed)} · ${timeAgo(r.updated_at)}`,
    })),
    ...liveSos.filter((s) => s.latitude !== undefined && s.longitude !== undefined && (!inst || s.institution_id === inst)).map((s) => ({
      id: 'sos:' + s.id, lat: s.latitude!, lng: s.longitude!, kind: 'sos' as const, title: `SOS · ${busLabel(busMap.get(s.bus_id || ''), s.bus_id)} · ${timeAgo(s.created_at)}`,
    })),
  ];

  const sel = rows.find((r) => r.id === selected);
  const online = rows.filter((r) => r.online).length;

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
          {busesLoading || locs.loading ? <Loading /> : !filtered.length ? <Empty title="No buses" text={rows.length ? 'No buses match these filters.' : 'Buses added in the Android app and GPS from driver devices appear here.'} /> : filtered.map((r) => (
            <div key={r.id} className={`bus-item ${selected === r.id ? 'selected' : ''}`} onClick={() => select(r.id)}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 500 }}>{r.label}</span>
                <StatusBadge value={r.online ? 'online' : 'offline'} label={r.online ? 'Live' : r.hasLocation ? 'Stale' : 'No GPS'} />
              </div>
              <div className="caption truncate">{instMap.get(r.institution_id || '')?.name || '—'} · {userMap.get(r.driver_id || '')?.name || 'No driver'}</div>
              <div className="caption">{fmtSpeed(r.speed)} · {r.updated_at ? timeAgo(r.updated_at) : 'never'}{r.trip_id ? ' · on trip' : ''}</div>
            </div>
          ))}
        </div>
        <div style={{ position: 'relative', minHeight: 420 }}>
          <BusMap points={points} selectedId={selected} onSelect={(id) => select(id.startsWith('sos:') ? null : id)} fitKey={'lt' + inst + state} />
          {sel && (
            <div className="card" style={{ position: 'absolute', top: 12, left: 12, width: 'min(320px, calc(100% - 24px))', zIndex: 5 }}>
              <div className="card-head" style={{ padding: '12px 16px' }}>
                <span className="h3">{sel.label}</span>
                <button className="btn btn-ghost btn-icon" onClick={() => select(null)} aria-label="Close"><X size={16} /></button>
              </div>
              <div className="card-body" style={{ padding: '12px 16px' }}>
                <dl className="kv" style={{ gridTemplateColumns: '110px 1fr', fontSize: 13 }}>
                  <dt>Institution</dt><dd>{instMap.get(sel.institution_id || '')?.name || '—'}</dd>
                  <dt>Driver</dt><dd>{userMap.get(sel.driver_id || '')?.name || '—'}{userMap.get(sel.driver_id || '')?.phone ? ` · ${userMap.get(sel.driver_id || '')?.phone}` : ''}</dd>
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
