# PKR product rebuild — staging only

Owner direction, 26 December 2026: retain the original production visual identity, stop theme stacking, rebuild the actual product experience and never modify production. Existing production source reference: 3bef558f901e80ebd58bf8884efea1c53285a190. Staging baseline: cf5fcffab393a191fedf253694063630d74ee417. This branch must never be merged into main or deployed to production. All existing APIs, game-start permissions, offline engine, records, subscription and financial calculations remain unchanged. No new subscriptions or dependencies.

## Batch 01 — first vertical slice

- Restore original production wordmark, mobile/desktop navigation markup and semantic palette, preserving staging club-selection/navigation logic, and one shared notification centre.
- Restore branded role-specific Home presentations as baseline, retain live-game access for players, remove repeated schedule copy.
- Remove the rejected Clubhouse global stylesheet and retired shell/live feature components. Remove inactive editorial Home and duplicate navigation/session rules. Remaining editorial rules still serve secondary routes and will be retired as each is migrated.
- Replace Games with reusable component-scoped page heading, section, button and empty state. No new global style layer. Live table first; upcoming sessions with guarded StartGameButton; role-aware RSVP and existing game management actions; historical review and complete archive. Actual saved records only.
- Preserve share-club access, calendar, history and hosting disclosure. Restore saved-role entry and result-sharing brand.
- Existing full regression and protected staging release gates remain. Only design-specific build-time assertions are updated to the original brand and new scoped workspace. Existing functional and financial tests retained. The older Clubhouse-specific browser/gallery assertions still need reconciliation before deployment. Do not claim this first batch is visually accepted or production-equivalent until rendered evidence is reviewed.

## Route inventory and sequential ownership

| Batch | Existing surfaces and journeys | Acceptance requirement |
|---|---|---|
| 01 | dashboard; events/[id] Games, history, RSVP and hosting; shared shell; account appearance | Real rendered host/member phone/tablet/desktop, dark/light, navigation, start/permission/archive tests |
| 02 | dashboard full and player views, club picker, approvals, search, onboarding, setup, scan and all Home dialogs | One role-focused Home; preserve every actionable record and entitlement |
| 03 | events/[id] members, roster, invitation, approval, player detail/history and membership dialogs | Full role-aware member lifecycle; real avatars and accessible records |
| 04 | results, games/[id], games/[id]/analysis, games/results/[token], sharing | Consistent results hierarchy, underlying saved records and reconciliation |
| 05 | payments, insights ledger, balances, record sheets, approval/dispute and settlement | No changed money calculations, statuses, permissions or transaction paths |
| 06 | schedule, games/[id]/rsvp, lobby, share, invite/[token], phone-invite/[token], install, mobile-login | Actual scheduling/start/invite/guest and device workflows |
| 07 | account, account/deletion, instant, billing notices and subscription/settings dialogs | Existing access, billing, deletion, preferences and data safety |
| 08 | games/[id]/play, games/[id]/tv, games/live/[token], tournament, spectator, offline and physical device | Preserve gameplay geometry, clock and financial state; physical acceptance mandatory |
| 09 | public home, pricing, privacy, terms, responsible-use, support, brand, three marketing landing pages and design-review | Public/legal/OAuth/assets unchanged until separately reviewed; no production release |
| 10 | Remaining modals, errors/empty/loading, native source consistency, full style retirement and commercial staging acceptance | Every route and dialog rendered and inspected, protected gates green, explicit owner acceptance |

Baseline has 33 page routes, 106 frontend CSS sources and 51 root CSS imports. This is a source inventory, not a fresh authenticated walkthrough. Initial review only; the final architecture and appearance of each workspace must be established by actual screenshots and functionality, not a mocked prototype. Do not introduce a further theme selector. Work one vertical slice at a time.

## Safety and release

This development workflow is isolated and read-only with synthetic data, no Cloudflare deployment credentials, no production environment and no deployment action. Current staging site remains at the previously published Clubhouse release until approved exact-head protected frontend-only staging deployment. Do not merge to the release branch until source/build, actual visual and functional acceptance pass. Native distribution is unchanged. Rollback baseline: current staging deployment b316c823-c6db-42fb-92a3-ef428814cf64 / version 5503dab1-2535-4e44-ad85-001903b3a660. Physical signed-in device review remains outstanding.

