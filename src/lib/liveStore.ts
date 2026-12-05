// Shared, ref-counted Realtime Database collections built on child events.
//
// Why: a `value` listener hands the client the *whole* list on every change, so one GPS fix from one
// bus re-mapped every bus and re-rendered every row. Here each path has exactly one set of listeners
// for the whole app (child_added / child_changed / child_removed), each event patches only its own
// key, and records that did not change keep their object identity — so React.memo rows and the map
// diff can skip them. Events arriving in the same tick are coalesced into one store update.
import { useRef, useSyncExternalStore } from 'react';
import { ref, onChildAdded, onChildChanged, onChildRemoved, onValue, type DataSnapshot } from 'firebase/database';
import { rtdb } from './firebase';

export interface LiveCollection<T> {
  byKey: ReadonlyMap<string, T>;
  list: readonly T[];
  loading: boolean;
  error: string | null;
}
type Mapper<T> = (key: string, raw: unknown) => T | null;

interface Entry<T> {
  path: string;
  map: Mapper<T>;
  state: LiveCollection<T>;
  subs: Set<() => void>;
  pending: Map<string, T | null>;
  loaded: boolean;
  error: string | null;
  queued: boolean;
  detach: (() => void) | null;
  release: ReturnType<typeof setTimeout> | null;
}

/** Keep a path attached briefly after its last subscriber leaves so page-to-page navigation reuses it. */
const KEEP_ALIVE_MS = 20_000;
const registry = new Map<string, Entry<unknown>>();
const emptyState = <T,>(): LiveCollection<T> => ({ byKey: new Map(), list: [], loading: true, error: null });

const rtdbError = (e: Error) => (/permission/i.test(e.message) ? 'Permission denied by Realtime Database rules.' : e.message);

function flush<T>(e: Entry<T>) {
  e.queued = false;
  let byKey = e.state.byKey;
  if (e.pending.size) {
    const next = new Map(byKey);
    for (const [k, v] of e.pending) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    e.pending.clear();
    byKey = next;
  }
  const loading = !e.loaded && !e.error;
  if (byKey === e.state.byKey && loading === e.state.loading && e.error === e.state.error) return;
  e.state = { byKey, list: byKey === e.state.byKey ? e.state.list : [...byKey.values()], loading, error: e.error };
  e.subs.forEach((f) => f());
}
function schedule<T>(e: Entry<T>) {
  if (e.queued) return;
  e.queued = true;
  queueMicrotask(() => flush(e));
}

function attach<T>(e: Entry<T>) {
  const r = ref(rtdb, e.path);
  const put = (s: DataSnapshot) => { const k = s.key as string; e.pending.set(k, e.map(k, s.val())); schedule(e); };
  const del = (s: DataSnapshot) => { e.pending.set(s.key as string, null); schedule(e); };
  const fail = (err: Error) => { e.error = rtdbError(err); schedule(e); };
  const unsubs = [
    onChildAdded(r, put, fail),
    onChildChanged(r, put, fail),
    onChildRemoved(r, del, fail),
    // A `value` event is raised after the initial child_added burst; used once to mark the first load complete.
    // Same location as the child listeners, so the SDK serves it from the same server listen (no extra download).
    onValue(r, () => { e.loaded = true; schedule(e); }, fail, { onlyOnce: true }),
  ];
  return () => unsubs.forEach((u) => u());
}

function entryFor<T>(path: string, map: Mapper<T>): Entry<T> {
  let e = registry.get(path) as Entry<T> | undefined;
  if (!e) {
    e = { path, map, state: emptyState<T>(), subs: new Set(), pending: new Map(), loaded: false, error: null, queued: false, detach: null, release: null };
    registry.set(path, e as Entry<unknown>);
  }
  return e;
}

function subscribe<T>(e: Entry<T>, cb: () => void) {
  e.subs.add(cb);
  if (e.release) { clearTimeout(e.release); e.release = null; }
  if (!e.detach) e.detach = attach(e);
  return () => {
    e.subs.delete(cb);
    if (e.subs.size) return;
    e.release = setTimeout(() => {
      e.release = null;
      if (e.subs.size) return;
      e.detach?.();
      e.detach = null;
      e.loaded = false;
      e.error = null;
      e.pending.clear();
      e.state = emptyState<T>();
    }, KEEP_ALIVE_MS);
  };
}

/** Whole live collection (list + by-key map). Re-renders when any record changes. */
export function useLiveCollection<T>(path: string, map: Mapper<T>): LiveCollection<T> {
  const e = entryFor(path, map);
  return useSyncExternalStore((cb) => subscribe(e, cb), () => e.state);
}

/** One record. Re-renders only when *that* record changes (e.g. a selected bus's details panel). */
export function useLiveItem<T>(path: string, map: Mapper<T>, key: string | null | undefined): T | undefined {
  const e = entryFor(path, map);
  return useSyncExternalStore((cb) => subscribe(e, cb), () => (key ? e.state.byKey.get(key) : undefined));
}

/** Derived value; re-renders only when the selector's result changes (compare with `equal`). */
export function useLiveSelector<T, R>(path: string, map: Mapper<T>, select: (s: LiveCollection<T>) => R, equal: (a: R, b: R) => boolean = Object.is): R {
  const e = entryFor(path, map);
  const cache = useRef<{ src: LiveCollection<T> | null; fn: unknown; val: R | undefined; has: boolean }>({ src: null, fn: null, val: undefined, has: false }).current;
  return useSyncExternalStore((cb) => subscribe(e, cb), () => {
    const s = e.state;
    if (cache.has && cache.src === s && cache.fn === select) return cache.val as R;
    const v = select(s);
    cache.src = s; cache.fn = select;
    if (cache.has && equal(cache.val as R, v)) return cache.val as R;
    cache.val = v; cache.has = true;
    return v;
  });
}
