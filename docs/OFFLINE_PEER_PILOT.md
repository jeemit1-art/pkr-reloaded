# Native offline guest and peer checkpoint pilot

This is an opt-in cash guest boundary and explicit same-host hand journal handover, not automatic multi-host replication. No payments are executed. Existing accounts are not silently matched by name. The guest capability requires PKR_OFFLINE_GUESTS_V1 plus the existing verified stack, revision, actor audit, historical import and settlement gates. Do not enable against an unmigrated database.

Both devices must prepare the same game under the same authenticated host while online. Reserve the receiver as standby, obtain its private Wi-Fi IPv4 address, and share its one-time pairing code privately. On standby, listen. On source, enter its address and pairing code, then transfer. AES-GCM encrypts the complete hand journal; a bounded local TCP frame uses port 39427, with no internet relay. A source is durably fenced before transmission and cannot edit or reconcile that queue. Failed delivery can be retried only to the original standby. Import requires exact original game/owner/hand evidence and a reserved, empty standby queue; different evidence fails closed. No automatic takeover of an unsent or divergent checkpoint. The original lease is not renewed. A receiver must reconnect to reconcile against the server's authoritative ledger. The transfer covers hand journals, not independent cash or tournament clock drafts. Physical Android/iOS/tablet, local-network permissions, hotspot isolation, native packaging, process interruption and lost-source cases must be verified before production activation.

Do not treat a passed unit test or a transmitted TCP frame as physical acceptance or confirmation of durable receipt. Do not merge/deploy the feature until exact-head checks and the private pilot pass.


## Continuous backup and initial tournament registration (next pilot)
- Pair one same-host primary and standby, with both private IPv4 addresses and the in-person one-time key. Start the foreground live listener before enabling the primary.
- A checkpoint is first persisted locally, then sent encrypted. The standby validates the original prepared identity, sequence and previous completed hands, commits the journal to its encrypted cache, and returns an encrypted acknowledgement containing the exact frame digest. The primary stores the acknowledgement; recording pauses on missing acknowledgement until the same sequence is retried. Duplicate exact frames are harmless; stale, skipped or divergent frames fail closed.
- No automatic failover under network partition. An emergency takeover is permitted only from an already stored checkpoint after the operator physically disables the previous device and checks the actual table. A planned transfer fences the source before sending a release. The retired journal remains as evidence. Do not reuse it to record or reconcile.
- Replication is foreground-only, same host account, two prepared devices, one hand journal; independent cash-seat/clock drafts, offline device discovery and multiple standby devices are not covered. An interrupted or never-sent record cannot be reconstructed from the standby. Cloud reconciliation is disabled while paired; take over or perform planned transfer first.
- Initial tournament guest entries are limited to a running, first-level tournament before its first hand, with no additional entries or eliminations. The configured starting chips and entry fee must match, every initial stack is counted, and the Worker credits total chips and inserts guest/directory/hand/opening records in one audited transaction. New identities are not silently matched to existing accounts. Late registration is not enabled. No payment is collected.

## Exact-head release acceptance checklist
| Gate | Required evidence |
| --- | --- |
| Worker and native | TypeScript, tests, dependency gates and both bundles on exact commit |
| D1 | Disposable migration rehearsal and guest SQL atomic rollback; compare restored staging schema and verify revision/actor/stack triggers |
| Native Android | Signed private staging APK, install on phone and tablet; verify local module is linked |
| Native iOS | Signed staging build on iPhone and iPad; verify local-network prompt and listener |
| Cross-platform | iOS-to-Android and Android-to-iOS checkpoints; duplicate frame, interrupted send, lost ack, wrong key/game, occupied seat, stale source |
| Recovery | Power off primary after acknowledgement; stop standby listener and confirm physical table before taking over; test unsent action and old source attempting resume |
| Tournament | Register a fictional free and paid initial guest; reconcile chip total, fee and hand history; reject late and duplicate registration |
| Production | Confirm staging acceptance and backup/schema checks, merge reviewed head, dispatch guarded production Worker release without legacy reconciliation, enable guest capability only after verified schema and exact-head device acceptance |
Do not claim physical testing from a unit test, emulator, TCP acknowledgement or successful APK compilation. No new schema is needed solely for initial guest registration; existing actor, stack, settlement and revision migrations are mandatory before activation.


## Release recovery and transaction rehearsal
A received planned release remains a durable, read-only receipt. The receiver can restart its listener and acknowledge the exact same release sequence again if an acknowledgement was lost. A different or later sequence is rejected. The host explicitly confirms resume on the receiver after stopping its listener. The old primary remains fenced even if the acknowledgement never returns; never erase its journal to bypass the fence. A restarted listener uses the persisted paired address rather than requiring the operator to remember it.

CI executes the real guest-credit, player, directory, hand-start, opening and count-audit SQL in disposable SQLite with the shipped schema and migrations. It verifies both zero-fee and paid entries, revision creation, actor attribution, duplicate requests, case-insensitive conflicts, occupied seats, changed fee, late level and rollback even when the final hand roster is invalid. This is a transaction rehearsal, not a remote migration or proof of device acceptance.

## Reviewed late entry
Late registration is now available at the boundary following a locally completed verified hand during the first playing level, only before any recorded elimination or additional entry. The host must expressly confirm that this tournament permits the late entry. The initial entry fee and starting chips remain unchanged; the original closing stacks, identity, stage and result are checked by the Worker. Zero-fee tournaments are supported. Registration closes permanently for the journal after a level change, elimination or additional entry; a new tournament policy for later levels or post-elimination entries would require separate approved rules. No payment is executed.

## Multi-device checkpoint fan-out
One source can pair with one recovery standby plus up to three additional read-only observers (five devices total). Each uses a distinct key and private address, saves its own checkpoint and acknowledges the exact frame. The primary pauses when any configured peer has not acknowledged. Observers cannot promote or accept a release. Planned handover goes only to the designated recovery standby. No automatic split-brain election; physically disable the old primary before emergency takeover. Observers must be re-paired for a new recording session after transfer.

A host can set the late registration cutoff before starting the tournament, from zero (no late entry) to an existing playing stage. The saved cutoff and actual playing stage are rechecked in the Worker transaction. Registration remains closed after any elimination or additional entry. The feature requires the additive registration policy migration and enabled policy flag.

## Shared independent cash and clock observations
The paired journal's newest encrypted shard carries the original cash-seat revision snapshot plus independent draft changes, or the original tournament clock evidence plus the live pause/resume/advance observation. On the primary, independent editors are write-locked while that journal owns the table; changes made in the shared panel advance the same acknowledged sequence. A draft overlapping a cash boundary is refused rather than replayed twice. The standby and observers receive the entire shared record, and only the recording device can modify it. After a planned transfer or explicit emergency takeover, restore the shared records to the existing local editors with read-back and conflict checks before reviewing the hand queue. No financial/clock server replay is automatic. The shared journal remains durable if restoration is interrupted. A restored clock whose server evidence changed still requires the existing manual reconciliation.
