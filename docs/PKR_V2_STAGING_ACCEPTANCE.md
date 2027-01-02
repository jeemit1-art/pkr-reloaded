# PKR V2 staging acceptance and release sequence — 2 January 2027

**Scope:** Owner-approved interactive redesign, non-gameplay screens only. Existing staging Worker, authentication, API, database, billing and live table remain unchanged. This is a staging review, not approval of production release.

| Gate | Evidence required | State |
| --- | --- | --- |
| Isolated redesign | Successful run 53248858751, exact source beb5b44b70c6ec14317e0fd0fa063d92d9e4b306; eight browser suites, 331 native tests, twelve responsive runs, five populated capture combinations, all eight public tour views | Passed |
| Gallery adoption | Artifact 18446450377, exact verified manifest and all 14 WebP hashes, only 15 gallery files committed | Prepared; run required |
| Existing staging package | Credential-free audited branded Cloudflare build, runtime tests and independent package restoration from exact adopted commit | Prepared; run required |
| Additional regressions | Chromium and WebKit payment scope/filter/amounts/withholding/reminder and Home action/attendance/club switching | Prepared; run required |
| Source integration | Latest main and staging ancestry, no old production request imported, no Worker or gameplay changes | Checked against main 599487913811353ed6cf4190c0634ad905c77624 and staging 3ac810c77a88af33f478ae3d9398971d96069cfc; recheck before merge |
| Protected staging publication | Fresh existing all-Worker/routing baseline, staging-only environment and exact protected staging build; no API, D1, production, domain or billing writes | Outstanding |
| Authenticated staging review | Exact hosted source proof; host/co-host/member/guest, both themes and club layouts, real club historical Results versus independently reconciled original records | Outstanding |
| Design fidelity | Compare 390×844 and 1440×900 against the owner-approved HTML, exact tokens/layout and all differences documented; all actions functional | Partial |
| Accessibility and physical device | 320/390/430/768/1024/1440, contrast, 200% text, keyboard, VoiceOver/TalkBack, actual iPhone/Android/tablet orientations and installed PWA | Partial; real devices required |
| User acceptance | Five representative people, four of five unaided per task, zero wrong person/direction payment interpretations | Outstanding |
| Production | Separate owner approval and protected release checks | Not authorised |

## Owner staging review

Once the protected staging-only release has succeeded, open https://staging.mypkr.app/ and sign in with the existing staging identity. The authenticated app should open the current branded workspace at /pkr-review/index.html. Use a staging-only club for any write tests. Verify Home (empty/upcoming/live and shared layout), Games (planning, calendar, historical sessions, scheduler and tools), Players (directory, profile, scoped invitations and approvals), Results (all time, periods, source records and honest unavailable states), Payments (separate payable/receivable directions, confirmations, history, filters, export and on-screen modal actions), Account (identity, Sign out, theme, notifications, diagnostics, recovery). Verify public Home, pricing, original Google sign-in, join, product tour, install, support and legal. Check iPhone, Android and tablet in portrait and landscape. Do not test writes against production.

Record the route, expected/observed result, build hash, role, theme, viewport/device and anonymised evidence for each acceptance item. Preserve original game rules, balances, payment status, membership IDs, and sign-in recovery. A passing synthetic suite does not establish a production data diagnosis or physical-device acceptance.

The preflight package is not publishable. Do not pass its run or artifact identity to a protected publisher. The protected staging branch must rebuild the exact merged source and independently restore that package under the existing staging environment. Do not use old Batches 4–6 migration requests or repeat migrations.

## Preflight checkpoint 53250202904
Gallery adoption passed at 621025f31fc23775d015eec7c806d7882cc3c84c; additional financial and attendance suites and independent design run 53250202307 passed. Actual branded package build passed, but retained legacy WebKit phone/short-phone auth/me/events access-control runtime errors stopped the browser phase. No staging deployment. Repeat preflight reads committed gallery and uses paired HTTPS loopback fixtures; no repeat asset write or relaxed browser-error check. Complete every independent browser suite, and require success of all before packaging.

## Preflight checkpoint 53251523030
All eight actual compiled V2 host/member desktop/mobile Chromium/WebKit journeys, both palettes and PWA handoff passed. Additional financial/attendance and independent full design checks passed. Legacy dashboard test stopped only on the new quiet-window condition: successful reads recur each second, and 1250 ms could never elapse. Corrected fixture drain retains both zero-pending checks and finite timeout, with a deterministic regression. Full legacy WebKit journey, dry-run and independently restored candidate archive still require successful execution. Protected staging and main remain unchanged.

## Preflight checkpoint 53253022439
All compiled V2 staging journeys, additional financial/attendance tests and all but one legacy browser case passed. Remaining WebKit phone CORS runtime failure triggered deeper source review: the original host dashboard's countdown rerendered the entire page every second and attention/insights panels shared duplicate scoped keys. Correction isolates the display-only countdown and assigns distinct scoped keys in the retained host/player dashboards; no gameplay or authentication changes. The actual compiled browser suite must now also demonstrate advancing countdown, stable panels, and no countdown-triggered auth/membership reads. Full runtime error checks remain mandatory. Staging remains unchanged.

## Completed production ancestry reconciliation

The staging-only V2 publisher requires a mergeable draft staging-to-main validation PR at the exact protected request head. PR #346 was blocked by the historical Batches 4–6 browser-test conflict. Preserve the full verified V2 test including every production viewport-isolation repair and the four completed production control blobs. The completed production controller self-test pins historical browser hashes and therefore cannot run against a later redesigned workspace. In the legacy production workflow only, when the exact completed main commit is an ancestor, the historical request and all reviewed migration/controller dependencies are unchanged, and there is no request-only push, execute the original self-test inside a detached immutable historical worktree. Retain current compilation and migration regression. All new/modified production requests and controls, or request-only pushes, retain the original exact current-tree self-test and unchanged prepare/publish gates. No historical request replay or provider mutation is permitted. Current V2 exact branded package, full CI, fresh request, staging-only environment and hosted acceptance remain mandatory.

## Exact release checkpoint 53263775733 / 53263769353

The legacy launch-gallery job captured all 74 actual retained app screenshots and all four boards. The final homepage verification incorrectly required `/demo/launch-20261127/`, after the approved V2 gallery moved the public tour to `/demo/production-v2/`. The protected publisher therefore stopped during credential-free readiness, before provider access. Keep every legacy capture, viewport, alert and image check; correct only the marketing acceptance to require the exact fourteen reviewed V2 WebP files, fictional-data manifest, dimensions, committed and HTTP-served SHA-256 digests, all eight correct viewport-specific decoded tour images, zoom dismissal/focus and keyboard navigation, and no earlier-gallery substitution. Do not regenerate or replace the approved pack. The repair branch runs the actual existing launch-gallery workflow before protected integration. A fresh request and exact-head checks remain required; no production deployment or database mutation.
