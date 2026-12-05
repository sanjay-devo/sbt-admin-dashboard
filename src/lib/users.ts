// User data without downloading the whole `users` collection.
//  - useUsers(ids): resolves only the user ids a page actually shows (driver names, "sent by", …), batched
//    into `documentId() in [...]` queries of 30 and cached for the session (shared across pages).
//  - searchUsers(text): server-side prefix search on email / name / phone (+ exact uid).
//  - fetchAllUsers(filters): on-demand export, paged in 1,000s — only when the admin clicks Export.
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import {
  collection, documentId, getDocs, limit, orderBy, query, startAfter, where,
  type DocumentData, type QueryConstraint, type QueryDocumentSnapshot, type QuerySnapshot,
} from 'firebase/firestore';
import { db } from './firebase';
import type { UserDoc } from './types';

const cache = new Map<string, UserDoc | null>();
const subs = new Set<() => void>();
let version = 0;
let bumpQueued = false;
function bump() {
  if (bumpQueued) return;
  bumpQueued = true;
  queueMicrotask(() => { bumpQueued = false; version++; subs.forEach((f) => f()); });
}

/** Feed documents that a page already loaded into the shared cache (no extra reads). */
export function primeUsers(docs: readonly UserDoc[]) {
  let changed = false;
  for (const d of docs) if (cache.get(d.id) !== d) { cache.set(d.id, d); changed = true; }
  if (changed) bump();
}

const queue = new Set<string>();
const inflight = new Set<string>();
let flushQueued = false;
function request(ids: Iterable<string>) {
  for (const id of ids) if (id && !cache.has(id) && !inflight.has(id) && !id.includes('/')) queue.add(id);
  if (queue.size && !flushQueued) { flushQueued = true; queueMicrotask(flush); }
}
async function flush() {
  flushQueued = false;
  const ids = [...queue];
  queue.clear();
  ids.forEach((id) => inflight.add(id));
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 30) chunks.push(ids.slice(i, i + 30));
  await Promise.all(chunks.map(async (chunk) => {
    try {
      const snap = await getDocs(query(collection(db, 'users'), where(documentId(), 'in', chunk)));
      const found = new Set<string>();
      snap.docs.forEach((d) => { found.add(d.id); cache.set(d.id, { id: d.id, ...(d.data() as object) } as UserDoc); });
      chunk.forEach((id) => { if (!found.has(id)) cache.set(id, null); });
    } catch {
      chunk.forEach((id) => cache.set(id, null));
    } finally {
      chunk.forEach((id) => inflight.delete(id));
    }
  }));
  bump();
}

const subscribe = (cb: () => void) => { subs.add(cb); return () => { subs.delete(cb); }; };
const getVersion = () => version;

/** Resolve a set of user ids to documents (only those ids are read, once per session). */
export function useUsers(ids: readonly (string | null | undefined)[]): Map<string, UserDoc> {
  const key = useMemo(() => [...new Set(ids.filter((x): x is string => !!x))].sort().join(','), [ids]);
  useEffect(() => { if (key) request(key.split(',')); }, [key]);
  const v = useSyncExternalStore(subscribe, getVersion);
  return useMemo(() => {
    const m = new Map<string, UserDoc>();
    if (key) for (const id of key.split(',')) { const u = cache.get(id); if (u) m.set(id, u); }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, v]);
}

export function useUser(id: string | null | undefined): UserDoc | undefined {
  return useUsers(useMemo(() => [id], [id])).get(id || '');
}

/**
 * Server-side search: prefix match on email (lower-case), name (as typed and Capitalised) and phone, plus exact uid.
 * Firestore has no substring search, so this replaces the old "download everyone and filter" approach.
 */
export async function searchUsers(text: string, max = 25): Promise<UserDoc[]> {
  const s = text.trim();
  if (!s) return [];
  const users = collection(db, 'users');
  const prefix = (field: string, v: string) => query(users, where(field, '>=', v), where(field, '<=', v + '\uf8ff'), orderBy(field), limit(max));
  const variants = new Set([s, s.charAt(0).toUpperCase() + s.slice(1), s.toLowerCase()]);
  const qs = [
    prefix('email', s.toLowerCase()),
    ...[...variants].map((v) => prefix('name', v)),
    ...(/^[+\d\s-]{3,}$/.test(s) ? [prefix('phone', s)] : []),
    ...(/^[A-Za-z0-9_-]{16,}$/.test(s) ? [query(users, where(documentId(), '==', s), limit(1))] : []),
  ];
  const snaps = await Promise.all(qs.map((q) => getDocs(q).catch(() => null)));
  const out = new Map<string, UserDoc>();
  snaps.forEach((sn) => sn?.docs.forEach((d) => out.set(d.id, { id: d.id, ...(d.data() as object) } as UserDoc)));
  const list = [...out.values()];
  primeUsers(list);
  return list;
}

/** All users matching server-side filters, paged 1,000 at a time — for CSV export on demand only. */
export async function fetchAllUsers(constraints: QueryConstraint[], onProgress?: (n: number) => void): Promise<UserDoc[]> {
  const out: UserDoc[] = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  for (;;) {
    const page: QuerySnapshot<DocumentData> = await getDocs(query(collection(db, 'users'), ...constraints, ...(cursor ? [startAfter(cursor)] : []), limit(1000)));
    page.docs.forEach((d) => out.push({ id: d.id, ...(d.data() as object) } as UserDoc));
    onProgress?.(out.length);
    if (page.docs.length < 1000) break;
    cursor = page.docs[page.docs.length - 1]!;
  }
  return out;
}
