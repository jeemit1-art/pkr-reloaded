# PKR mobile store beta release gate

This checklist is for engineering, owner and reviewer sign-off. It does not represent store approval.

## Environment separation

- The first Apple TestFlight and Google Play internal releases use the staging Worker and the separate provisional `app.mypkr.mobile.staging` identifier. Create separate test app records if using store distribution. Use fictional test accounts/rooms, not production player histories.
- The production profile uses the live Worker and `app.mypkr.mobile`. Reserve the identifiers in the owner's accounts before signing. A production build or upload is not permission to publish.
- Preview remains ad hoc iOS / private Android APK. Do not use a disposable APK certificate for Google Play signing.
- Do not enable live native push before device testing and APNs/FCM credentials are verified.
- Store beta review is not an exemption from Apple/Google real-money gaming and companion-app rules. Describe actual buy-in, payout and settlement-record features accurately. No bets or funds are transferred by PKR; assess the actual features and local legal eligibility before any store submission, including external beta. Do not disguise monetary features or use a remote feature switch to evade review.

## CL07 — native billing classification gate

The currently implemented native membership screen is read-only and uses signed-in server account status. Do not start native purchases, show web checkout links, or claim purchase restoration. Before any store-signed profile, record the actual platform determination and exact reviewed source under docs/PKR_NATIVE_SUBSCRIPTION_ARCHITECTURE.md. A private non-store staging APK and unsigned bundles remain available for internal engineering acceptance. The preflight cannot itself verify the authenticity of operator evidence. Review existing browser navigation rather than assuming the absence of a purchase button establishes compliance.

## Owner action needed before first signed beta

1. Active Apple Developer Program membership for TestFlight and/or verified Google Play Console account for Android.
2. Owner-controlled Expo/EAS project; reserve bundle/package IDs and link it using `eas init`. Set `EXPO_PUBLIC_EAS_PROJECT_ID` in the applicable EAS build environment. Never commit private signing credentials or share passwords in chat.
3. Verify the committed native/package-lock.json against the reviewed manifest and latest exact-head CI. The store signing preflight rejects missing or inconsistent locks.
4. Confirm tester contact/feedback address, approved test users, reviewer access path and demo records. TestFlight external groups need Apple's initial beta review. New eligible personal Play developer accounts need a closed test before production access.

## Build commands (run only after prerequisites)

From native/ with the owner account authenticated and EAS CLI installed:

- `PKR_NATIVE_BUILD_PLATFORM=ios npm run release:check -- testflight`; `eas build --platform ios --profile testflight`; after inspecting the signed staging build, `eas submit --platform ios --profile testflight`.
- `PKR_NATIVE_BUILD_PLATFORM=android npm run release:check -- playtest`; `eas build --platform android --profile playtest`. Upload the signed staging AAB to the staging Play app internal testing track. Do not select production.
- `PKR_NATIVE_BUILD_PLATFORM=ios npm run release:check -- production` (or `android` for Play) and production builds only after staging acceptance, legal/policy clearance, privacy/account deletion, store metadata and approved production signing. Store submission/publication requires a separate owner decision.

## Acceptance matrix (not yet signed off)

| Area | Required physical-device evidence |
| --- | --- |
| Authentication | New member invitation and approval, transfer-code sign-in, reconnect, sign-out, cross-account isolation, expired versus temporarily unavailable session |
| Game management | Scheduling, RSVP, seat changes, live refresh, two-device simultaneous edits, rejected stale changes |
| Financial records | Source records reconcile, failed updates never imply payment, duplicate requests cannot duplicate financial events, settled records stay immutable |
| Connectivity | Airplane mode, Wi-Fi/mobile switching, request deadline, 429/5xx and malformed API response, recovery without losing credentials or showing false zero balances |
| Notifications | Permission, registration, foreground/background/locked-device notification display, deep link, opt-out, expiry/revocation |
| Device/UI | iPhone, iPad, Android phone/tablet where supported, accessibility text size, contrast, safe areas, keyboard, screen rotation behaviour, crash/relaunch |
| Store review | Demo sign-in, verified privacy disclosures and deletion process, gambling/companion policy classification, payment/subscription review, age rating, screenshots, approved icon, support URL, encryption/export answers |

Record test build ID, commit, tester/device/OS, date, expected versus actual and defects. No public release until failed/blocked mandatory checks are resolved.

## CL08 private-build evidence
See docs/PKR_NATIVE_BUILD_ACCEPTANCE.md. Reviewed lock bytes are permanently tracked; the historical artifact is recovery evidence only. Optional unsigned simulator workflow requires explicit cost approval and is not an iPhone-installable build. No device acceptance implied.

## CL09 review materials
Use `docs/PKR_STORE_SUBMISSION.md` and `native/store/` for candidate listing text, privacy inventory, reviewer procedure and private evidence template. Local validation is not approval, signing, submission or publication. No web marketing screenshot may be substituted for a native capture. Complete the separate per-store review and actual deletion operations before submission.
