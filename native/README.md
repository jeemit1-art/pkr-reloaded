# PKR Native — iPhone and Android application

This folder contains a **real Expo/React Native application**, not a WebView/PWA wrapper.

The existing production website at https://mypkr.app remains the primary host gameplay
console. **PKR Reloaded** at https://mypkr.app/dashboard is the browser-based option for players
in a private poker group. The native application now has five native workspaces: Home, Results, Payments,
Club and Alerts. Source includes saved club results, account-linked personal results,
canonical member payment records and eligible payer/recipient confirmations,
club standings, approved members, RSVP and seat choice, verified host approvals,
private WhatsApp invitation sharing and native notification registration/test.
Native host controls now include game scheduling/start, a responsive seat map,
reviewed cash-game buy-in/cash-out edits with original values and revisions,
approved member seat assignment and moves, removal of unused seats, game sharing,
and actor-attributed financial history. Players can see refreshed saved live-game
records. The notification inbox includes category preferences and quiet hours.
Final settlement, detailed hand/stack tracking, tournament clock and advanced
planning remain in the existing web console. The direct browser links never carry session tokens.
These are source changes, not evidence of a signed or device-tested store release.

## Implemented source and release boundaries

- Approved users sign in with a single-use, five-minute transfer code. Generate
  it inside the **original authenticated browser** at the corresponding environment's /install page.
  The app stores its JWT in Expo SecureStore, never in a URL or analytics.
- Only authorised members can see private rooms and their RSVP boards. Host
  approval remains required before access is granted.
- Host approval actions and manual WhatsApp invitations call the existing PKR
  Cloudflare Worker. No WhatsApp API fee, automation or address-book import.
- Native notifications use Expo Push Service and the existing Cloudflare Worker.
  Device tokens are registered per user and room with a 90-day expiry. Server
  delivery validates room membership at send time, does not use names/phones
  for sensitive recipients, and drops invalid tokens when Expo reports
  DeviceNotRegistered. Push receipts are checked hourly. Receipt acceptance
  does **not** guarantee notification display.
- A short, original poker-chip alert sound is bundled for the native
  application and enabled on the high-importance Android channel. The Android
  resource is `pkr_alert.wav`; EAS iOS builds retain `pkr-alert.wav` to match
  the existing push payload. For manual iOS prebuild use `PKR_NATIVE_BUILD_PLATFORM=ios`. iOS
  notification volume, Silent Mode and Focus remain controlled by Apple.
  Android channel sound/vibration are also subject to device settings.
- Real push is **deliberately disabled by default** using
  PKR_NATIVE_PUSH_ENABLED. Do not turn it on until the native binary,
  APNs/FCM credentials and a controlled delivery test have succeeded.
- These source files cannot be installed by ordinary iPhone users without
  an appropriately signed build and an eligible provisioning profile. Ad hoc testing
  requires a paid Apple Developer account and registered devices, not a public listing.
  TestFlight external testing requires beta review.
  Apple's App Review must assess PKR's poker/settlement description and
  any host subscription purchase flow. Do not claim approval is automatic.

## Native project setup (developer action, not App Store release)

Requires Node 22.13+, Expo SDK 58, an Expo account and for iOS build signing
an Apple Developer Program account. A Mac with Xcode is optional if using EAS
cloud builds. Remote push needs an actual signed device build.

1. Run the native-check GitHub workflow. It tests fictional saved records,
   resolves and validates the dependency lock, performs a clean install,
   Expo compatibility check, typecheck, security audit and both JavaScript
   platform exports. Commit the verified generated lock before signed distribution.
   Never use npm --force to force incompatible dependencies.
2. EAS profiles explicitly select the known isolated staging Worker for preview/development
   and the verified production Worker for production. Local builds must explicitly select
   one of those exact HTTPS origins. Staging and production sessions/RSVP/alert keys are
   isolated; a staging build must use its staging browser for transfer codes.
