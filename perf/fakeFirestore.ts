// In-memory stand-in for the `firebase/firestore` modular API, used only by the perf harness.
// Counts billable document reads the way Firestore does: 1 per document returned by a query/listener
// (initial snapshot + every changed doc afterwards), 1 per getDoc, and 1 per 1,000 index entries
// (min 1) for an aggregation (getCountFromServer).
/* eslint-disable @typescript-eslint/no-explicit-any */
export const fs = {
  data: new Map<string, Map<string, any>>(),
  reads: 0,
  bytes: 0,
  byPath: {} as Record<string, number>,
  countQueries: 0,
  listenersActive: 0,
  listenersOpened: 0,
  getDocsCalls: 0,
  log: [] as string[],
  docListens: new Map<string, number>(),
  listeners: new Set<{ q: Q; cb: (s: any) => void; last: Map<string, any> }>(),
  reset() { this.reads = 0; this.bytes = 0; this.byPath = {}; this.countQueries = 0; this.listenersOpened = 0; this.getDocsCalls = 0; this.log = []; },
};

export class Timestamp {
  constructor(public seconds: number, public nanoseconds = 0) {}
  static fromDate(d: Date) { return new Timestamp(Math.floor(d.getTime() / 1000)); }
  static fromMillis(ms: number) { return new Timestamp(Math.floor(ms / 1000)); }
  static now() { return Timestamp.fromMillis(Date.now()); }
  toDate() { return new Date(this.seconds * 1000); }
  toMillis() { return this.seconds * 1000; }
  valueOf() { return String(this.seconds).padStart(12, '0'); }
}
const DOCID = '__name__';
type C = { t: 'where'; f: string; op: string; v: any } | { t: 'orderBy'; f: string; dir: string } | { t: 'limit'; n: number } | { t: 'startAfter'; v: any };
interface Q { path: string; cs: C[] }

export const getFirestore = () => ({});
export const initializeFirestore = () => ({});
export const connectFirestoreEmulator = () => undefined;
export const collection = (_db: unknown, path: string): Q => ({ path, cs: [] });
export const doc = (_db: unknown, path: string, ...rest: string[]) => ({ path: [path, ...rest].join('/') });
export const documentId = () => DOCID;
export const where = (f: string, op: string, v: any): C => ({ t: 'where', f, op, v });
export const orderBy = (f: string, dir = 'asc'): C => ({ t: 'orderBy', f, dir });
export const limit = (n: number): C => ({ t: 'limit', n });
export const startAfter = (v: any): C => ({ t: 'startAfter', v });
export const query = (q: Q, ...cs: C[]): Q => ({ path: q.path, cs: [...q.cs, ...cs] });
export const serverTimestamp = () => Timestamp.now();

const cmpVal = (a: any, b: any) => { const x = a instanceof Timestamp ? a.seconds : a; const y = b instanceof Timestamp ? b.seconds : b; return x < y ? -1 : x > y ? 1 : 0; };
function get(d: any, f: string, id: string) { return f === DOCID ? id : d[f]; }
function run(q: Q): [string, any][] {
  const coll = fs.data.get(q.path) || new Map();
  let rows = [...coll.entries()];
  for (const c of q.cs) if (c.t === 'where') {
    rows = rows.filter(([id, d]) => {
      const v = get(d, c.f, id);
      switch (c.op) {
        case '==': return c.v === null ? v === null : v !== undefined && cmpVal(v, c.v) === 0;
        case '!=': return v !== undefined && cmpVal(v, c.v) !== 0;
        case 'in': return (c.v as any[]).some((x) => v !== undefined && cmpVal(v, x) === 0);
        case 'array-contains': return Array.isArray(v) && v.includes(c.v);
        case '>=': return v !== undefined && cmpVal(v, c.v) >= 0;
        case '<=': return v !== undefined && cmpVal(v, c.v) <= 0;
        case '>': return v !== undefined && cmpVal(v, c.v) > 0;
        case '<': return v !== undefined && cmpVal(v, c.v) < 0;
        default: throw new Error('op ' + c.op);
      }
    });
  }
  const ob = q.cs.filter((c): c is Extract<C, { t: 'orderBy' }> => c.t === 'orderBy');
  for (const o of ob) rows = rows.filter(([id, d]) => get(d, o.f, id) !== undefined);
  if (ob.length) rows.sort(([ia, a], [ib, b]) => { for (const o of ob) { const r = cmpVal(get(a, o.f, ia), get(b, o.f, ib)); if (r) return o.dir === 'desc' ? -r : r; } return ia < ib ? -1 : 1; });
  const sa = q.cs.find((c) => c.t === 'startAfter') as any;
  if (sa) { const idx = rows.findIndex(([id]) => id === sa.v.id); rows = rows.slice(idx + 1); }
  const lim = q.cs.find((c) => c.t === 'limit') as any;
  if (lim) rows = rows.slice(0, lim.n);
  return rows;
}
const snapDoc = (id: string, d: any) => ({ id, ref: { id }, exists: () => true, data: () => d, get: (f: string) => d[f] });
function bill(path: string, rows: [string, any][]) {
  fs.reads += Math.max(1, rows.length);
  fs.byPath[path] = (fs.byPath[path] || 0) + Math.max(1, rows.length);
  for (const [, d] of rows) fs.bytes += JSON.stringify(d).length;
}
function snapOf(rows: [string, any][], changed?: Set<string>) {
  const docs = rows.map(([id, d]) => snapDoc(id, d));
  return { docs, size: docs.length, empty: !docs.length, forEach: (f: any) => docs.forEach(f), docChanges: () => docs.filter((d) => !changed || changed.has(d.id)).map((d) => ({ type: 'modified', doc: d })) };
}

