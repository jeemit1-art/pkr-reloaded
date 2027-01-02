# PKR production redesign V2 — isolated implementation candidate

Owner-approved interactive HTML: PKR_Production_Redesign_Interactive.html
SHA-256: ddb8c5988f2ab176068d6a8b9738c7a5174046d28dd85fe9bd5a602566e1e3d6
Embedded CSS SHA-256: 951e583003aade7919ee10846df2fc965f1ddaf1cfda434faa153c4fb5b66910

Base: frozen PR #340 head a8fc8f2360ca57c9dc719bfdd9f35c66bcdf8033. Branch: design/pkr-production-v2-20270102. This branch does not request or authorise any production/staging release. Do not merge before the independent Batches 4–6 release has landed and its acceptance is recorded. Reconcile against final main, retaining every intervening functionality and security fix. No changes to Worker, D1 schema, credentials, deployment workflows, game engine, billing or original native gameplay palette. Do not transplant prototype mock data or fake actions. Preserve original wordmark, actual avatars and verified records.

## Implemented in this candidate (not yet accepted)
- D01: exclusive Results/profile request states and slow-request notice; existing verified reports retained; game records remain reachable. Account identity/sign-out before diagnostics, notification device status under Notifications, separate theme settings, mobile settings index.
- D02: compact directory, actual invitation/approval counts, one role label, host administration before list, existing identity and membership APIs retained, profile Game totals/Payments split, invitation language.
- D03: active-view summaries, separate directions and subset, ledger tools above list, 20 rows with Load more, AUD grouping, same scoped verified export and correction controls.
- D04: compact Home with recent records and personal balances, remove duplicate scheduling action, preserve active session links, real availability workflow; Games planning and recent history with all historical/advanced destinations retained.
- D05: join-first public route and focus, original Google above recovery, generic hosting entry without plan-specific preselection, offer only when existing feature flag permits, prioritised support, scoped palette on public routes. Existing legal/provider disclosures and authenticated actions retained.
- D06: scoped runtime CSS uses approved V2 exact colour values, core dimensions and component styles; native non-game reference palette/layout and core labels adjusted. Original approved stylesheet is retained until full V2 mapping is validated; no claim of pixel equality.

## Mandatory outstanding acceptance before merge
1. Reconcile base with the independent release after #340 and review all overlapping files; prove no lost functionality or permissions. Do not cherry-pick release controls or migration request files.
2. Build/typecheck and run existing clean-workspace, public, native and browser tests. Adapt tests for intentional labels/layout changes only with explicit assertions, not bypasses. Check staging and production candidate builds without credentials. Verify no deployment request on this branch.
3. Obtain exact approved HTML source in checkout and retain fingerprint, produce matched screenshots at 320/390/430/768/1024/1440 CSS px, both themes, hosts/players, empty/upcoming/active/completed, 200% text, keyboard, focus and reduced motion. Compare visual bounds, font and colour. Target approved screenshots, not old V5 screenshot baseline. Current CSS is an adaptation, not proof of exact parity. Replace any stale tour assets with freshly captured fictional records from the exact candidate; preserve tour controls and legal links. Public tour, scheduler details, full native screen compositions and physical device acceptance still need dedicated verification and implementation adjustments as findings require.
4. Reproduce production Results report with independently reconciled test fixture, slow/offline/partial/error/zero/retry, scope switches and source drill-down. UI state cleanup alone does not prove the production underlying data issue is fixed. Verify no assumed zero or stale figures. Confirm payment direction, non-receipt subset, pagination, export scope and exactly-one saved change under retry, with no poker-result changes. Existing financial calculations are unchanged.
5. Test real invitation approval, guest-only scope, existing sign-in, recovery, subscription and notification permission using authorised staging test accounts. Verify all role checks and private token handling. No production mutations.
6. Verify native iOS/Android and installed PWA, physical phones/tablet, safe areas/keyboard, actual gameplay screenshots and interactions unchanged. User approval of staging screenshots and authenticated journeys required before a separate protected production release.

Status: implementation candidate, not a completed or approved release. Browser/build/device tests have not yet run for this commit. No deployment requested.

