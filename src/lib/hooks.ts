import { useEffect, useMemo, useRef, useState } from 'react';
import { collection, doc, onSnapshot, query, type QueryConstraint, getCountFromServer, where, type Query } from 'firebase/firestore';
import { ref, onValue, off } from 'firebase/database';
import { db, rtdb } from './firebase';

export interface LiveState<T> { data: T; loading: boolean; error: string | null }

function fsError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/requires an index/i.test(msg)) return 'This filter needs a Firestore index. Deploy firestore.indexes.json (firebase deploy --only firestore:indexes).';
  if (/permission/i.test(msg)) return 'Permission denied by Firestore rules. Make sure your account has the admin role and rules are deployed.';
  return msg;
}

/** Live Firestore collection query. `key` must change whenever constraints change. */
export function useCollection<T extends { id: string }>(path: string, constraints: QueryConstraint[], key: string, enabled = true): LiveState<T[]> {
  const [state, setState] = useState<LiveState<T[]>>({ data: [], loading: true, error: null });
  const cRef = useRef(constraints);
  cRef.current = constraints;
  useEffect(() => {
    if (!enabled) { setState({ data: [], loading: false, error: null }); return; }
    setState((s) => ({ ...s, loading: true, error: null }));
    const q = query(collection(db, path), ...cRef.current);
    const unsub = onSnapshot(
      q,
      (snap) => setState({ data: snap.docs.map((d) => ({ id: d.id, ...(d.data() as object) }) as T), loading: false, error: null }),
      (err) => setState({ data: [], loading: false, error: fsError(err) }),
    );
    return unsub;
  }, [path, key, enabled]);
  return state;
}

export function useDocument<T extends { id: string }>(path: string | null): LiveState<T | null> {
  const [state, setState] = useState<LiveState<T | null>>({ data: null, loading: true, error: null });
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

/** Live Realtime Database object listener -> array of children. */
export function useRtdbList<T>(path: string, map: (key: string, val: unknown) => T | null): LiveState<T[]> {
  const [state, setState] = useState<LiveState<T[]>>({ data: [], loading: true, error: null });
  const mapRef = useRef(map);
  mapRef.current = map;
  useEffect(() => {
    const r = ref(rtdb, path);
    const handler = onValue(
      r,
      (snap) => {
        const out: T[] = [];
        snap.forEach((child) => {
          const v = mapRef.current(child.key as string, child.val());
          if (v) out.push(v);
        });
        setState({ data: out, loading: false, error: null });
      },
      (err) => setState({ data: [], loading: false, error: /permission/i.test(err.message) ? 'Permission denied by Realtime Database rules.' : err.message }),
    );
    return () => off(r, 'value', handler);
  }, [path]);
  return state;
}

/** One-shot server-side count (Firestore aggregation) — real totals without downloading docs. */
export function useCount(path: string, filters: [string, '==' | 'in', unknown][], key: string, refreshMs = 60000): { count: number | null; error: string | null } {
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fRef = useRef(filters);
  fRef.current = filters;
  useEffect(() => {
    let alive = true;
    const run = async () => {
      try {
        const q: Query = query(collection(db, path), ...fRef.current.map(([f, op, v]) => where(f, op, v)));
        const snap = await getCountFromServer(q);
        if (alive) { setCount(snap.data().count); setError(null); }
      } catch (e) {
        if (alive) setError(fsError(e));
      }
    };
    run();
    const t = setInterval(run, refreshMs);
    return () => { alive = false; clearInterval(t); };
  }, [path, key, refreshMs]);
  return { count, error };
}

/** Lookup maps by id for resolving names (institutions, users, buses, routes). */
export function useLookup<T extends { id: string }>(items: T[]): Map<string, T> {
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

/** Re-render every `ms` so relative times ("2m ago") stay fresh. */
export function useTick(ms = 15000) {
  const [, setT] = useState(0);
  useEffect(() => { const t = setInterval(() => setT((x) => x + 1), ms); return () => clearInterval(t); }, [ms]);
}
