/**
 * Performance harness: renders the real <App/> against in-memory Firebase fakes (perf/fake*.ts) seeded
 * with a synthetic dataset (perf/dataset.ts) and records, per page:
 *   - Firestore billable reads + approx. payload bytes on first load, active listeners, aggregation queries
 *   - RTDB listeners attached / still attached after navigating away
 *   - per GPS update: RTDB child records the client re-processed, row/stat component renders, marker API calls
 * Results are written to perf/results-<label>.json. Run: npx vitest run -c perf/vitest.config.ts
 * Numbers are from the harness (jsdom + fakes), not production; render counts and read counts are exact for
 * the synthetic data, durations are jsdom timings and only comparable run-to-run on the same machine.
 */
import { Profiler, createElement } from 'react';
import { render, act, cleanup, screen, fireEvent } from '@testing-library/react';
import { vi, test, afterEach } from 'vitest';
import { writeFileSync } from 'node:fs';

type Counters = { badge: number; stat: number; commits: number; renderMs: number };
const G = globalThis as unknown as { __perf: Counters };
G.__perf = { badge: 0, stat: 0, commits: 0, renderMs: 0 };

vi.mock('../src/components/ui', async (orig) => {
  const m = (await orig()) as Record<string, unknown> & { StatusBadge: (p: unknown) => unknown; Stat: (p: unknown) => unknown };
  return { ...m, StatusBadge: (p: unknown) => { G.__perf.badge++; return m.StatusBadge(p); }, Stat: (p: unknown) => { G.__perf.stat++; return m.Stat(p); } };
});
vi.mock('../src/context/AuthContext', async () => {
  const { createElement: h, Fragment } = await import('react');
  const value = { status: 'admin', user: { uid: 'U0', email: 'admin@x.in' }, profile: { id: 'U0', uid: 'U0', name: 'Admin', role: 'admin' }, deniedReason: null, login: async () => undefined, logout: async () => undefined, resetPassword: async () => undefined };
  return { AuthProvider: ({ children }: { children: unknown }) => h(Fragment, null, children as never), useAuth: () => value, authErrorMessage: () => '' };
});

const LABEL = process.env.PERF_LABEL || 'run';
const results: Record<string, unknown> = { label: LABEL, generated: new Date().toISOString() };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function boot(path: string) {
  vi.resetModules();
  const F = await import('./fakeFirestore');
  const D = await import('./fakeDatabase');
  const M = await import('./fakeMaps');
  const { seed, N } = await import('./dataset');
  seed();
  window.history.pushState({}, '', path);
  const { default: App } = await import('../src/App');
  G.__perf.badge = 0; G.__perf.stat = 0; G.__perf.commits = 0; G.__perf.renderMs = 0;
  const onRender = (_id: string, _p: string, actual: number) => { G.__perf.commits++; G.__perf.renderMs += actual; };
  const intervals: { ms: number; fn: TimerHandler }[] = [];
  const realSI = window.setInterval;
  window.setInterval = ((fn: TimerHandler, ms?: number, ...a: unknown[]) => { intervals.push({ ms: ms ?? 0, fn }); return realSI(fn, ms, ...a); }) as typeof window.setInterval;
  render(createElement(Profiler, { id: 'app', onRender }, createElement(App)));
  await settle(F.fs);
  window.setInterval = realSI;
  return { F, D, M, N, intervals };
}
async function settle(fs: { reads: number }) {
  // Wait for lazy route chunks + listeners: at least 400 ms, then until reads are stable for 8 x 15 ms.
  let last = -1, stable = 0;
  for (let i = 0; i < 400 && (i < 27 || stable < 8 || fs.reads === 0); i++) {
    await act(async () => { await sleep(15); });
    if (fs.reads === last) stable++; else { stable = 0; last = fs.reads; }
  }
}
afterEach(() => cleanup());

const PAGES = ['/', '/users', '/institutions', '/institutions/I1', '/school-admins', '/live-tracking', '/trips', '/sos', '/notifications', '/reports'];

