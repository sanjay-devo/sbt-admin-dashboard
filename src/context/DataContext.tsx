// Platform-wide reference data shared by every page (names for IDs).
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { limit } from 'firebase/firestore';
import { useCollection, useLookup, useRtdbList } from '../lib/hooks';
import { toMillis } from '../lib/format';
import { mapSosRt } from '../lib/rtdb';
import type { BusDoc, InstitutionDoc, RouteDoc, SosDoc, UserDoc } from '../lib/types';

export const USERS_LIMIT = 5000;

interface Data {
  institutions: InstitutionDoc[];
  institutionsLoading: boolean;
  institutionsError: string | null;
  instMap: Map<string, InstitutionDoc>;
  users: UserDoc[];
  usersLoading: boolean;
  usersError: string | null;
  userMap: Map<string, UserDoc>;
  buses: BusDoc[];
  busesLoading: boolean;
  busMap: Map<string, BusDoc>;
  routes: RouteDoc[];
  routeMap: Map<string, RouteDoc>;
  liveSos: SosDoc[];
  usersTruncated: boolean;
}
const Ctx = createContext<Data>(null as unknown as Data);

export function DataProvider({ children }: { children: ReactNode }) {
  const instRaw = useCollection<InstitutionDoc>('institutions', [], 'all');
  const inst = useMemo(() => ({ ...instRaw, data: [...instRaw.data].sort((a, b) => toMillis(b.created_at) - toMillis(a.created_at)) }), [instRaw]);
  const users = useCollection<UserDoc>('users', [limit(USERS_LIMIT)], 'all');
  const buses = useCollection<BusDoc>('buses', [], 'all');
  const routes = useCollection<RouteDoc>('routes', [], 'all');
  const sos = useRtdbList<SosDoc>('sos_alerts', mapSosRt);
  const instMap = useLookup(inst.data);
  const userMap = useLookup(users.data);
  const busMap = useLookup(buses.data);
  const routeMap = useLookup(routes.data);
  return (
    <Ctx.Provider
      value={{
        institutions: inst.data, institutionsLoading: inst.loading, institutionsError: inst.error, instMap,
        users: users.data, usersLoading: users.loading, usersError: users.error, userMap,
        buses: buses.data, busesLoading: buses.loading, busMap,
        routes: routes.data, routeMap,
        liveSos: sos.data.filter((s) => s.status !== 'resolved'),
        usersTruncated: users.data.length >= USERS_LIMIT,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}
export const useData = () => useContext(Ctx);

export const busLabel = (b?: BusDoc | null, fallback?: string) => b?.registration_number || b?.bus_number || b?.bus_id || fallback || '—';
export const routeLabel = (r?: RouteDoc | null, fallback?: string) => r?.name || r?.route_name || r?.route_id || fallback || '—';
