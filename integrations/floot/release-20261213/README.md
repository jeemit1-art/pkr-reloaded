# PKR Floot release plan — 13 December 2026

The owner requests Floot as the primary delivery platform, free-plan only, with all development prepared outside Floot and a published web app today. Stop starting additional Expo builds. Native App Store and TestFlight distribution still need an active paid Apple Developer Program membership; an installed web app does not. Do not buy credits, upgrade plans, use native builds or publish an inaccurate/insecure release.

## Before any metered action

Use GitHub as the durable source of patches, source snapshots and tests. This directory has a **single combined entry-release manifest** derived from the previously prepared schema-cycle repair and direct-Google work. It has not been applied or typechecked against the current full Floot tree. Advanced host changes are a separate candidate because they depend on actual reviewed native Worker routes (PR 166), including atomic saved-game close and pot review. Do not enable a feature flag just to make an unfinished control appear.

Capture the actual current Floot source in one grouped read_files request when the daily allowance resets, including all entry manifest replacement targets, existing affected component styles, and helper/spec files needed for review. Preserve it in GitHub without credentials, private user data, or environment secrets. Verify full line counts and a single source version, then run prepare-release.mjs locally against the snapshot; every anchor must match uniquely. Update the manifest locally to reconcile differences instead of repeatedly reading/editing Floot. Run node --test prepare-release.test.mjs. Where a full source snapshot and dependencies are available, run real TypeScript/logic tests locally too; the preparation test is NOT proof the app works.

## Budget for the next 100-action period

| Stage | Maximum target |
| --- | ---: |
| Initial grouped source read and metadata | 3 |
| Apply crash repair + Google entry as one reviewed atomic patch | 2 |
| Combined typecheck and regression suite | 4 |
| Actual preview, responsive checks | 4 |
| One consolidated correction batch and repeat essential checks | 5 |
| First publish/release and verification | 3 |
| Feature-parity follow-up batches | 19 |
| **Hard planned maximum** | **40** |
| **Reserve** | **60** |

Read-only publish-status polling and preview URL discovery were explicitly unmetered by Floot. Do not count on other calls being free. Track each metered action; no repeated calls just to report progress. Re-evaluate the budget before any additional batch. If tests fail, preserve diagnostics and repair locally rather than weakening validation.

## Publication gates

1. Repair the actual preview runtime import failure, not just TypeScript compilation. Run real browser entry and new import-regression spec. No staging or live secrets solicited in dev preview.
2. The owner chooses the free Floot subdomain in the first-publish form. The exact resulting published address is needed to configure the original PKR Worker OAuth bridge. PR 169 passed 450 Worker tests and offline schema rehearsal but is not merged/deployed; stage its additive schema and verify authenticated Google flow, then deploy the exact-origin-gated Worker safely. Do not bypass the existing login, permissions or phone-member linking safeguards. The original website and player records remain intact. Do not claim direct Google is active if its server activation is not confirmed.
3. Verify the actual published app with a real authorised host and player account, original user IDs, roles, club records, secure persistent session, sign-out, expired sessions, and account conflicts. If a signed-in acceptance cannot be completed without the owner, state the exact gate.
4. Reuse the original backend, no separate membership DB and no duplicate profiles. Retain the existing PKR design. Restore each missing function against its canonical endpoint and permissions; only enable live writes after revision/idempotency, stale-view and financial-record checks. No actual payment processing or test mutations of historical records. Do not mark full parity as complete before acceptance.
5. The published web app can be added to the iPhone or Android home screen. Do not consume a native build to test an incomplete release. Public native app stores require their own accounts, policy review and signing.

## Decisions and current blockers

Floot free-plan quota is still exhausted before the 04:00 UTC / 14:00 Brisbane reset. The full current source cannot be re-read yet. The initial entry release is a prepared patch; the complete app is not built locally yet. No new production deployment or Floot publication is made by these repository files. The first publish needs the owner action and authenticated end-to-end acceptance. The current Floot app remains unpublished. The actual iOS native release cannot be promised without Apple membership.
