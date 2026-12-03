import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ref, onValue, off } from 'firebase/database';
import { ArrowLeft } from 'lucide-react';
import { rtdb } from '../lib/firebase';
import { useData, busLabel, routeLabel } from '../context/DataContext';
import { useDocument, useTick } from '../lib/hooks';
import { mapActiveTrip, mapBusLocation, type ActiveTripRt } from '../lib/rtdb';
import { fmtDateTime, fmtKm, fmtSpeed, normTripStatus, timeAgo, toMillis } from '../lib/format';
import type { BusLocation, TripDoc } from '../lib/types';
import { Empty, Loading, PageHead, Stat, StatusBadge } from '../components/ui';
import BusMap, { type MapPoint } from '../components/BusMap';

type P = { latitude?: number; longitude?: number; lat?: number; lng?: number };
function toPath(raw: unknown): { lat: number; lng: number }[] {
  const arr: P[] = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.values(raw as Record<string, P>) : [];
  return arr.map((p) => ({ lat: Number(p?.latitude ?? p?.lat), lng: Number(p?.longitude ?? p?.lng) })).filter((p) => isFinite(p.lat) && isFinite(p.lng));
}

export default function TripDetail() {
  useTick(10000);
  const { id = '' } = useParams();
  const nav = useNavigate();
  const { instMap, userMap, busMap, routeMap } = useData();
  const trip = useDocument<TripDoc>(`trips/${id}`);
  const [liveTrip, setLiveTrip] = useState<(ActiveTripRt & { path?: unknown }) | null>(null);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [loc, setLoc] = useState<BusLocation | null>(null);

  useEffect(() => {
    const r = ref(rtdb, `active_trips/${id}`);
    const h = onValue(r, (s) => { const v = s.val(); setLiveTrip(v ? { ...mapActiveTrip(id, v)!, path: v.path ?? v.locations } : null); setLiveLoaded(true); }, () => setLiveLoaded(true));
    return () => off(r, 'value', h);
  }, [id]);

  const t: TripDoc | null = trip.data || (liveTrip ? { id, trip_id: id, bus_id: liveTrip.bus_id, driver_id: liveTrip.driver_id, institution_id: liveTrip.institution_id, route_id: liveTrip.route_id, start_time: liveTrip.started_at, status: 'active' } : null);
  const busId = t?.bus_id;

  useEffect(() => {
    if (!busId) return;
    const r = ref(rtdb, `bus_locations/${busId}`);
    const h = onValue(r, (s) => setLoc(s.exists() ? mapBusLocation(busId, s.val()) : null), () => undefined);
    return () => off(r, 'value', h);
  }, [busId]);

  if (trip.loading || !liveLoaded) return <Loading />;
  if (!t) return <Empty title="Trip not found" action={<Link className="btn btn-primary" to="/trips">Back to trips</Link>} />;

  const status = liveTrip ? 'active' : normTripStatus(t.status);
  const path = toPath(t.path ?? liveTrip?.path);
  const instId = t.institution_id || busMap.get(t.bus_id || '')?.institution_id || '';
  const driver = userMap.get(t.driver_id || '');
  const duration = toMillis(t.start_time) ? Math.round(((toMillis(t.end_time) || Date.now()) - toMillis(t.start_time)) / 60000) : null;
  const points: MapPoint[] = status === 'active' && loc ? [{ id: loc.bus_id, lat: loc.latitude, lng: loc.longitude, title: `${busLabel(busMap.get(loc.bus_id), loc.bus_id)} · ${fmtSpeed(loc.speed)}`, kind: 'bus' }] : [];

  return (
    <>
      <button className="btn btn-ghost btn-sm" style={{ marginBottom: 12 }} onClick={() => nav('/trips')}><ArrowLeft size={14} /> Trips</button>
      <PageHead title={`Trip ${t.trip_id || t.id}`} sub={<span className="row" style={{ gap: 8 }}><StatusBadge value={status} />{t.trip_type && <span>{t.trip_type}</span>}</span>} />
      <div className="grid grid-4 section">
        <Stat label="Distance" value={fmtKm(t.distance)} />
        <Stat label="Duration" value={duration === null ? '—' : `${Math.floor(duration / 60)}h ${duration % 60}m`} sub={status === 'active' ? 'Ongoing' : undefined} />
        <Stat label="Current speed" value={status === 'active' ? fmtSpeed(loc?.speed) : '—'} />
        <Stat label="Last GPS update" value={status === 'active' && loc?.updated_at ? timeAgo(loc.updated_at) : '—'} />
      </div>
      <div className="grid grid-2 section" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 2fr)' }}>
        <div className="card">
          <div className="card-head"><span className="h3">Trip details</span></div>
          <div className="card-body">
            <dl className="kv" style={{ gridTemplateColumns: '110px 1fr' }}>
              <dt>Institution</dt><dd>{instId ? <Link to={`/institutions/${instId}`}>{instMap.get(instId)?.name || instId}</Link> : '—'}</dd>
              <dt>Bus</dt><dd>{busLabel(busMap.get(t.bus_id || ''), t.bus_id)}</dd>
              <dt>Driver</dt><dd>{driver?.name || t.driver_id || '—'}{driver?.phone ? ` · ${driver.phone}` : ''}</dd>
              <dt>Route</dt><dd>{routeLabel(routeMap.get(t.route_id || ''), t.route_id)}</dd>
              <dt>Start</dt><dd>{fmtDateTime(t.start_time)}</dd>
              <dt>End</dt><dd>{fmtDateTime(t.end_time)}</dd>
              <dt>Status</dt><dd><StatusBadge value={status} /></dd>
            </dl>
          </div>
        </div>
        <div className="card card-pad">
          {points.length || path.length > 1 ? <BusMap points={points} path={path} height={420} fitKey={'trip' + id} /> : <Empty title="No location data" text={status === 'active' ? 'Waiting for GPS from the driver app…' : 'This trip has no recorded path.'} />}
        </div>
      </div>
    </>
  );
}
