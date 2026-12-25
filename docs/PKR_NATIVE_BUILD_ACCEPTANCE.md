# CL08 — private native build and device acceptance

Status: source candidate only. No physical device, store, or commercial acceptance asserted. PR #166 / tracker #170.

## Reviewed npm lock
- Recovered the exact dependency lock from successful native CI run 51714615086, candidate bba92d288eaa0688b94f9a5eef46b7c82f056749, artifact 17820776252. The archive and extracted lock were independently SHA-256 checked; root dependency groups match native/package.json and 510 registry packages have integrity metadata. npm install and compilation were performed in the preceding CI run, not rerun locally here.
- Exact archive digest: 4194575b741c6f29c9f13f58ab7e51eb0a31466d8bbecb05ee28f0321f094cb1.
- Exact lock digest: 76c4d977687af2b76d152471642bad745d2b4b13e166dbd37aba52d97b23515d. Git blob: 4ec5adf19204a7fe194807a35a04d0f1dd8fc31e.
- CI must restore these bytes using a read-only artifact token or use the matching committed lock; it must not silently regenerate dependencies. Artifact expires 8 January 2027 UTC. Commit the extracted reviewed package-lock.json permanently at native/package-lock.json before expiry and before store signing. The lock is not currently committed; the artifact bootstrap is transitional. Do not re-resolve on expiry. Store preflight requires the actual tracked matching lock. A future dependency change needs a newly reviewed lock and explicit updated manifest, not a changed hash to bypass validation.
- This pins npm resolution only; native CocoaPods, Gradle, Xcode, runner images, and signatures require independent repeat-build review. Do not describe native binaries as bit-for-bit reproducible.

## Private builds
- Standard Linux native check: fictional record tests, reviewed lock, npm ci, Expo check, TypeScript, npm audit, isolated public configuration and both unsigned JS exports; retain build evidence and lock.
- Android private staging APK: build actual native binary, validate staging application ID, disposable signature and certificate, version and hash. Install only from exact reviewed CI artifact. This is not Play signing. Previously signed pilot may need uninstall before installing a differently signed APK; export/reconcile any offline drafts first. No production player data.
- iOS simulator: optional explicitly approved macOS workflow dispatch with build_ios_simulator=true. This uses the existing GitHub workflow, not a mandatory Expo cloud build account. Compiles actual unsigned staging simulator .app, records bundle identity, architecture, version and hash; no TestFlight or real iPhone installation. Do not dispatch without owner approval for potential runner costs. Actual simulator compilation remains unverified until run.
- Evidence records both actual CI checkout SHA (PR merge SHA when applicable) and release candidate SHA, run/attempt, isolated API/application ID and lock hash. A successful build is not runtime or device acceptance.

## Physical-device acceptance record
For each scenario capture candidate SHA, artifact/run ID and SHA-256, device model and OS, tester/date, approved fictional account/room, expected and actual results, non-sensitive screenshot or log reference, status (PASS/FAIL/BLOCKED), and defect/retest reference. No fabricated pass. Retain evidence privately.

| Scenario | Required acceptance |
| --- | --- |
| Install and update | Android phone/tablet staging APK; iOS simulator separately; signed iPhone/iPad builds only after platform and signing clearance. Verify identity, version, safe recovery of drafts during update. |
| Sign-in and isolation | First login, existing member recovery, native Google/transfer code, cancellation, expired session, refresh, sign-out, account switching; verify no cross-account records or stale membership. |
| Host/player access | Host, cohost, invited player, existing lifetime, free first game, failed-renewal state; no local unlock, no new payment links. |
| Connectivity | Airplane mode, reconnect, Wi-Fi/mobile transition, process kill/relaunch; distinguish unverified status from false zero values; preserve unresolved local records. |
| Offline game recovery | Test the existing documented offline limits; cash/clock/hand journal exact readback, multi-device conflicts and failed primary-device handover; unsupported scenarios are recorded as gaps, not passed. |
| Game and financial integrity | Synthetic cash and tournament games, duplicate requests, stale revisions, role restrictions, exact-cent reconciliation and finalisation; no actual money movement. |
| Device layout | iPhone/iPad and Android phone/tablet: light/dark, large text, safe areas, keyboard, landscape, contrast, accessibility and relaunch. |
| Notification and privacy | Permission handling, local/remote delivery only where configured, revoke/sign-out, privacy and account-deletion request; actual deletion operations separate. |
| Cross-platform parity | Web and native see same server-authoritative room, saved game records and membership; observe conflict recovery and never claim direct disconnected transport without evidence. |

CL08 remains open until latest exact-head CI, stable dependency lock, actual native install/device acceptance and approved staging deployment. No production migration, signing, paid service, real payment or store submission authorised by this batch.
