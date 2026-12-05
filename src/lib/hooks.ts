import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  collection, doc, onSnapshot, query, getCountFromServer, where, startAfter, limit as qLimit,
  type DocumentData, type Query, type QueryConstraint, type QueryDocumentSnapshot, type WhereFilterOp,
} from 'firebase/firestore';
import { db } from './firebase';
import { useLiveCollection } from './liveStore';

export interface LiveState<T> { data: T; loading: boolean; error: string | null }

export function fsError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/requires an index/i.test(msg)) {
    const link = /(https:\/\/console\.firebase\.google\.com\S+)/.exec(msg)?.[1];
    return `This filter needs a Firestore index. Deploy firestore.indexes.json (firebase deploy --only firestore:indexes)${link ? ` or create it here: ${link}` : '.'}`;
  }
  if (/permission/i.test(msg)) return 'Permission denied by Firestore rules. Make sure your account has the admin role and rules are deployed.';
  return msg;
}

/**
 * Maps a snapshot to plain objects, re-using the previous object for every document that did not change
 * so memoised rows (React.memo) skip re-rendering when one document in a large list updates.
 */
function mapDocs<T extends { id: string }>(docs: QueryDocumentSnapshot<DocumentData>[], changed: Set<string> | null, prev: Map<string, T>): { list: T[]; byId: Map<string, T> } {
  const byId = new Map<string, T>();
  const list = docs.map((d) => {
    const old = prev.get(d.id);
    const v = old && changed && !changed.has(d.id) ? old : ({ id: d.id, ...(d.data() as object) } as T);
    byId.set(d.id, v);
    return v;
  });
  return { list, byId };
}

/** Live Firestore collection query. `key` must change whenever constraints change. */
export function useCollection<T extends { id: string }>(path: string, constraints: QueryConstraint[], key: string, enabled = true): LiveState<T[]> {
  const [state, setState] = useState<LiveState<T[]>>({ data: [], loading: enabled, error: null });
  const cRef = useRef(constraints);
  cRef.current = constraints;
  useEffect(() => {
    if (!enabled) { setState({ data: [], loading: false, error: null }); return; }
    setState((s) => (s.loading && !s.error ? s : { ...s, loading: true, error: null }));
    let prev = new Map<string, T>();
    let first = true;
    const q = query(collection(db, path), ...cRef.current);
    return onSnapshot(
      q,
      (snap) => {
        const changed = first ? null : new Set(snap.docChanges().map((c) => c.doc.id));
        first = false;
        const { list, byId } = mapDocs<T>(snap.docs, changed, prev);
        prev = byId;
        setState({ data: list, loading: false, error: null });
      },
      (err) => setState({ data: [], loading: false, error: fsError(err) }),
    );
  }, [path, key, enabled]);
  return state;
}

export function useDocument<T extends { id: string }>(path: string | null): LiveState<T | null> {
  const [state, setState] = useState<LiveState<T | null>>({ data: null, loading: !!path, error: null });
  useEffect(() => {
    if (!path) { setState({ data: null, loading: false, error: null }); return; }
    setState((s) => ({ ...s, loading: true }));
    return onSnapshot(
      doc(db, path),
      (snap) => setState({ data: snap.exists() ? ({ id: snap.id, ...(snap.data() as object) } as T) : null, loading: false, error: null }),
      (err) => setState({ data: null, loading: false, error: fsError(err) }),
    );
  }, [path]);
  return state;
}

/**
 * Live Realtime Database list. Backed by the shared child-event store (one listener set per path for the
 * whole app, patched per child), so the returned array only changes identity when a record changes and
 * unchanged records keep their identity.
 */
export function useRtdbList<T>(path: string, map: (key: string, val: unknown) => T | null): LiveState<readonly T[]> {
  const s = useLiveCollection(path, map);
  return useMemo(() => ({ data: s.list, loading: s.loading, error: s.error }), [s]);
}

/* ---------------------------------------------------------------------------------------------- */
/* Paginated live queries: limit + startAfter cursor, one listener per loaded page.                 */
/* ---------------------------------------------------------------------------------------------- */

interface Page<T> { docs: T[]; last: QueryDocumentSnapshot<DocumentData> | null; size: number; loading: boolean }
export interface PagedState<T> extends LiveState<T[]> { hasMore: boolean; loadingMore: boolean; loadMore: () => void }

