# PKR Clubhouse — owner-approved reference, 26 December 2026

Baseline live staging: cd78b0fcb41e0c05983d1b9d0ea218eb44c62cb6. The owner approved the Clubhouse prototype, not another subjective visual direction. Its exact diamond/spade paths, artwork, 80/68/65px navigation, max-width 1420 content, jade/emerald palette, featured live session, next-game and attention column, recent records and mobile bottom navigation are the implementation contract.

Source changes: shared canonical appearance roles across all personal routes, actual shared navigation and notifications, live-feature composition, genuine record-derived game counts and history. Existing role-checked game start, RSVP, invitation, host tools, payment and account callbacks retained. No API runtime, D1, entitlement, financial or production changes. Public OAuth branding/manifest and live table/native layout still need separate compatibility work and acceptance; no claim that all screens have been rendered or matched. Exact-head build, full prior regression suite, new screenshot acceptance, and actual host/player and physical-device acceptance are required before protected staging rollout.

Do not accept a passing source test as visual proof. Compare actual rendered desktop and phone against owner-approved prototype, in both modes; use real data for real screens. No production changes.
## Verification gates (not yet passed)
- Exact approved Games composition: host/member, light/dark, 390/768/1440 widths; actual feature gradients, mark/table SVG rendering, header navigation, real actions, history, no overflow.
- Actual shared route screenshots: Home, Games, Players, Results, Payments, ledger, Calendar, Account, game details, install; both modes and phone/desktop. Existing full eight-shard regression retained. Old visual assertions must be reconciled only against the approved reference; no functional coverage may be dropped.
- Native exact-head typecheck/tests and regenerated shared mark; physical devices still require acceptance.
- Public marketing, OAuth, installed PWA/store icons, fictional design-review route, remaining modal and route-by-route visual acceptance are not certified by the shared-theme change. No release until all applicable checks and visual review pass.


## Regression repair (15ff39e evidence)

Both web builds succeeded. Native, gameplay, dashboard overflow, all 110 main-workspace layouts, 12 approved Games scenarios and 40 route screenshot checks passed. Six broader groups failed due to prior palette/sidebar assumptions and real header/contrast issues. Fixed the shared header's safe-area reservation, minimum account target and fixed scroll positioning; aligned secondary feature panels with the emerald palette and ensured brand visibility on those dark panels. Changed launch colour while keeping PWA ID, paths and icons. Update the old visual tests against the actual approved component, preserving all actions, records, financial sign colours, overflow, scrolling and contrast checks. No backend or production changes. Rendered reference comparison and full regression remain required.

## Remaining three regression groups — 724017f evidence

Five of eight shards passed, including full gameplay, hosting, access/installed header, dashboard overflow and secondary workspaces. The main responsive suite passed all 110 cases, tab and standings suites each passed 32/32, archive passed 12/12 and the dedicated Clubhouse Games suite passed all 12. Native acceptance passed. Three precise failures remain: the new shared route test demanded one notification control despite the synthetic fixture explicitly reporting `available:false`; the actual record dialog retained legacy navy; the broad viewport suite expected old live-game navy rather than the approved obsidian canvas. The new route test exercises a synthetic enabled inbox with one real fixture alert and opens/closes it, and separately verifies the original unavailable feature stays hidden. No availability gate or real API data changed. Modal paint uses the canonical surface tokens without changing financial tones, native modal or focus/record assertions. The live canvas test verifies the exact approved paint and retains all gameplay controls. Full regression and visual comparison remain mandatory. No staging or production release yet.


## Appearance identity regression — ed9c528

Clubhouse web and native acceptance workflow 51920861095 passed. The full regression run 51920861155 has a confirmed game-night-polish failure in all three browser/device scenarios: the Account appearance test still demanded retired `THE NIGHT IS ON` copy and a retired image element. Replace these stale assertions with the approved visible inline Clubhouse wordmark, exact diamond path and actual dimensions; keep the existing persistence, light-mode route, overflow, financial, modal and network assertions. Use the approved 1420px desktop content width rather than the retired sidebar-based calculation. No application runtime changes. Exact-head full regression and visual review still required.


## Actual screenshot review after all CI passed

Exact-head dc36986: all eight full regression shards and both Clubhouse acceptance jobs passed. Downloaded and visually inspected screenshot artifact 17902146992 against the original approved desktop/mobile reference. Games matches the composition closely but header insets and secondary control paint differ. Calendar and game details still show old navy panels and fluorescent lime actions; install, Home and Payments retain legacy primary accents. Light Calendar cards have poor contrast. The earlier viewport test explicitly expected old game detail and Insights navy, so green CI is not visual approval. This focused patch owns those surfaces in the first Clubhouse layer, preserves all real controls, financial sign semantics and layout checks, verifies actual visible retired paint, records initial viewport screenshots, and requires the real loaded ledger before screenshotting. Public brand and installed icon remain unchanged deliberately. No staging deployment, API, database, production or billing mutation. Re-run exact-head acceptance and compare the resulting screenshots before protected rollout.


## Narrow light-mode contrast repair — 6d5d9ab

Both Clubhouse acceptance jobs passed in 51923295646; seven of eight browser shards passed in 51923295612, including all-viewports, gameplay and the earlier appearance checks. The only failed suite was light-appearance-audit in design-secondary: 2.04:1 on two ledger header labels and 1.09:1 on the setup hero secondary button. The repair pairs the ledger labels with the existing on-dark-muted token on emerald (calculated 8.51:1), and excludes the hero-only button from the generic light secondary button rule, pairing its existing on-dark token with the Clubhouse dark surface (calculated 14.96:1). No tests, actions, geometry, data access, financial colours, database or release controls changed. Calculated contrast is not rendered browser evidence; exact-head CI must confirm. No staging or production mutation.
