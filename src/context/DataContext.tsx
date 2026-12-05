// Platform-wide *static* reference data shared by every page (names for IDs): institutions, buses, routes.
// Users are NOT loaded here any more (see lib/users.ts: per-page queries, id lookups, server counts),
// and live RTDB data (GPS, active trips, SOS) lives in lib/live.ts so GPS ticks never re-render this tree.
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useCollection, useLookup } from '../lib/hooks';
import { toMillis } from '../lib/format';
import type { BusDoc, InstitutionDoc, RouteDoc } from '../lib/types';

interface Data {
  institutions: InstitutionDoc[];
  institutionsLoading: boolean;
  institutionsError: string | null;
  instMap: Map<string, InstitutionDoc>;
  buses: BusDoc[];
  busesLoading: boolean;
  busMap: Map<string, BusDoc>;
  routes: RouteDoc[];
  routeMap: Map<string, RouteDoc>;
}
const Ctx = createContext<Data>(null as unknown as Data);

export function DataProvider({ children }: { children: ReactNode }) {
  const instRaw = useCollection<InstitutionDoc>('institutions', [], 'all');
  const institutions = useMemo(() => [...instRaw.data].sort((a, b) => toMillis(b.created_at) - toMillis(a.created_at)), [instRaw.data]);
  const buses = useCollection<BusDoc>('buses', [], 'all');
  const routes = useCollection<RouteDoc>('routes', [], 'all');
  const instMap = useLookup(institutions);
  const busMap = useLookup(buses.data);
  const routeMap = useLookup(routes.data);
  const value = useMemo<Data>(() => ({
    institutions, institutionsLoading: instRaw.loading, institutionsError: instRaw.error, instMap,
    buses: buses.data, busesLoading: buses.loading, busMap,
    routes: routes.data, routeMap,
  }), [institutions, instRaw.loading, instRaw.error, instMap, buses.data, buses.loading, busMap, routes.data, routeMap]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useData = () => useContext(Ctx);

export const busLabel = (b?: BusDoc | null, fallback?: string) => b?.registration_number || b?.bus_number || b?.bus_id || fallback || '—';
export const routeLabel = (r?: RouteDoc | null, fallback?: string) => r?.name || r?.route_name || r?.route_id || fallback || '—';
