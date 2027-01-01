# PKR cumulative production-readiness handover — 2 January 2027 (Brisbane)
Scope: cumulative Batch 6 development PR #335, based on corrected Batch 5 #334 and Batch 4 #332. **HOLD publication and commercial activation.** The owner asked to get the candidate ready, not to bypass the existing separately approved deployment. The production source/target and exact head must be rechecked before any approval. No live data, secret, feature flag, provider configuration or store record was changed in this work.

## Development and production gate matrix
| Register position | Evidence / next acceptance |
| --- | --- |
| 163–165 A02–A04 | Dedicated saved-entitlement checks and lifetime/original-account recovery implemented; genuine provider sandbox and portal return remain open. |
| 166 A06 | Staging-only tracked renewal inventory foundation; full already-issued access-token fencing, client inventory/removal and real other-device acceptance not complete. Keep flag disabled. |
| 167–169 A10–A12 | Guarded account switch, support summary and version status implemented; exact browser and device checks required. |
| 170–171 A13–A14 | Synthetic signed billing lifecycle and disposable retention rehearsal; actual provider events, approved retention/deletion, session revocation not accepted. |
| 172–174 T04–T06 | Shared exact-build V5 artefact and dependency-aware scope implemented; verify producer, all five consumers, independent production rehearsal and actual runner minutes. |
| 175–177 T08–T10 | Redacted request and cron observations; private log report tool distinguishes absent/failed/incomplete/ambiguous/no-eligible runs, records median/p95/known bytes and error samples. Unknown counts remain unknown. Hosted log export, alert routing, agreed performance thresholds and isolated load test open. |
| 178 T12 | Existing private export, independent restore and M0 original-row comparison gates retained. New exact migration contract includes the four later files (notification, payment metadata, reminder observations and device registry); original schema, every prior row and lifetime grants preserved; already-installed exact objects accepted, partial objects refused. No production backup or remote rehearsal run by PR. Require recent actual backup, owner, bookmark, restore duration and verified recovery point. |
| 179 T13 | Legacy Next routes remain in active gameplay, OAuth/account handoff, installed app update and protected release tooling; no deletion justified without route/dependency proof. Review current and legacy link inventory before removing any code. |
| 180 T14 | Existing isolated web/native/Worker journey suites retained; require exact-head two clean host/cohost/member/guest runs and reconciled final balances, not screenshots alone. |
| 181 T15 | Reuse existing release-audit, exact-source, M0 and protected publish checks. Before/after read-only authorised sign-in, scope and ledger readback remain mandatory. No production publish proof yet. |
| 182 M13 | Official Apple guidelines 5.3 and Google Play real-money policy checked 2 January 2027. Record-only architecture does not establish eligibility; monetary game participation/record management presents a material policy risk. Apple classification/legal territory decision and Google classification remain HOLD. |
| 183 M12 | Existing native store preflight, listing, signing/version/privacy and reviewer templates retained. No signed public distribution authorised; private APK/unsigned bundle do not prove store acceptance. |
| 184–186 C01–C03 | Genuine isolated first-customer journey, provider sandbox and private lifetime before/after reconciliation remain pending. Synthetic tests are supporting evidence only. |
| 187–190 C04–C07 | Actual notification receipt, exact-cent settlement/roles, multi-club recovery, physical iPhone/Android/iPad/tablet evidence remain open. |
| 191–194 C08–C11 | Actual backup/recovery, privacy/deletion, assigned support owner and incident/monitor alert acceptance remain open. |
| 195–196 C12–C13 | Both store classifications, signed source-matched build, actual reviewer evidence and submission decision pending. |
| 197–199 C14–C16 | Owner-agreed load targets, actual isolated load and independent acceptance; separate dated owner decisions for existing-account web rollout, paid web acquisition, iOS and Android. All presently held. |

## Deployment sequence (not executed)
1. Freeze exact cumulative application SHA/tree and reconcile all 199 original register items; keep incomplete gates open. Resolve every required workflow and browser defect, including prior Batch 5 failures. Review actual build and independent acceptance, no skipped publication counted as live.
2. Prepare the exact isolated staging API and frontend through the existing protected Cloudflare release path. Back up and rehearse the schema in a private restored copy first; preserve original accounts, payments, membership, games and entitlement rows. Do not use a frontend-only release for this Worker change. Verify accepted staging health, exact application tree, signed-in host/cohost/member/guest and physical devices. Keep paid acquisition, tracked-device registry and public store distribution held.
3. Obtain genuine independent/owner evidence under existing docs/PKR_LAUNCH_EVIDENCE.template.json and check-launch-readiness.py. No filled approvals in Git. Do not reuse the one-time historic hosting migration exception or an old frontend-only request. Verify current Cloudflare routing and protected full release workflow is appropriate for the existing live installation.
4. Only after separately authorised publication, capture fresh private M0 original-record state and backup/bookmark, run the existing exact-commit production extension schema/host features gates and protected full Worker/frontend release, with maintenance window and previous compatible code artefacts. Never enable a feature merely because its table exists.
5. Verify served exact Worker/frontend build, actual existing-account sign-in, authorised club/game records, lifetime/paid-through entitlement, ledger aggregates and notification/queue health. Stop further activation on identity mismatch, missing schema, unexpected financial variance, revoked access regression, stale artefact, repeated errors or lost pending records. Roll back only reviewed compatible code, never overwrite live DB or reverse payments.
6. Separate commercial launch approval: genuine Stripe sandbox, legal/merchant/consumer/privacy review and operating support. Store distribution requires its own decision. No new paid checkout by default.

## Operations rehearsal
Use private already-redacted logs (one PKR_OPERATION_V1/PKR_JOB_V1 JSON record per line, no provider metadata):
    python3 worker/scripts/batch6-ops-report.py --records /private/redacted.jsonl --release <exact deployed SHA>
The report is scoped to that release and production-labelled observations only. Last cron state and latency statistics are evidence from the supplied export, not automatic service health or complete monitoring. Empty, missing and failed jobs remain distinct; null is unknown. Review current-minute/hour delay, unresolved dispatch reservations, native receipt errors and read latency; approve thresholds, log retention/access, alert channel and escalation before relying on the report. No automatic notifications or paid service configured.

## Policy references reviewed 2 January 2027
- https://developer.apple.com/app-store/review/guidelines/ — 5.3, real-money gaming and legal/territory requirements.
- https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion/ — genuine deletion, necessary legal retention and transparent completion.
- https://support.google.com/googleplay/android-developer/answer/9877032 — gambling and other real-money game facilitation restrictions.
- https://support.google.com/googleplay/android-developer/answer/13327111 — account/data deletion paths and disclosures.
These are policy risk findings, not legal advice or approval. No store submission.

The original master Excel workbook has not been changed. This is an ID-keyed engineering handover, not final 199-item acceptance.

## Cumulative live-schema reconciliation (2 January 2027)
Read-only Cloudflare schema inventory confirms the four Batches 1–2 tables exist in both stage and production. Neither environment has the Batch 4 member lifecycle schema or Batch 6 approved-device registry. The production rehearsal must include BOTH missing additive migration files, seeded membership policy disabled, no fabricated membership events, and an empty device registry. Existing row digests and any already-installed policy state must be preserved. Updated exact schema contracts and disposable tests; no live migration executed. Stage may activate the membership policy only after exact protected pair verification; device renewal flag remains held. Prior staging frontend 7c94085 and API 58e0480 differ; production frontend 204e812 and API 2825681 differ, as expected after separate frontend-only releases. Verify those baselines again at publication.