## Batch 02 — focused Home (source)

First-workspace run 51951797553 passed build, all 12 host/member Home/Games visual geometry scenarios, all 12 scheduled-start/role/failure/password scenarios and all four smart-host scenarios. Archive interaction checks reached the final paint assertion; all 12 rejected the old Clubhouse ink expectation. The exact restored production ink is now asserted while all archive interaction, row geometry and record checks remain. New focused host and player Homes use the same scoped components as Games, with a single real session feature, role-aware actions, explicit loading/error/partial payment states, underlying attendance records and no duplicate hidden old session composition. Default Home for a new preference is focused; an explicitly saved full dashboard preference remains, with reversible access. Existing full dashboard and its original controller, RSVP access, player record, payments, performance, club list, onboarding, approval, installation and modal functionality remain. Actual authenticated acceptance, comprehensive Home subpage consolidation, legacy full-dashboard styling and the rest of the route register remain open. No staging publication or production change.

## Batch 03 — Players workspace (source)

Batch 02 combined verification completed successfully (run 51952433169). Replaced duplicate Players stage/heading and legacy directory markup with one shared heading, component-scoped directory and persistent section tabs. Directory search, role filters, actual avatars, underlying game history, historical participants, archived visibility, profile editor, identity linking, merge checks and remove-access handlers remain. Separate invitation form from private contacts; retain account recovery, phone-ownership warning, WhatsApp and QR operations. Approvals retain existing actions and loading/error/empty states. Non-owners opening owner-only deep links see Directory instead of an empty screen. Retire old directory CSS import; retain file pending reference cleanup. Add 18 synthetic role/theme/viewport tests with no writes. Exact combined CI and actual signed-in visual acceptance remain outstanding; no protected release or production change.

Additional Batch 03 verification: invitation form now uses canonical local fields and shared primary action rather than legacy inline paint. Existing name/phone/role and submit handler retained. Dedicated Players tests additionally verify the owner can open and cancel the remove-member confirmation without a write. Exact combined workflow includes original synthetic profile-save regression on Chromium/WebKit and original merge/undo regression, not just screenshot and read-only access checks. No change to permissions, data access, account linking or release scope.

## Power Play V5 integration — 27 December

Single staging candidate integrates the actual Home session artwork, queues, latest/upcoming games, Players profiles and linked Results data, period charts, saved game/financial/settlement drill-downs and exports, payment status summaries and calendar role-aware links. Profiles use exact server-linked player IDs and settled records; incomplete, inconsistent or legacy amounts are never silently zeroed. Other members' private settlements are not fetched. Native source returns to the original shared Power Play wordmark and palette and expands real player results with linked financial records. Existing payment controllers, authentication, game-start checks, live/tournament engine, synchronisation journal, API, database, billing, production and store configuration remain unchanged. The full V5 HTML reference is not imported as a demo into the application. Existing gameplay and secondary settings screens retain original functional implementations; complete visual parity, recurring-game/template changes, native device/signing acceptance and authenticated staging walkthrough are not yet established. Exact-head build, browser screenshots, native unsigned checks and protected environment approval remain mandatory.

### Staging deployment regression repair — 27 December

Failed exact release 2bd26a5cb414ee851c567f8289a5f3299262f371 did not publish. Dedicated frontend/native, gameplay, sharing and security checks passed; broad legacy browser and gallery tests still targeted removed Clubhouse selectors, old colour tokens and old default/record navigation. Actual light Home dark-feature contrast defect repaired using scoped canonical paired tokens, and distinct player rank chips restored. Introduced stable non-styling workspace hooks, updated legacy Cloudflare runtime journey and screenshot routes, retained original record sheet drill-down and swipe tests. Member empty Games calendar action restored. Other legacy browser suites must be reconciled and executed before another protected deployment request. No API, finance, data or deployment guard changes.
