// In-memory stand-in for `firebase/database`, used only by the perf harness.
// Tracks attached listeners and how many child records the client callback has to process per update.
/* eslint-disable @typescript-eslint/no-explicit-any */
type L = { path: string; type: 'value' | 'child_added' | 'child_changed' | 'child_removed'; cb: (s: any) => void; once?: boolean };
export const rt = {
  tree: {} as Record<string, Record<string, any>>,
  listeners: new Set<L>(),
  opened: 0,
  childrenDelivered: 0,
  callbacks: 0,
  reset() { this.opened = 0; this.childrenDelivered = 0; this.callbacks = 0; },
};
const snap = (key: string | null, val: any) => ({
  key, val: () => val, exists: () => val !== undefined && val !== null,
  forEach(f: (c: any) => void) { if (val && typeof val === 'object') for (const k of Object.keys(val)) { rt.childrenDelivered++; f(snap(k, val[k])); } return false; },
});
export const getDatabase = () => ({});
export const connectDatabaseEmulator = () => undefined;
export const ref = (_db: unknown, path: string) => ({ path });
function add(r: { path: string }, type: L['type'], cb: (s: any) => void, once = false) {
  const l: L = { path: r.path, type, cb, once };
  rt.listeners.add(l); rt.opened++;
  const node = rt.tree[r.path] || {};
  queueMicrotask(() => {
    if (!rt.listeners.has(l)) return;
    rt.callbacks++;
    if (type === 'value') { cb(snap(r.path, node)); if (once) rt.listeners.delete(l); }
    else if (type === 'child_added') for (const k of Object.keys(node)) { rt.childrenDelivered++; cb(snap(k, node[k])); }
  });
  return () => rt.listeners.delete(l);
}
export const onValue = (r: any, cb: any, _e?: any, opts?: any) => add(r, 'value', cb, !!(opts?.onlyOnce ?? (typeof _e === 'object' && _e?.onlyOnce)));
export const onChildAdded = (r: any, cb: any) => add(r, 'child_added', cb);
export const onChildChanged = (r: any, cb: any) => add(r, 'child_changed', cb);
export const onChildRemoved = (r: any, cb: any) => add(r, 'child_removed', cb);
// Mirrors the real SDK: off(ref, type, cb) only removes a listener registered with that exact callback.
export const off = (r: any, type?: string, cb?: unknown) => { for (const l of [...rt.listeners]) if (l.path === r.path && (!type || l.type === type) && (!cb || l.cb === cb)) rt.listeners.delete(l); };
export async function get(r: any) { return snap(r.path, rt.tree[r.path]); }

/** Simulate one GPS update from a driver device. */
export function rtSet(path: string, key: string, val: any) {
  const node = (rt.tree[path] ||= {});
  const existed = key in node;
  node[key] = val;
  for (const l of [...rt.listeners]) {
    if (l.path !== path) continue;
    if (l.type === 'value') { rt.callbacks++; l.cb(snap(path, node)); }
    else if (l.type === (existed ? 'child_changed' : 'child_added')) { rt.callbacks++; rt.childrenDelivered++; l.cb(snap(key, val)); }
  }
}
