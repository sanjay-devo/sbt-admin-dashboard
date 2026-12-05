// Live (Realtime Database) data, kept apart from static Firestore reference data (DataContext).
// GPS updates flow through the shared child-event store, so they never re-render DataContext consumers.
import { useLiveCollection, useLiveItem, useLiveSelector } from './liveStore';
import { mapActiveTrip, mapBusLocation, mapSosRt } from './rtdb';
import type { SosDoc } from './types';

export const useBusLocations = () => useLiveCollection('bus_locations', mapBusLocation);
export const useBusLocation = (busId: string | null | undefined) => useLiveItem('bus_locations', mapBusLocation, busId);
export const useActiveTrips = () => useLiveCollection('active_trips', mapActiveTrip);
export const useLiveSos = () => useLiveCollection('sos_alerts', mapSosRt);

const sameList = <T,>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Open (not resolved) SOS alerts from RTDB. Re-renders only when that set changes. */
export function useOpenSos(): { list: readonly SosDoc[]; loading: boolean } {
  const list = useLiveSelector('sos_alerts', mapSosRt, (s) => s.list.filter((x) => x.status !== 'resolved'), sameList);
  const loading = useLiveSelector('sos_alerts', mapSosRt, (s) => s.loading);
  return { list, loading };
}
