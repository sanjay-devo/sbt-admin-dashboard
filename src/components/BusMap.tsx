import { useEffect, useRef, useState } from 'react';
import { importLibrary, setOptions } from '@googlemaps/js-api-loader';
import { MapPinOff } from 'lucide-react';
import { MAPS_API_KEY, MAPS_MAP_ID } from '../lib/firebase';
import { useTheme } from '../context/ThemeContext';
import { usePlatformSettings } from '../lib/settings';
import { Empty, Loading } from './ui';

export interface MapPoint { id: string; lat: number; lng: number; title: string; kind?: 'bus' | 'bus-idle' | 'sos'; heading?: number }

let configured = false;
function ensureConfigured() {
  if (!configured) { setOptions({ key: MAPS_API_KEY, v: 'weekly' }); configured = true; }
}

const DARK_STYLE: google.maps.MapTypeStyle[] = [
  { elementType: 'geometry', stylers: [{ color: '#212121' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#9e9e9e' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#212121' }] },
  { featureType: 'road', elementType: 'geometry.fill', stylers: [{ color: '#2c2c2c' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#3c3c3c' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#000000' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
];
const LIGHT_STYLE: google.maps.MapTypeStyle[] = [
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
];

function icon(kind: MapPoint['kind'], selected: boolean, dark: boolean): google.maps.Symbol {
  const fill = kind === 'sos' ? '#e02e2a' : kind === 'bus-idle' ? '#8f8f8f' : dark ? '#ffffff' : '#0d0d0d';
  return {
    path: google.maps.SymbolPath.CIRCLE,
    scale: selected ? 10 : 7,
    fillColor: fill,
    fillOpacity: 1,
    strokeColor: dark ? '#000000' : '#ffffff',
    strokeWeight: selected ? 3 : 2,
  };
}

export default function BusMap({
  points, selectedId, onSelect, path, height, fitKey,
}: {
  points: MapPoint[]; selectedId?: string | null; onSelect?: (id: string) => void; path?: { lat: number; lng: number }[]; height?: number | string; fitKey?: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<google.maps.Map | null>(null);
  const markers = useRef(new Map<string, google.maps.Marker>());
  const poly = useRef<google.maps.Polyline | null>(null);
  const info = useRef<google.maps.InfoWindow | null>(null);
  const fitted = useRef<string | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [err, setErr] = useState('');
  const { theme } = useTheme();
  const { settings } = usePlatformSettings();
  const dark = theme === 'dark';

  // Init once
  useEffect(() => {
    if (!MAPS_API_KEY) { setState('error'); setErr('Google Maps API key is not configured (VITE_GOOGLE_MAPS_API_KEY).'); return; }
    let cancelled = false;
    ensureConfigured();
    importLibrary('maps')
      .then(({ Map }) => {
        if (cancelled || !el.current) return;
        map.current = new Map(el.current, {
          center: { lat: settings.map.default_lat, lng: settings.map.default_lng },
          zoom: settings.map.default_zoom,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: true,
          clickableIcons: false,
          ...(MAPS_MAP_ID ? { mapId: MAPS_MAP_ID } : { styles: dark ? DARK_STYLE : LIGHT_STYLE }),
        });
        info.current = new google.maps.InfoWindow();
        setState('ready');
      })
      .catch((e) => { if (!cancelled) { setState('error'); setErr(e?.message || 'Failed to load Google Maps.'); } });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Theme
  useEffect(() => {
    if (state === 'ready' && map.current && !MAPS_MAP_ID) map.current.setOptions({ styles: dark ? DARK_STYLE : LIGHT_STYLE });
  }, [dark, state]);

  // Markers: diff update — move existing, add new, remove stale. No full redraw.
  useEffect(() => {
    if (state !== 'ready' || !map.current) return;
    const seen = new Set<string>();
    for (const p of points) {
      seen.add(p.id);
      const pos = { lat: p.lat, lng: p.lng };
      const sel = p.id === selectedId;
      let m = markers.current.get(p.id);
      if (!m) {
        m = new google.maps.Marker({ map: map.current, position: pos, title: p.title, icon: icon(p.kind, sel, dark), zIndex: p.kind === 'sos' ? 1000 : sel ? 999 : 1 });
        const id = p.id;
        m.addListener('click', () => onSelectRef.current?.(id));
        markers.current.set(p.id, m);
      } else {
        const cur = m.getPosition();
        if (!cur || cur.lat() !== p.lat || cur.lng() !== p.lng) m.setPosition(pos);
        m.setIcon(icon(p.kind, sel, dark));
        m.setTitle(p.title);
        m.setZIndex(p.kind === 'sos' ? 1000 : sel ? 999 : 1);
      }
    }
    for (const [id, m] of markers.current) {
      if (!seen.has(id)) { m.setMap(null); markers.current.delete(id); }
    }
    // Fit bounds once per fitKey (not on every GPS tick).
    const key = fitKey ?? 'default';
    if (fitted.current !== key && points.length) {
      fitted.current = key;
      if (points.length === 1) { map.current.setCenter({ lat: points[0]!.lat, lng: points[0]!.lng }); map.current.setZoom(15); }
      else {
        const b = new google.maps.LatLngBounds();
        points.forEach((p) => b.extend({ lat: p.lat, lng: p.lng }));
        path?.forEach((p) => b.extend(p));
        map.current.fitBounds(b, 48);
      }
    }
  }, [points, selectedId, state, dark, fitKey, path]);

  // Pan to selection
  useEffect(() => {
    if (state !== 'ready' || !map.current || !selectedId) return;
    const m = markers.current.get(selectedId);
    const pos = m?.getPosition();
    if (m && pos) {
      map.current.panTo(pos);
      info.current?.setContent(`<div style="font:13px/18px ui-sans-serif,system-ui;color:#0d0d0d">${escapeHtml(m.getTitle() || '')}</div>`);
      info.current?.open({ map: map.current, anchor: m });
    }
  }, [selectedId, state]);

  // Route polyline
  useEffect(() => {
    if (state !== 'ready' || !map.current) return;
    if (!path || path.length < 2) { poly.current?.setMap(null); return; }
    if (!poly.current) poly.current = new google.maps.Polyline({ map: map.current, strokeColor: dark ? '#ffffff' : '#0d0d0d', strokeOpacity: 0.8, strokeWeight: 4 });
    poly.current.setOptions({ strokeColor: dark ? '#ffffff' : '#0d0d0d' });
    poly.current.setPath(path);
    poly.current.setMap(map.current);
    if (!points.length) {
      const b = new google.maps.LatLngBounds();
      path.forEach((p) => b.extend(p));
      map.current.fitBounds(b, 48);
    }
  }, [path, state, dark, points.length]);

  useEffect(() => () => { markers.current.forEach((m) => m.setMap(null)); markers.current.clear(); poly.current?.setMap(null); }, []);

  return (
    <div className="map" style={{ height: height ?? '100%', position: 'relative' }}>
      <div ref={el} style={{ width: '100%', height: '100%' }} />
      {state !== 'ready' && (
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
          {state === 'loading' ? <Loading label="Loading map…" /> : <Empty icon={<MapPinOff size={28} strokeWidth={1.5} />} title="Map unavailable" text={err} />}
        </div>
      )}
    </div>
  );
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
