# Batch 5: reliability evidence and physical acceptance protocol
Owner instructed development-only continuation; deployment remains deferred. These checks apply cumulatively to PR #334 and do not modify live gameplay or approve a release.

## Automated GP evidence map
The new native test file exercises shipped implementation, not an alternative simulation of its accounting rules. Its in-memory storage adapter and simulated times are not SecureStore, a LAN transfer, OS suspension, provider receipt or real device evidence. Latest test run must pass before marking automated coverage verified.

| ID | Automated evidence (existing and new) | Physical / hosted evidence still required |
| --- | --- | --- |
| GP01 | batch5-session-reliability: 36 cash and 36 tournament hands, three simulated hours per format, unique IDs, conserved chips, restart snapshots; offline-clock break and pause | Extended actual session, memory and timing on device, real level transitions and closing records |
| GP02 | Durable checkpoint write interruption, replay after lost acknowledgement and explicit last-shared versus source-only action counts | Shut down actual primary before and after acknowledgement |
| GP03 | Mid-hand saved stack, board and action snapshot; existing offline-hand prefix and accounting tests | Close/relaunch at several stages and compare actual next actor/pot |
| GP04 | Worker tests/offline-sync.test.ts actual inline queue, failed replay and recovery; native journal tests | Real network disconnection/reconnect, reconcile server and device exactly once |
| GP05 | Existing peer-hand-transfer and offline-hand-lifecycle tests for cash/initial/late tournament entry, precise chip/fee and roster; Worker guest SQL fixture | Fictional same-name registration and reconnect across actual devices |
| GP06 | New both-order native absolute cash conflict tests; Worker hand-result-concurrency and offline-sync tests | Two actual conflicting clients; retain both evidence records, reconcile only reviewed result |
| GP07 | New recovered acknowledged snapshot and unsent gap; existing planned transfer and detach tests | Physically disable old source before emergency promotion, then safe return. No automatic split-brain claim |
| GP08 | Three independent cache instances and separately acknowledged frames; compare exact ordered hand evidence | Actual primary, recovery standby and read-only observer across iOS/Android/tablet with interrupted connectivity |
| GP09 | New independent clock and cash projection; existing offline-clock and shared clock tests | Compare actual cash and tournament clocks through break, pause, background/reconnect |
| GP10 | Native exact cents, revision rejection, existing Worker idempotency/concurrency and inline queue tests | Interrupt real acknowledgement; verify one original operation effect on isolated staging |
| GP11 | Native exact cent projection, duplicate draft rejection and existing reviewed-cash-close/settlement tests | Full isolated game reconciliation, exact independent players, buy-ins, cashouts, net, transfers and server revisions |
| GP12 | Restart, interruption and clock fixtures | Actual calls, locks and background suspension around a pending action and stage transition |

## Evidence journal — complete only when performed
For each run record: exact candidate SHA, stage and database identity, test ID, reviewer, date/time/timezone, physical model, OS/build, browser/installed/native, initial account and authorised club (fixture IDs only), primary/standby/observer roles, before records/revisions and queue counts, action sequence, checkpoint acknowledgement time, last durably shared action, source-only actions, post records/revisions/queue counts, screenshots or log references, expected versus observed, PASS/FAIL/BLOCKED and defect link. Keep private records and actual push credentials out of Git and logs. Never treat provider queue acceptance or a synthetic fixture as physical receipt.

## Device sequence (no deployment requested)
1. Obtain explicitly authorised isolated staging release and fictional test accounts; record exact APK/iOS build and PWA source. Do not use real balances.
2. iPhone and Android phone: initial install and upgrade, same-account restoration, invite from WhatsApp/Safari/Chrome, expired/repeated links, foreground/background/locked/closed delivery with user receipt, two-club registration and mute/leave/sign-out. Record OS permissions allow/deny/limited/revoked; provider acceptance is not receipt.
3. iPhone, Android, iPad and Android tablet: payment/profile/schedule/invitation forms in portrait/landscape and split-view where supported, keyboard visible, confirm and cancel reachable; system Back and orientation preserve safe draft/record state. Capture actual OS/version.
4. Run GP01–12 in sequence using independent fictional opening balances, known stack counts, timestamped observations and exact operation IDs. Include independent observer acknowledgements and durable checkpoints. Do not take over if original host is not physically disabled or the saved backup is absent. A missing/untransmitted action is an unresolved gap, not recovered history.
5. Compare closing records to independent cent ledger; withhold completion if any local queue, action identity, source-only gap, result or revision is unresolved. Save dated device evidence and independent reviewer decision. Keep M10 independent exact dependency/picker review and all prior Batch 4 acceptance gates open until actual evidence.

No actual testing on hardware, hosted migration, message sends or production release is asserted by this protocol.
