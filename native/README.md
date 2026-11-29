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

## Power Play native appearance (0.4.0)

Native uses the final approved PKR Power Play slate, midnight ink, citron and paper
palette from the current web release, not the earlier navy/grey companion styling.
Dark is the default; Appearance in the header provides Dark, Light and Follow device.
The setting is local, never alters an account or record, and does not remount the app.
The official full compact wordmark variants and icon masters are exact copies of the
web assets; npm postinstall produces crisp local PNGs from those masters, with no
remote image dependency. Red is reserved for losses, payables and genuine warnings;
blue/coral are retained in the original logo. Existing game and permission logic is unchanged.

For Windows browser testing on Appetize use the Android staging APK, or the iPhone
simulator workflow artifact PKR-iPhone-Appetize. Extract the outer artifact and upload
PKR-Test-iPhone-Simulator.zip to Appetize. This ARM64 simulator app is not a signed
physical-device IPA and requires no paid Apple membership. The workflow also launches
an actual simulator and retains a launch screenshot. Use approved staging accounts only.
Appetize must load the new binary; changing the website does not update native styling.
