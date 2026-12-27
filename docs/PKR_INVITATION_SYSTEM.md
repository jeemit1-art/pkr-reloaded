# Unified club and game invitations — staged development

One workstream; no live deployment or data mutation. Existing gameplay, financial and access policies remain in place.

## Permission and lifecycle model
- Host-only issuance and approval; explicit club, game-only or club-and-game scope. Personal account links bind the exact account. Personal email links require a matching signed-in email and host approval. Phone links and bounded group links require human approval; a phone number or WhatsApp delivery is not identity verification.
- Opaque 256-bit derived tokens; store only lookup hashes, encrypted phone details and scoped lookup values. Retry the same creation request safely. Separate invitation, approval, membership, RSVP, seat and sharing status. Revoke or replace unused links separately from accepted access.
- Game-only guests can read only their own invited game, RSVP, waitlist and recorded result/transfers. No general club role. Hosts independently reconcile legacy name-only RSVP rows. A known phone-only account can recover via host-verified approval and a device-bound completion; Google accounts cannot bypass Google authentication with phone recovery.
- Account-linked RSVP and single waitlist. Capacity includes confirmed unassigned players; transactional constraints protect reservations and seating. No financial mutation from invitation routes. Waitlist offers are availability notices, not held seats.
- WhatsApp, email and system sharing are manual; a share action is not a delivery receipt. Local QR rendering, no remote script. Group links expire. No WhatsApp API, bulk delivery provider or automated reminders activated.
- Web and native host/recipient/inbox/game screens use the same API. Native custom scheme or manual paste; browser fallback without install. Universal links/App Links and actual signed-device acceptance need release identity and signing metadata. Phone recovery relies on host recognition, not SMS OTP.

## Release gates
1. Pass isolated migration, API, existing Worker regressions, browser tests and both native bundle builds. Review source and actual screenshots.
2. Rehearse existing staging schema and migration history on a disposable restored backup. No destructive rewrite of existing users, money or games. Migration begins with policy disabled. Do not blindly apply if prerequisite columns/tables are missing.
3. Independently review protected staging API and frontend release, activate only isolated staging with PKR_INVITATIONS_V1=1, existing RSVP v2 and contact secret, and enable policy row only after migration verification. Never copy production credentials or data. Do not enable on production.
4. Test real mobile links, Google sign-in continuation, phone approval/recovery, lost response, wrong account, forwarding, expiry, rejection, simultaneous RSVPs, full table/waitlist, legacy matching, host and guest financial isolation and club/game cancellation on signed iPhone and Android and desktop. Verify no production changes. Explicitly review accessibility and design.
5. Retain existing accepted guest grants and records in any rollback plan. Disabling the feature is safe before acceptance; after real invitations exist, a rollback must preserve access to those records and be independently reviewed. Native store membership/signing, physical device acceptance and commercial launch are separate gates.

Limitations: manual message sharing only, no provider delivery proof; automated reminder/reschedule delivery and release-specific universal link association are not verified/activated. Existing game-only financial records are read-only. This work does not certify production readiness.