export function onSnapshot(target: any, cb: (s: any) => void, _err?: unknown) {
  fs.listenersOpened++; fs.listenersActive++;
  if ('cs' in target) {
    const rows = run(target);
    // The real SDK shares one watch target between identical active queries, so only the first is billed.
    const key = JSON.stringify(target);
    const dup = [...fs.listeners].some((l) => JSON.stringify(l.q) === key);
    if (!dup) bill(target.path, rows); // an empty result still bills 1 read
    fs.log.push(`listen ${target.path} -> ${rows.length}`);
    const entry = { q: target as Q, cb, last: new Map(rows) };
    fs.listeners.add(entry);
    queueMicrotask(() => cb(snapOf(rows)));
    return () => { fs.listeners.delete(entry); fs.listenersActive--; };
  }
  // document listener
  const [col, id] = splitDoc(target.path);
  const d = fs.data.get(col)?.get(id);
  if (!fs.docListens.has(target.path)) { fs.reads += 1; fs.byPath[col] = (fs.byPath[col] || 0) + 1; }
  fs.docListens.set(target.path, (fs.docListens.get(target.path) || 0) + 1);
  queueMicrotask(() => cb({ id, exists: () => !!d, data: () => d, get: (f: string) => d?.[f] }));
  return () => { fs.listenersActive--; const n = (fs.docListens.get(target.path) || 1) - 1; if (n) fs.docListens.set(target.path, n); else fs.docListens.delete(target.path); };
}
function splitDoc(p: string) { const i = p.lastIndexOf('/'); return [p.slice(0, i), p.slice(i + 1)] as const; }

/** Simulate a server-side write: notify listeners, billing only the docs that changed in their result. */
export function fsWrite(path: string, id: string, patch: any) {
  const coll = fs.data.get(path)!;
  coll.set(id, { ...coll.get(id), ...patch });
  for (const l of fs.listeners) {
    if (l.q.path !== path) continue;
    const rows = run(l.q);
    const changed = new Set<string>();
    for (const [rid, d] of rows) if (l.last.get(rid) !== d) changed.add(rid);
    if (!changed.size && rows.length === l.last.size) continue;
    fs.reads += changed.size; fs.byPath[path] = (fs.byPath[path] || 0) + changed.size;
    for (const id of changed) fs.bytes += JSON.stringify(coll.get(id) ?? {}).length;
    l.last = new Map(rows);
    l.cb(snapOf(rows, changed));
  }
}

export async function getDocs(q: Q) { fs.getDocsCalls++; const rows = run(q); bill(q.path, rows); fs.log.push(`getDocs ${q.path} -> ${rows.length}`); return snapOf(rows); }
export async function getDoc(r: { path: string }) { const [col, id] = splitDoc(r.path); const d = fs.data.get(col)?.get(id); fs.reads += 1; fs.byPath[col] = (fs.byPath[col] || 0) + 1; fs.bytes += JSON.stringify(d ?? {}).length; return { id, exists: () => !!d, data: () => d, get: (f: string) => d?.[f] }; }
export async function getCountFromServer(q: Q) { fs.countQueries++; const n = run({ ...q, cs: q.cs.filter((c) => c.t === 'where') }).length; const r = Math.max(1, Math.ceil(n / 1000)); fs.reads += r; fs.byPath['count:' + q.path] = (fs.byPath['count:' + q.path] || 0) + r; fs.log.push(`count ${q.path} ${JSON.stringify(q.cs)} -> ${n}`); return { data: () => ({ count: n }) }; }
export async function updateDoc() { return undefined; }
export async function setDoc() { return undefined; }
export class FirestoreError extends Error {}