/**
 * Loads `pageSize` documents at a time (constraints must include the orderBy). Each loaded page keeps its
 * own live listener, so rows stay in sync after admin actions without re-reading pages already loaded.
 */
export function usePagedCollection<T extends { id: string }>(
  path: string, constraints: QueryConstraint[], key: string, pageSize = 50, enabled = true, onDocs?: (docs: T[]) => void,
): PagedState<T> {
  const [pages, setPages] = useState<Page<T>[]>([]);
  const [error, setError] = useState<string | null>(null);
  const unsubs = useRef<(() => void)[]>([]);
  const pagesRef = useRef<Page<T>[]>([]);
  pagesRef.current = pages;
  const cRef = useRef(constraints);
  cRef.current = constraints;
  const onDocsRef = useRef(onDocs);
  onDocsRef.current = onDocs;

  const listen = useCallback((index: number, cursor: QueryDocumentSnapshot<DocumentData> | null) => {
    const q = query(collection(db, path), ...cRef.current, ...(cursor ? [startAfter(cursor)] : []), qLimit(pageSize));
    let prev = new Map<string, T>();
    let first = true;
    setPages((ps) => { const n = ps.slice(); n[index] = { docs: [], last: cursor, size: 0, loading: true }; return n; });
    unsubs.current[index] = onSnapshot(
      q,
      (snap) => {
        const changed = first ? null : new Set(snap.docChanges().map((c) => c.doc.id));
        first = false;
        const { list, byId } = mapDocs<T>(snap.docs, changed, prev);
        prev = byId;
        onDocsRef.current?.(list);
        setPages((ps) => { const n = ps.slice(); n[index] = { docs: list, last: snap.docs[snap.docs.length - 1] ?? null, size: snap.docs.length, loading: false }; return n; });
      },
      (err) => { setError(fsError(err)); setPages((ps) => { const n = ps.slice(); if (n[index]) n[index] = { ...n[index]!, loading: false }; return n; }); },
    );
  }, [path, pageSize]);

  useEffect(() => {
    setError(null);
    setPages([]);
    if (!enabled) return;
    listen(0, null);
    return () => { unsubs.current.forEach((u) => u?.()); unsubs.current = []; };
  }, [key, enabled, listen]);

  const loadMore = useCallback(() => {
    const ps = pagesRef.current;
    const lastPage = ps[ps.length - 1];
    if (!lastPage || lastPage.loading || lastPage.size < pageSize || !lastPage.last) return;
    listen(ps.length, lastPage.last);
  }, [listen, pageSize]);

  const data = useMemo(() => {
    const seen = new Set<string>();
    const out: T[] = [];
    for (const p of pages) for (const d of p.docs) if (!seen.has(d.id)) { seen.add(d.id); out.push(d); }
    return out;
  }, [pages]);
  const last = pages[pages.length - 1];
  return {
    data,
    loading: enabled && (!pages.length || !!pages[0]?.loading),
    loadingMore: pages.length > 1 && !!last?.loading,
    hasMore: !!last && !last.loading && last.size >= pageSize,
    error,
    loadMore,
  };
}

/* ---------------------------------------------------------------------------------------------- */
/* Server-side counts (Firestore aggregation) with a shared cache — no polling.                    */
/* ---------------------------------------------------------------------------------------------- */

export type CountFilter = [string, WhereFilterOp, unknown];
interface CountEntry { count: number | null; error: string | null; at: number; inflight: Promise<void> | null }
const COUNT_TTL_MS = 60_000;
const counts = new Map<string, CountEntry>();
const countSubs = new Set<() => void>();
let countVersion = 0;
const bumpCounts = () => { countVersion++; countSubs.forEach((f) => f()); };

const serial = (v: unknown): unknown => {
  if (v && typeof v === 'object' && 'seconds' in (v as object)) return { s: (v as { seconds: number }).seconds };
  if (Array.isArray(v)) return v.map(serial);
  return v;
};
export const countKey = (path: string, filters: CountFilter[]) => path + '|' + JSON.stringify(filters.map(([f, op, v]) => [f, op, serial(v)]));

