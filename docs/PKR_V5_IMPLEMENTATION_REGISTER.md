# Approved V5 direct rebuild — release gate
Reference: pkr-powerplay-experience-v5(1).html, SHA-256 470bd920268f20cb79681223c783eaccedc6d3366a79a377b2b6c0d263d981cf.
Baseline staging: 1994516bb9fdfe0c55b5a455be92e5ccdb3a2f79. Prior compiled gallery: Actions run 52032708380, artifact 17944584331. Baseline comparison: 96 matched screen/viewport/appearance combinations (host and member, dark/light, 390/768/1440); records differ from reference demo, so these are layout evidence, not pixel-equality passes. Host Home hero top approved/compiled: 186/458, 186/315, 227/333 px. Member mobile hero >1400 px below reference. No acceptance based on prior green build.

| Scope | Source ownership / existing functional implementation | Status |
|---|---|---|
| Host, co-host and player Home | V5HomeSurface + PrivateClubHostHome/PlayerHome; controllers and RecordMetric retained; approved hierarchy, tokens, table illustration and geometry; legacy selectors excluded at compilation | Direct source rebuilt; compilation, interactions and rendered parity pending |
| Shell, navigation, responsive breakpoints, theme and clubs | PersistentNavigation, layout, PersonalAppearance, dashboard room selection | Baseline compared; direct rebuild pending; existing sidebar cutoff differs from approved |
| Games/current/live/archive | events/[id], PrivateClubGamesLobby, GamesArchive, start controls | Baseline compared; rebuild pending |
| Calendar, scheduling, editing and cancellation | schedule, event/game forms | Baseline compared where captured; rebuild pending |
| Game details, RSVP, attendance, invitations and sharing | games/[id], rsvp, share, invite, phone-invite | Existing workflows retained; rebuild/verification pending |
| Directory, player profiles, member permissions | events/[id]?tab=members, results/player/[id] | Baseline compared; rebuild pending |
| Results, insights and personal records | results, insights, record-details | Baseline compared; rebuild pending |
| Payments, settlement, reconciliation and record dialogs | payments, GameNightPayments, RecordMetric | Baseline compared; rebuild pending |
| Live table, lobby, hand recording, spectator, TV and tournament | games/[id]/play, lobby, games/live/[token], tv, analysis, tournament logic | Existing gameplay retained; direct presentation rebuild and interaction parity pending |
| Account, install, notification, onboarding, errors/empty states and accessibility | account, install, NotificationCentre, auth, PWA shell | Rebuild and state coverage pending |
| Native iOS and Android | native/App.tsx, NativeWorkspace, HostWorkspace, PlanningWorkspace, OfflineHand, OfflineTable, GameTools, TournamentWorkspace, SettlementDesk, NotificationWorkspace, PrivacyWorkspace | Separate native draft exists; do not merge; direct native component rebuild and physical device parity pending |

## Decisions requiring acceptance / real-data constraints
- Focused Home contains only approved primary sections. Detailed overview, club management and host assistant remain accessible via existing Account preference and full dashboard URL; no new primary navigation item. Existing entitlement and error notices remain when necessary.
- Real record values replace all demo figures. Membership count may be unknown; missing buy-in, attendance and payment information is unavailable or partial, never invented as zero. Player payments are scoped to authenticated member records. Decorative table SVG is not the live table or real seat data.
- No demonstration-only actions or fabricated tournament; existing game details, RSVP and live route substitute real actions. The approved demo disclaimer is not a production feature.
- First slice does not certify native parity or the remainder of the application. No staging or production deployment. No changes to API, data, payments calculation, billing or gameplay rules.
- Future acceptance: match reference and compiled app at each viewport with equivalent fixtures, theme, role and state; retain before/after screenshots and measurements, pixel overlays where stable; verify actions and permissions, existing regressions, actual physical devices and staging/production safeguards. All screen rows must pass before staging release.

## Home access and evidence correction — 27 December 2026
- Commit a0299545 passed actual web compilation, selector isolation, native tests/typecheck/unsigned bundles, dashboard-overflow and all-viewports; smart-host browser failed because its test attempted to find the moved assistant on focused Home. The existing full overview is now discoverable through Account > Appearance & club for all approved roles, with host preview still permission-gated. Account club management uses the explicit full-overview link. Browser regression tests now traverse that existing navigation and retain the original RSVP edit-token, financial-record, host assistant, cross-device sync, archive, notification and permission assertions. No extra panel is inserted into the approved Home composition.
- Original hero date and live action icon restored; host and player show verified record-backed figures, not demo values or inferred actual start times. Membership queue row is conditional on saved pending requests. Selected-club records are scoped by identifier and remounted on club changes.
- Gallery capture runs even if a functional browser assertion fails (provided isolated server started). A failed assertion still fails the workflow. All screenshots remain test-only. Remaining unexplained geometry, actual native presentation and all other implementation rows remain open. Do not merge/deploy.

## Native Home and shared native navigation source batch
- Genuine React Native V5 Home uses original section hierarchy, typography, palette and vector-derived art. The existing reviewed rasteriser generates the table and navigation assets. Live detail and ledger reads use the existing validation helpers, labelled unavailable or partial where evidence is missing. Existing host schedule, session and result workspaces receive record-specific navigation. No new dependency or API write paths.
- Native shell now uses the five approved glyphs, club label, theme and account/notification destinations. Staging environment notice remains visible. Native gradient rasterisation, platform fonts, wider tablet navigation, physical devices and precise visual comparison are still open; source changes are not visual acceptance. No deployment.

### Consolidated source batch — Sessions, calendar, appearance and native verification
- Games Sessions now uses the same owned V5 heading, gradient table illustration, record rows and primary/secondary actions as Home; original scheduled start, RSVP, quick-seat, cancel, delete and sharing handlers are retained. Additional operational controls remain visibly accessible, not silently removed. The advanced archive remains on its existing controller/presentation pending direct port.
- Games tabs and the calendar grid are direct V5-owned elements; original filters, navigation and month/day selection remain. The surrounding calendar and room frames still require matched-render review.
- Player and host Home preference options now have explicit dark/light owned surfaces; this addresses the measured player light-mode contrast failures, pending rerun.
- Native CI staging scope expanded ONLY to the specific presentation, asset-generation and test files changed in this batch; unchanged API, financial and deployment exclusions remain. The native source test checks actual WebView usage instead of matching explanatory comments. No dependency-lock changes, server writes, deployment or production changes.
- Full screen parity, native rendering and actual acceptance are not asserted by this source commit.

### Consolidated follow-through — primary directory and result/payment presentation
- Native compile correction: use the installed React Native `StyleSheet.absoluteFill` API. The prior source-only check and staging-scope gate have advanced past their earlier failures; actual native bundle build and device comparison remain required.
- Games fixes: one start control for a scheduled featured session, correct existing glyph type, no CSS `!important` or legacy override rule in owned stylesheet.
- Players/Results headers and section tabs, Results recorded metric strip and leaderboard rows, player-profile tabs and Payments outstanding balance / recorded metric strip now own their V5 layout and theme declarations; existing authenticated record and navigation handlers remain intact. Host Invite player action opens the existing invitations section, with no new entitlement. Existing operational panels, search controls, archives, profile details, settlement transactions and gameplay controls are preserved; their direct visual rebuild is NOT complete.
- Fixed regression-test setup and stale DOM targets, retaining actual fixture permissions, record integrity, no-write, navigation, viewport and contrast assertions. Owned V5 tab type is checked against approved 12px rather than the removed legacy component's 13px. Build and screenshots are still acceptance gates.