3. Run \`npx eas-cli init\` to create or connect an Expo EAS project, then
   use the assigned EAS project ID for \`EXPO_PUBLIC_EAS_PROJECT_ID\`.
4. Verify and reserve app identifiers before signing. The identifiers
   \`app.mypkr.mobile\` in \`app.json\` are **provisional**; don't assume
   the owner controls them or that they are available.
5. Configure iOS APNs entitlement and credentials and Android FCM V1 in
   Expo EAS, including notification icons, privacy disclosures and store
   requirements. Run a development or internal distribution build:
   \`npx eas-cli build --profile preview --platform ios\` or \`android\`.
6. After testing actual devices, enable \`PKR_NATIVE_PUSH_ENABLED=1\`
   in the production Worker and optionally configure \`EXPO_ACCESS_TOKEN\`
   for enhanced push security; release the Worker separately from iOS store
   publishing. Tokens remain private in Cloudflare KV.
7. Test personal invitation → host approval → unified PKR dashboard, then native
   five-minute login transfer, RSVP, room opt-in, remote push receipt, lock
   screen display, notification tap, settings opt-out and app update.
8. Submit through App Store Connect / Google Play when review requirements are
   satisfied. **Store approval is not yet part of this repository release**.

## Native result and payment safeguards

- Saved game views verify room, game, settled status and unique player identities.
- Personal performance uses the existing room-scoped linked leaderboard references,
  never automatic same-name matches. Incomplete linked selections do not show an aggregate net.
- Personal payments use actual saved transfer rows and exact authenticated account IDs.
  Historical imports and legacy transfers remain explicitly unverified, with no inferred debt.
- Confirmations only update the existing server record after explicit confirmation and a fresh
  scope, amount, status and settlement-control check. No funds are transferred by the app.
- Results, payment and club screens are remounted per account and room. Session refreshes
  cannot restore a token after a different session is established or cleared. Older unscoped
  local RSVP edit keys are not silently reused across accounts; use the original browser if needed.

## No-install player flow

Host sends a *personal* invitation (not a generic link). New player taps
the WhatsApp link, requests access, waits for host approval, then PKR
automatically opens **/dashboard?room=...** in the same browser. There is
no need to install the native app, a PWA or TestFlight for RSVP and results
access through approved membership. The host can share the room's generic
/dashboard?room link later; that generic link cannot grant membership by itself.

## Release isolation

- Do not change historical results, buy-ins, financial records, settlement
  states, membership roles or VAPID keys during this release.
- Worker native routes are additive and fail closed until explicitly activated.
- The native project is separate from the Vercel Next.js frontend. Pushing
  frontend changes deploys only the PWA website, not the App Store app.
- Test the native app on physical iOS and Android devices before enabling
  remote native push.
- Never put JWTs, invitation claims, transfer codes, native push tokens or
  Apple/Google signing secrets into query strings or public repository files.

## Private phone testing before store publication

The Android pilot workflow builds a standalone APK using the isolated staging API,
a distinct app ID (`app.mypkr.mobile.staging`) and a disposable staging-only signing
certificate. If the workflow passes, download the `PKR-Android-staging-pilot` artifact
from the private GitHub Actions run, extract it, verify the included SHA-256 digest
and install the APK on an approved test Android device. It is not a production
signing identity; uninstall before installing a differently signed test APK.
Use only approved staging accounts. The staging browser preview may require separate
Vercel access. Remote push delivery is not enabled by this build.

For a repeatable iOS and Android pilot, connect an owner-controlled Expo EAS project,
commit the validated dependency lock, use `eas build --profile preview --platform android`
for an APK and `eas build --profile preview --platform ios` for an ad hoc iOS build.
Register iOS test devices with the Apple Developer account before generating their
provisioning profile. Public store publication is a separate decision. Do not share
signing credentials or device-registration links publicly. The production profile
uses the production API and a different app identifier; never use it for the initial
staging pilot. A successful JavaScript export is not a signed installable binary.

## Store-distributed beta profiles

The `testflight` (iOS) and `playtest` (Android) profiles use store distribution with the isolated staging environment and provisional staging application IDs. They are separate from the ad hoc preview APK and the live production profile. See [mobile store beta release gate](../docs/PKR_MOBILE_STORE_BETA_GATE.md) for owner setup, guarded signing preflight, store policy review and physical-device acceptance. No signing or submission is performed by these configuration changes.

## Native approved-device recovery

Native installations retain a server-issued rotating device credential in the same SecureStore record as the access JWT, upgrading older installs after a successful account load. The current Worker issues a 45-day device credential. Only an explicit authentication rejection may remove it; temporary service outages retain credentials. Financial writes are not automatically replayed. Sign-out removes the local credential and attempts server revocation, reporting if it could not be confirmed. Physical-device renewal, account switching, expiry and sign-out tests remain mandatory before distribution.

## Owner-confirmed build direction (13 December 2026)
Use GitHub/local Gradle and Xcode builds. EAS cloud builds and Floot are not required and must not be initiated without new owner approval. The earlier optional EAS steps are not prerequisites for the GitHub Android APK. The existing Expo SDK is part of the native application. Direct Google sign-in is implemented as a guarded native candidate: the existing Worker uses Google identity and device-session endpoints, and the system browser returns a proof-bound short-lived code. Enable PKR_NATIVE_GOOGLE only after isolated D1 migration and actual device tests. Transfer-code recovery is retained for approved phone-only accounts; explicitly link Google after recovering the original membership. See docs/PKR_NATIVE_COMPLETION_20261213.md.

## Clean-room reference presentation migration
The native non-game workspace now uses exact approved web reference dark/light semantic colours, 820/1120/360 responsive breakpoints, reference shell dimensions, Home metric cards and record panels, and responsive Account navigation. Existing controllers, native authentication, device storage, native notifications and business data are retained. A stable nested provider restores the original palette to the complete mounted game/session subtree, including when hidden by internal Games tabs; the visible session shell and offline recovery retain their original presentation. Shared Panel/Action style changes are conditional on the reference palette. The original session JSX, palette values, shared style definitions and all gameplay/offline modules are checked against the protected baseline. This deliberately leaves scheduled/lobby session presentation inside HostWorkspace untouched until it can be safely separated from active play. Native platform fonts, rasterised table art, full per-screen visual parity, new clean-web feature parity and physical device acceptance remain outstanding. No WebView, new dependencies, signing or store submission.

### Native pre-game management desk
Hosting tools now contains a separately scoped pre-game desk (also reachable from scheduled RSVP views). It supports saved date/venue/notes/capacity review, exact approved-member registration/moves and removal of unused assignments, custom arrival/reply choices and the host waitlist. Fresh original account/role/session/roster/RSVP checks, explicit review and server readback are required. Any recorded hand, money, result or closed/live session blocks this desk. The generic session/seat endpoints do not have an atomic scheduled-only precondition, so simultaneous game-start races remain an integration acceptance item; no new server permission or endpoint was introduced. Original native gameplay API and mounted HostWorkspace/LiveWorkspace contents remain protected. Native historical import, complete player administration parity and physical UI acceptance remain outstanding.

### Native historical game review and import
Hosting tools now accepts pasted six-column historical CSV with the existing bounded parser, rejects invalid/duplicate/unbalanced records, supports exact saved-player mapping and read-only comparisons on the same date, and supports club-owner-only official imports through the original preview and idempotent import API. Original time/counts/amounts and unique approved accounts are mandatory. The reviewed server preview and subsequent saved game/history/leaderboard identity are verified; payment history stays unverified and no transfers are created. An uncertain write requires checking the same source, never a blind retry. Native source data is held in the screen session only: persistent reference archive and native file-picker import remain outstanding. All source records and API access are scoped to the original account/club. No gameplay or offline logic changes.

### Native player administration
The native directory supports saved screen names and preset/photo avatars without displaying private contact fields. Profile changes use fresh account and role checks, normalised mobile numbers, version checks, acknowledgement and readback. Host-only membership removal verifies the exact account and resulting roster. Historical links, undo and visibility changes require reviewed source IDs and preserve original game references and financial totals. Native photo selection and physical-device acceptance remain outstanding.

### Persistent native historical reference archive
Historical review can explicitly save validated source sessions to the existing SecureStore adapter with a separate hashed environment/account/club namespace. The already-tested two-bank storage primitive protects complete records during interrupted writes; canonical checks, SHA-256 digest, stale-version protection and readback verify each save. Duplicate source IDs with different data cannot be overwritten. Users can reopen, remove individual references or erase the whole scoped archive. Current online manager access is required before opening or changing it. The archive is retained encrypted on the device across restarts/sign-out until explicit erasure, not synced, not a backup or original CSV file, and never payment evidence. Maximum 50 sessions, 300 rows and 30 KB encoded data. Native photo/file picker still needs a reviewed Expo dependency lock update. No changes to existing offline storage keys or gameplay modules.

### Native picker development integration (28 December 2026)
The exact tested photo/document picker overlay is now active in the normal native workspace. Candidate workflow 52230168897 passed 171 tests, TypeScript, SDK compatibility, configuration and both unsigned platform exports. The lock was reconstructed byte-for-byte from its successful job evidence and checked against SHA-256 2922c7888ad5fc91726a6cfaf53ca6133d4e0140468f36f37ad110789be90fed. Changes are limited to four direct Expo dependencies, one image loader and relocation of the identical existing file-system package. No existing package versions changed. The audit high-severity threshold passed; three moderate findings in the unchanged minimatch/Expo fingerprint dependency path remain. No forced Expo downgrade was applied. The review manifest explicitly records development verification only: independent release review and physical-device permission acceptance are still outstanding. Store signing preflight fails closed while that status remains. The original native gameplay, offline code, transport and dependency-integrity checks remain unchanged. The promoted app must pass regular native and web workflows before staging acceptance.

### Approved artwork alignment
The approved HTML's wordmark and nine-seat table SVGs are canonical files in `frontend-clean/public`. Native asset preparation uses those exact vectors and the reference green hero gradient to generate new PNGs for non-game presentation. Native source checks compare the SVG hashes; generated PNG signatures/dimensions are checked after postinstall. The original game art and its generator remain in place. The web app uses its existing local Inter WOFF2. Native system text metrics are aligned where possible; exact Inter font loading is still a separate candidate and physical device acceptance is outstanding.

### Exact native Inter typography integrated
The tested reference font runtime and exact successor dependency lock from run 52232678320 are active. Only the already installed Expo font package 58.0.12 moved to a direct dependency; no existing dependency version changed. The 11 native font faces are deterministically generated from the same committed Inter WOFF2, with glyph coverage, licence metadata and output SHA-256 checked against the downloaded successful candidate manifest. The build now requires Python 3.10+ with venv and access to pinned build-only FontTools 4.63.0 and Brotli 1.2.0 wheels on first preparation. `npm ci`/`npm run brand:prepare` prepare them; validated assets are reused locally. No runtime font download. Reference font styles apply only in the non-game reference palette and shell after successful load. Original gameplay fonts and explicit font-family overrides remain untouched; native inline text, platform text metrics, real device font loading and full visual acceptance remain outstanding. Independent dependency review and store-signing gates remain unchanged; three existing moderate audit findings remain.

### 29 December native dependency security remediation
The exact artifact from successful isolated candidate run 52424351140 was downloaded and checked against its archive SHA-256 and lock Git blob. Only the node-forge package record changed (1.4.5 to 1.5.0, within both existing ^1.4.0 dependency ranges). Expo, all direct dependencies, original gameplay and reviewed font assets are unchanged. Candidate verification passed 178 baseline tests, SDK/typecheck, the unchanged high-severity npm audit threshold (zero high/critical; three moderate minimatch-related findings remain) and both unsigned bundle exports. The original independent dependency review, device acceptance and store-signing hold remain. The active reviewed lock now uses the exact tested bytes; normal native and protected staging checks must pass again. No release approval or production publication implied.

### Native club-experience parity candidate — 29 December 2026
Reference-only optional Home, Results, Payments and Account tools provide native cross-club schedule and personal recorded balance summaries, consent-based shared expense proposals and responses, monthly/yearly personal record reports and reviewed CSV-text sharing, schedule-only companion display, and privacy-safe support diagnostics. Existing native date polls and seasons remain. All data is rechecked against current account and exact membership; writes use the existing role-checked endpoints without automatic retry, followed by saved readback. No new dependency, signed build, backend change, direct funds movement or active gameplay alteration. CSV text uses the operating-system share sheet (not a file download). Native tests and bundle builds required; physical iOS/Android acceptance and full feature parity remain open. Separate branch on top of #250; do not race protected staging release #249.

### Unified native cross-club balance projection
Consolidates overlapping #251 and #252 into the existing NativeClubExperience entry points, without an additional competing dashboard. Personal outstanding payables, receivables and amounts awaiting receipt are separately derived using the original saved-transfer projection. Membership and session are verified before/after reads; history and ledger coverage, identity links, and safe integer totals are mandatory. Incomplete or uncertain data suppresses combined balances. A per-club shortcut opens the original personal payment view; no financial writes or new routes. Existing native gameplay/palette/transport boundary, audit and both unsigned bundles must pass. No deployment or approval bypass.

### Club coordination staging candidate
Private host/co-host announcements and personal per-session meal choices, with manager aggregate counts only. Disabled until the isolated staging feature flag is explicitly enabled after additive D1 migration and protected API review. No order, RSVP, payment, automatic push, medical/allergy data or gameplay changes. Production activation and signed store builds are not included.
