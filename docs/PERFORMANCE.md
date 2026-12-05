# Performance report

Measured with perf/ harness (real <App/> in jsdom against in-memory Firebase fakes; 6,000 users, 40 institutions, 200 buses, 150 live positions). Read/render counts exact for that dataset; timings are jsdom, not production. No p50/p95 field measurements.

| Page | Firestore reads (first load) | ~Payload KB | Users docs read | Agg. queries | Reads per idle minute | RTDB listeners |
|---|---|---|---|---|---|---|
| `/` | 5500 → **515** | 2282 → **91** | 5000 → **15** | 7 → 7 | 12 → **0** | 3 → 9 |
| `/users` | 5440 → **508** | 2276 → **105** | 5000 → **60** | 0 → 3 | 0 → **0** | 1 → 3 |
| `/institutions` | 5440 → **520** | 2276 → **78** | 5000 → **0** | 0 → 80 | 0 → **0** | 1 → 3 |
| `/institutions/I1` | 5489 → **499** | 2282 → **88** | 5000 → **7** | 0 → 3 | 0 → **0** | 2 → 6 |
| `/school-admins` | 5440 → **520** | 2276 → **113** | 5000 → **80** | 0 → 0 | 0 → **0** | 1 → 3 |
| `/live-tracking` | 5443 → **643** | 2276 → **166** | 5000 → **200** | 0 → 0 | 0 → **0** | 3 → 9 |
| `/trips` | 5940 → **1140** | 2349 → **239** | 5000 → **200** | 0 → 0 | 0 → **0** | 2 → 6 |
| `/sos` | 5490 → **540** | 2283 → **107** | 5000 → **50** | 0 → 0 | 0 → **0** | 2 → 3 |
| `/notifications` | 5560 → **566** | 2298 → **101** | 5000 → **0** | 0 → 1 | 0 → **0** | 1 → 3 |
| `/reports` | 6992 → **2110** | 2501 → **304** | 5000 → **0** | 1 → 99 | 2 → **0** | 1 → 3 |

| Per GPS update | `/live-tracking` before → after | `/` before → after |
|---|---|---|
| rtdbChildrenProcessedPerTick | 150 → **1** | 150 → **1** |
| statusBadgeRendersPerTick | 200 → **1** | 29 → **0** |
| statCardRendersPerTick | 0 → **0** | 8 → **0** |
| reactCommitsPerTick | 1 → **1** | 1 → **1** |
| markerSetPositionPerTick | 1 → **1** | 1 → **1** |
| markerSetIconPerTick | 153 → **0** | 150 → **0** |
| markerSetTitlePerTick | 153 → **0** | 150 → **0** |
| fitBoundsCalls | 0 → **0** | 0 → **0** |
| firestoreReadsDuringTicks | 0 → **0** | 0 → **0** |
| reactRenderMsPerTick_jsdom | 17.67 → **5.11** | 3.53 → **0.56** |
| wallMsPerTick_jsdom | 24.83 → **1.99** | 7.13 → **0.18** |

| Navigation step | RTDB listener registrations before → after | RTDB paths listened before → after |
|---|---|---|
| `/live-tracking` | 3 → **9** | 3 → 3 |
| `/` | 5 → **9** | 3 → 3 |
| `/trips` | 6 → **9** | 3 → 3 |
| `/live-tracking` | 8 → **9** | 3 → 3 |
| `/` | 10 → **9** | 3 → 3 |
| `/institutions/I1` | 11 → **9** | 3 → 3 |
| `/live-tracking` | 13 → **9** | 3 → 3 |

## Indexes to deploy
firebase deploy --only firestore:indexes (5 new composite indexes on users).