### Consolidated follow-up: interaction parity
- Payments: selected direction is visually and programmatically exposed; CSV confirmation now explicitly covers all current matching records, not just the visible page; Home amounts use two-decimal Australian currency formatting.
- Scheduling: session type determines compatible formats; existing scheduling/template/validation handlers remain in place.
- Invitations: scope is explicit and the empty upcoming-game prerequisite is explained.
- Public tour: keyboard tab navigation and horizontal scrolling, selected state and zoom contrast; older screenshots are explicitly labelled until real V2 captures are available.
- Native Payments: tabs precede the contextual summaries; existing authorised correction, history, reminder, export and pagination actions remain. No gameplay change.
- Verification still required: actual compiler/build, browser screenshots, automated checks and physical-device acceptance. Source edits are not proof of runtime or visual parity.

### Results and mobile workflow completion — development only
- Reporting presents one exclusive loading/slow/offline/failure/reconciliation state, with dashes rather than invented values, access to listed games while checking, and a separate verified-empty state. Requests are cancelled on scope change, rechecked on reconnect and have a 90-second client-side timeout; the 10-second slow message is retained. The original reporting API, calculations and identity checks are unchanged. The UI changes do not establish the cause of the production report failure.
- Results selection is retained in memory for the current account/club/role while reviewing source records; the selection is discarded on scope change. Chart point drill-down uses the existing game route. No report values are stored in preferences.
- Compact Home club summary, notification focus restoration, accessible mobile directory filter disclosure and active selection count, authorised profile editing shortcut, and account navigation/focus improvements. Tablet rail and narrow account controls follow the approved 680/1000px breakpoints; gameplay routes remain separate.
- Existing source ownership checks are updated for the intentional tools-before-list and default-period changes. Reporting fixture assertions retain withheld amounts and refresh/retry. Full legacy test locator and visual-baseline reconciliation, compiler execution and device acceptance remain required. No deployment.

### Native presentation alignment — development only
- Account: profile and sign-out precede notification management. Mobile settings index opens individual existing sections and retains the account identity and original sign-out confirmation. Desktop retains the side-by-side index. Native notifications and invitation labels are clearer without changing permission checks or access routes.
- Directory: role, sort and activity filters are compact disclosures with an active filter count. Verified saved-game counts are shown only after the existing checked-room and leaderboard evidence; absent evidence is not treated as zero.
- Home: one state-specific primary action, the existing live-session entry, recent games and personal balances together, club overview below, and no redundant empty second schedule list. The native calendar is the planning fallback; a dedicated availability deep-link and physical-device parity remain open.
- Native wide-screen breakpoint matches V2 outside original live/offline presentation. Existing live-session route and original palette are retained. These changes require compiler, screenshot and device verification before any merge.

### V2 interaction and acceptance preparation
- The native empty Home opens the existing verified date-poll interface directly, with the calendar still accessible. No extra game creation or vote handler was introduced. Native reference layout dimensions and row/touch targets are aligned to V2; live/offline palette and gameplay files stay protected.
- Existing web hosting tools are grouped into Preparation and Administration. Confirmations includes a verified transfer count. Payment export and directory interaction assertions have been updated while retaining the original permissions, identity, amount, mutation and no-write assertions.
- Responsive fixture changes cover 320, 390, 430, 768, 1024, 1440 CSS px and both themes; above-fold targets, payment tools ordering, native/web palette parity, offline withholding and verified empty period are checked in the test source. The older V5 stylesheet and original game-art checks remain intact. Tests still need execution.
- Full production-candidate regression, actual V2 tour captures, all-device acceptance and root-cause reconciliation of the original reporting problem are not established by this change.

### Isolated verification workflow
The design-only workflow runs solely on the dedicated branch when the workflow or contract test changes. It uses fictional fixtures and read-only repository permissions. Existing deployment workflows are unchanged. Compilation and focused browser/native checks must report actual outcomes before acceptance; no deployment is authorised. The reference fingerprint remains ddb8c5988f2ab176068d6a8b9738c7a5174046d28dd85fe9bd5a602566e1e3d6. Physical-device and full release-candidate tests remain required.

### Failed verification repair (run 53240057641)
The first isolated run passed the protected source gate, clean web typecheck/build, public compile, and browser reporting, invitations, player administration and payment tools. Native syntax error, four browser suites and three native source tests failed (328/331 native tests passed). Repairs: close the native account JSX conditional, restore both real shared dashboard layouts on web/native, maintain the original native navigation controller, keep a schedule action when a game already exists, collapse mobile filters on reset and reduce actual directory row/control height, use the visible account index and expand delivery diagnostics in the acceptance journey, and use theme-specific selected-navigation colours. The numeric above-fold targets and payment/access assertions are unchanged. The next run must verify the repairs; no release approval. Latest main added a production release request only; it is deliberately not imported into the design branch while the separate release proceeds.
