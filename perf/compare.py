#!/usr/bin/env python3
"""Print a before/after comparison table from perf/results-before.json and perf/results-after.json."""
import json, os
here = os.path.dirname(os.path.abspath(__file__))
b = json.load(open(os.path.join(here, 'results-before.json')))
a = json.load(open(os.path.join(here, 'results-after.json')))
print('| Page | Firestore reads (first load) | ~Payload KB | Users docs read | Agg. queries | Reads per idle minute | RTDB listeners |')
print('|---|---|---|---|---|---|---|')
for p in b['pages']:
    x, y = b['pages'][p], a['pages'][p]
    u = lambda r: r['readsByCollection'].get('users', 0)
    print(f"| `{p}` | {x['firestoreReads']} → **{y['firestoreReads']}** | {x['approxPayloadKB']} → **{y['approxPayloadKB']}** | {u(x)} → **{u(y)}** | {x['aggregationQueries']} → {y['aggregationQueries']} | {x['readsPerIdleMinute']} → **{y['readsPerIdleMinute']}** | {x['rtdbListenersActive']} → {y['rtdbListenersActive']} |")
print()
keys = ['rtdbChildrenProcessedPerTick', 'statusBadgeRendersPerTick', 'statCardRendersPerTick', 'reactCommitsPerTick', 'markerSetPositionPerTick', 'markerSetIconPerTick', 'markerSetTitlePerTick', 'fitBoundsCalls', 'firestoreReadsDuringTicks', 'reactRenderMsPerTick_jsdom', 'wallMsPerTick_jsdom']
print('| Per GPS update | ' + ' | '.join(f'`{p}` before → after' for p in b['gps']) + ' |')
print('|---|' + '---|' * len(b['gps']))
for k in keys:
    print(f'| {k} | ' + ' | '.join(f"{b['gps'][p][k]} → **{a['gps'][p][k]}**" for p in b['gps']) + ' |')
print()
print('| Navigation step | RTDB listener registrations before → after | RTDB paths listened before → after |')
print('|---|---|---|')
for x, y in zip(b['navigation'], a['navigation']):
    print(f"| `{x['path']}` | {x['rtdbListeners']} → **{y['rtdbListeners']}** | {x['rtdbPathsListened']} → {y['rtdbPathsListened']} |")
