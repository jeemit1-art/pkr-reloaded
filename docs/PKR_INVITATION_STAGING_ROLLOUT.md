# Existing branded staging — invitation migration release preparation

The ordinary frontend-only publisher must not be used for PR #219: the candidate changes Worker routes and database schema. The existing one-time branded publisher is also not appropriate because the branded hostnames already exist.

The new offline rehearsal checks the exact invitation migration twice against a disposable copy of the observed schema, verifies every original table/column and existing row, permits only the reviewed RSVP identity trigger replacement, and requires the invitation policy to remain disabled. Existing production and staging metadata fixtures are not changed. The production-shaped rehearsal is strictly local and is not permission to deploy to production.

Protected staging rollout requirements: verify the final exact source and browser/native/Worker checks, restore a private export of the actual isolated staging database inside the protected release runner, rehearse the migration and preserve records, confirm a recovery bookmark, apply only the reviewed migration with the policy disabled, publish the reviewed existing staging API and frontend without changing their domains or production, then activate the policy after public runtime and access checks. Retain non-secret release proof and previous Worker version IDs. Do not export customer records into CI artifacts or chats, reset the staging database, or automatically roll back accepted guest records.

This commit prepares the credential-free schema gates only. The protected coordinated publisher and actual provider migration/activation remain separate release requirements.
