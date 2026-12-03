import type { BusLocation, SosDoc } from './types';

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? parseFloat(v) : (v as number);
  return typeof n === 'number' && isFinite(n) ? n : undefined;
};
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : typeof v === 'number' ? String(v) : undefined);
const ms = (v: unknown): number | undefined => {
  const n = num(v);
  if (n !== undefined) return n < 1e12 ? n * 1000 : n;
  if (typeof v === 'string') { const d = Date.parse(v); return isNaN(d) ? undefined : d; }
  return undefined;
};

/** /bus_locations/{busId} — accepts snake_case and common camelCase variants from the Android app. */
export function mapBusLocation(key: string, raw: unknown): BusLocation | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Record<string, unknown>;
  const latitude = num(v.latitude ?? v.lat);
  const longitude = num(v.longitude ?? v.lng ?? v.lon);
  if (latitude === undefined || longitude === undefined) return null;
  return {
    bus_id: str(v.bus_id ?? v.busId) ?? key,
    latitude,
    longitude,
    speed: num(v.speed),
    heading: num(v.heading ?? v.bearing),
    updated_at: ms(v.updated_at ?? v.updatedAt ?? v.timestamp ?? v.last_updated),
    driver_id: str(v.driver_id ?? v.driverId),
    institution_id: str(v.institution_id ?? v.institutionId),
    trip_id: str(v.trip_id ?? v.tripId),
    is_active: typeof v.is_active === 'boolean' ? v.is_active : typeof v.isActive === 'boolean' ? (v.isActive as boolean) : undefined,
  };
}

export interface ActiveTripRt { trip_id: string; bus_id?: string; driver_id?: string; institution_id?: string; route_id?: string; status?: string; started_at?: number; latitude?: number; longitude?: number }
export function mapActiveTrip(key: string, raw: unknown): ActiveTripRt | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Record<string, unknown>;
  return {
    trip_id: str(v.trip_id ?? v.tripId) ?? key,
    bus_id: str(v.bus_id ?? v.busId),
    driver_id: str(v.driver_id ?? v.driverId),
    institution_id: str(v.institution_id ?? v.institutionId),
    route_id: str(v.route_id ?? v.routeId),
    status: str(v.status),
    started_at: ms(v.start_time ?? v.started_at ?? v.startTime),
    latitude: num(v.latitude ?? v.lat),
    longitude: num(v.longitude ?? v.lng),
  };
}

export interface DriverStatusRt { driver_id: string; online?: boolean; status?: string; bus_id?: string; updated_at?: number }
export function mapDriverStatus(key: string, raw: unknown): DriverStatusRt | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Record<string, unknown>;
  return { driver_id: key, online: typeof v.online === 'boolean' ? v.online : undefined, status: str(v.status), bus_id: str(v.bus_id), updated_at: ms(v.updated_at ?? v.last_seen) };
}

export function mapSosRt(key: string, raw: unknown): SosDoc | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Record<string, unknown>;
  const status = (str(v.status) || 'active').toLowerCase();
  return {
    id: key,
    alert_id: str(v.alert_id) ?? key,
    institution_id: str(v.institution_id ?? v.institutionId),
    bus_id: str(v.bus_id ?? v.busId),
    driver_id: str(v.driver_id ?? v.driverId),
    trip_id: str(v.trip_id ?? v.tripId),
    latitude: num(v.latitude ?? v.lat),
    longitude: num(v.longitude ?? v.lng),
    message: str(v.message ?? v.note),
    status: (['active', 'acknowledged', 'resolved'].includes(status) ? status : 'active') as SosDoc['status'],
    created_at: ms(v.created_at ?? v.timestamp ?? v.createdAt) ?? null,
    source: 'rtdb',
  };
}