/** Fetch (or join the in-flight fetch of) one count. Concurrent identical requests share one query. */
export function fetchCount(path: string, filters: CountFilter[], force = false): Promise<void> {
  const k = countKey(path, filters);
  let e = counts.get(k);
  if (!e) { e = { count: null, error: null, at: 0, inflight: null }; counts.set(k, e); }
  if (e.inflight) return e.inflight;
  if (!force && e.count !== null && Date.now() - e.at < COUNT_TTL_MS) return Promise.resolve();
  const entry = e;
  entry.inflight = (async () => {
    try {
      const q: Query = query(collection(db, path), ...filters.map(([f, op, v]) => where(f, op, v)));
      const snap = await getCountFromServer(q);
      entry.count = snap.data().count; entry.error = null; entry.at = Date.now();
    } catch (err) {
      entry.error = fsError(err); entry.at = Date.now();
    } finally {
      entry.inflight = null;
      bumpCounts();
    }
  })();
  return entry.inflight;
}

/** Mark cached counts for a collection stale (e.g. after an admin action); mounted counters refetch. */
export function invalidateCounts(path?: string) {
  for (const [k, e] of counts) if (!path || k.startsWith(path + '|')) e.at = 0;
  bumpCounts();
  for (const f of refreshers) f();
}
const refreshers = new Set<() => void>();

// Refresh stale counts when the admin comes back to the tab, instead of polling every minute.
if (typeof window !== 'undefined') {
  const onFocus = () => { if (document.visibilityState !== 'hidden') refreshers.forEach((f) => f()); };
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onFocus);
}

/**
 * Server-side count (aggregation query) — real totals without downloading documents. Cached for 60 s and
 * shared between components; refreshed on window focus / tab visibility and on `invalidateCounts`, never polled.
 */
export function useCount(path: string, filters: CountFilter[], enabled = true): { count: number | null; error: string | null; refresh: () => void } {
  const k = countKey(path, filters);
  const fRef = useRef(filters);
  fRef.current = filters;
  useSyncExternalStore((cb) => { countSubs.add(cb); return () => countSubs.delete(cb); }, () => countVersion);
  useEffect(() => {
    if (!enabled) return;
    const run = () => { void fetchCount(path, fRef.current); };
    run();
    refreshers.add(run);
    return () => { refreshers.delete(run); };
  }, [k, path, enabled]);
  const e = counts.get(k);
  const refresh = useCallback(() => { void fetchCount(path, fRef.current, true); }, [path]);
  return { count: enabled ? e?.count ?? null : null, error: enabled ? e?.error ?? null : null, refresh };
}

/** Cached value of a count (null if not fetched yet). Pair with useCountsVersion() to re-render on updates. */
export function peekCount(path: string, filters: CountFilter[]): number | null {
  return counts.get(countKey(path, filters))?.count ?? null;
}
export function useCountsVersion(): number {
  return useSyncExternalStore((cb) => { countSubs.add(cb); return () => countSubs.delete(cb); }, () => countVersion);
}
/** Fetch many counts with bounded concurrency (shared cache, in-flight requests are joined). */
export async function fetchCounts(reqs: { path: string; filters: CountFilter[] }[], concurrency = 8): Promise<void> {
  let i = 0;
  const worker = async () => { while (i < reqs.length) { const r = reqs[i++]!; await fetchCount(r.path, r.filters); } };
  await Promise.all(Array.from({ length: Math.min(concurrency, reqs.length) }, worker));
}

/** Lookup maps by id for resolving names (institutions, users, buses, routes). */
export function useLookup<T extends { id: string }>(items: readonly T[]): Map<string, T> {
  return useMemo(() => {
    const m = new Map<string, T>();
    items.forEach((i) => m.set(i.id, i));
    return m;
  }, [items]);
}

export function useDebounced<T>(v: T, ms = 250): T {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

/** Re-render every `ms` so relative times ("2m ago") stay fresh. Returns the tick bucket. */
export function useTick(ms = 15000): number {
  const [t, setT] = useState(() => Math.floor(Date.now() / ms));
  useEffect(() => { const i = setInterval(() => setT(Math.floor(Date.now() / ms)), ms); return () => clearInterval(i); }, [ms]);
  return t;
}
