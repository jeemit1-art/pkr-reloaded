# PKR development and release checks

## Routine development

Use branches named `development/pkr-dev-<task>`. The responsive browser workflow builds and type-checks the exact source once, archives only the build and generated runtime assets, checks the archive SHA-256 and commit identity, and runs the chosen browser suites in parallel.

An exact, non-force-pushed diff containing only reviewed leaf routes/components can use affected suites. Shared styles, libraries, configuration, tests, unknown files or unavailable history select full coverage. Every browser run keeps the build, read-only records, financial, gameplay safety and structural checks. Routine native verification is triggered by native files or shared API/Worker contract changes, not ordinary web styling. Main PRs and manual responsive runs retain all eight existing browser groups. New routine branches additionally cover the V5-specific suites. Older V5 acceptance branches retain their dedicated source scope guard and native/gallery review.

## Staging

A protected existing-branded-frontend request that changes only its request JSON, exactly matches the parent and source identity, explicitly forbids production/API/billing/domain changes and does not change the deployed API source may use one branded Cloudflare package. Full staging isolation, Worker tests, Next route generation and TypeScript, actual Cloudflare runtime, metadata and legal checks, synthetic commercial journey, audited dependency lock, exact package restore, protected publisher and environment review remain mandatory. Legacy, initial, manual, production and ambiguous release contexts retain all existing checks. This optimisation does not change the protected publisher, authorise an API deploy or reuse a candidate across differing commits.

The shared Next archive is for synthetic browser testing only, never Cloudflare publishing. Package identity, environment permissions and production release workflow requirements are not relaxed.

## Verification

The CI planner has offline assertions covering affected and full selection, missing history fallback, shared files, gameplay checks and exact branded-only requests. Before adopting the routine branch convention, require a successful full shared-build workflow and the existing protected release checks. Track actual run times before making quantitative speed claims.

## Browser setup without operating system upgrades

The responsive browser, Game Hub and both Cloudflare candidate profiles use Microsoft's version-matched Playwright 1.56.1 Noble image through `frontend/scripts/ci-playwright.sh`. Keep the pinned npm client, verify both Chromium and WebKit launch, log the pulled image identity, and reuse that image for all suites in the job. The package pull has a six-minute limit and no apt-install fallback. Build and independent package verification stay on the original runner; only credential-free synthetic browser scripts run in the image, with explicit public environment variables and the existing loopback fixture URLs. Screenshots remain available through the reviewed workspace or dedicated test output directory. The version tag is pinned; record the resolved digest on each run. Image pulls still consume time on fresh runners. Do not claim measured savings until a successful actual run. Older specialist workflows and protected publishing remain unchanged.
