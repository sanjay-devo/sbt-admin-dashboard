import { useMemo } from 'react';
import { useDocument } from './hooks';

export interface PlatformSettings {
  platform: { name: string; support_email: string; support_phone: string; gps_stale_minutes: number };
  map: { default_lat: number; default_lng: number; default_zoom: number };
  notifications: { notify_on_sos: boolean; notify_on_user_registration: boolean };
}

export const DEFAULT_SETTINGS: PlatformSettings = {
  platform: { name: 'SBT — School Bus Tracker', support_email: '', support_phone: '', gps_stale_minutes: 5 },
  // Default centre: Bhopal, MP (change in Settings → Map).
  map: { default_lat: 23.2599, default_lng: 77.4126, default_zoom: 11 },
  notifications: { notify_on_sos: true, notify_on_user_registration: true },
};

type Doc = { id: string } & Partial<Record<string, unknown>>;

function pick<T extends object>(base: T, d: Doc | null): T {
  if (!d) return base;
  const out = { ...base } as Record<string, unknown>;
  for (const k of Object.keys(base)) if (d[k] !== undefined && d[k] !== null) out[k] = d[k];
  return out as T;
}

/** Settings live at /settings/platform, /settings/map, /settings/notifications (admin-only write via Cloud Function). */
export function usePlatformSettings(): { settings: PlatformSettings; loading: boolean; error: string | null } {
  const p = useDocument<Doc>('settings/platform');
  const m = useDocument<Doc>('settings/map');
  const n = useDocument<Doc>('settings/notifications');
  // Memoised so consumers (map, live tracking) get a stable object unless a settings doc changes.
  const settings = useMemo<PlatformSettings>(() => ({
    platform: pick(DEFAULT_SETTINGS.platform, p.data),
    map: pick(DEFAULT_SETTINGS.map, m.data),
    notifications: pick(DEFAULT_SETTINGS.notifications, n.data),
  }), [p.data, m.data, n.data]);
  return { settings, loading: p.loading || m.loading || n.loading, error: p.error || m.error || n.error };
}