test('first load per page (cold)', async () => {
  const out: Record<string, unknown> = {};
  for (const p of PAGES) {
    const { F, D, intervals } = await boot(p);
    const loadReads = F.fs.reads, loadCounts = F.fs.countQueries, byPath0 = { ...F.fs.byPath }, bytes0 = F.fs.bytes;
    // Simulate one minute passing: fire every timer registered with a <= 60 s period once.
    const minute = intervals.filter((x) => x.ms > 0 && x.ms <= 60000);
    await act(async () => { minute.forEach((x) => { for (let k = 0; k < Math.floor(60000 / x.ms); k++) (x.fn as () => void)(); }); });
    await settle(F.fs);
    const perMinute = { firestoreReads: F.fs.reads - loadReads, aggregationQueries: F.fs.countQueries - loadCounts };
    F.fs.reads = loadReads; F.fs.countQueries = loadCounts; F.fs.byPath = byPath0; F.fs.bytes = bytes0;
    out[p] = {
      firestoreReads: F.fs.reads, approxPayloadKB: Math.round(F.fs.bytes / 1024), readsByCollection: F.fs.byPath,
      firestoreListenersActive: F.fs.listenersActive, aggregationQueries: F.fs.countQueries, getDocsCalls: F.fs.getDocsCalls,
      rtdbListenersActive: D.rt.listeners.size, rtdbChildrenProcessed: D.rt.childrenDelivered,
      readsPerIdleMinute: perMinute.firestoreReads, aggregationQueriesPerIdleMinute: perMinute.aggregationQueries,
      reactCommits: G.__perf.commits,
      heading: document.querySelector('h1')?.textContent, errorStates: [...document.querySelectorAll('.state')].filter((e) => /Couldn't load/.test(e.textContent || '')).map((e) => e.textContent?.slice(0, 160)),
      skeletonsLeft: document.querySelectorAll('.skeleton').length,
    };
    cleanup();
  }
  results.pages = out;
});

async function gpsTicks(path: string, ticks = 10) {
  const { F, D, M } = await boot(path);
  const c0 = { ...G.__perf }; D.rt.reset(); M.maps.reset(); const reads0 = F.fs.reads;
  const t0 = performance.now();
  for (let t = 1; t <= ticks; t++) {
    const prev = D.rt.tree.bus_locations.B5;
    await act(async () => { D.rtSet('bus_locations', 'B5', { ...prev, latitude: prev.latitude + 0.0001 * t, updated_at: Date.now() }); await sleep(5); });
  }
  await act(async () => { await sleep(30); });
  const wall = performance.now() - t0 - ticks * 5 - 30;
  const per = (n: number) => +(n / ticks).toFixed(1);
  return {
    ticks,
    rtdbChildrenProcessedPerTick: per(D.rt.childrenDelivered), rtdbCallbacksPerTick: per(D.rt.callbacks),
    statusBadgeRendersPerTick: per(G.__perf.badge - c0.badge), statCardRendersPerTick: per(G.__perf.stat - c0.stat),
    reactCommitsPerTick: per(G.__perf.commits - c0.commits), reactRenderMsPerTick_jsdom: +((G.__perf.renderMs - c0.renderMs) / ticks).toFixed(2),
    markersCreated: M.maps.created, markerSetPositionPerTick: per(M.maps.setPosition), markerSetIconPerTick: per(M.maps.setIcon), markerSetTitlePerTick: per(M.maps.setTitle), fitBoundsCalls: M.maps.fitBounds,
    firestoreReadsDuringTicks: F.fs.reads - reads0, wallMsPerTick_jsdom: +(wall / ticks).toFixed(2),
  };
}

test('GPS tick cost', async () => {
  results.gps = { '/live-tracking': await gpsTicks('/live-tracking'), '/': await gpsTicks('/') };
  cleanup();
});

test('users page: server pagination + search behave', async () => {
  const { F } = await boot('/users');
  const r0 = F.fs.reads;
  const next = () => screen.getByLabelText('Next page');
  for (let k = 0; k < 3; k++) { await act(async () => { fireEvent.click(next()); }); await settle(F.fs); }
  const pagerText = document.querySelector('.pager span')?.textContent;
  const readsForNextServerPage = F.fs.reads - r0;
  const r1 = F.fs.reads;
  const input = document.querySelector('input[type="search"]') as HTMLInputElement;
  await act(async () => { fireEvent.change(input, { target: { value: 'user59' } }); });
  await act(async () => { await sleep(400); });
  await settle(F.fs);
  const rowsShown = document.querySelectorAll('tbody tr').length;
  results.usersPage = { pagerAfter3Next: pagerText, readsForNextServerPage, searchReads: F.fs.reads - r1, searchRowsShown: rowsShown };
  cleanup();
});

test('RTDB listeners after navigating between pages', async () => {
  const { D, F } = await boot('/live-tracking');
  const paths = () => new Set([...D.rt.listeners].map((l) => l.path)).size;
  const seq: { path: string; rtdbListeners: number; rtdbPathsListened: number; firestoreListeners: number }[] = [{ path: '/live-tracking', rtdbListeners: D.rt.listeners.size, rtdbPathsListened: paths(), firestoreListeners: F.fs.listenersActive }];
  for (const p of ['/', '/trips', '/live-tracking', '/', '/institutions/I1', '/live-tracking']) {
    await act(async () => { window.history.pushState({}, '', p); window.dispatchEvent(new PopStateEvent('popstate')); });
    await settle(F.fs);
    seq.push({ path: p, rtdbListeners: D.rt.listeners.size, rtdbPathsListened: paths(), firestoreListeners: F.fs.listenersActive });
  }
  results.navigation = seq;
  writeFileSync(`${process.cwd()}/perf/results-${LABEL}.json`, JSON.stringify(results, null, 2));
});
