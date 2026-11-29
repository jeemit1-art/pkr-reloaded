# PKR Notification Centre – Production Activation Record

Date: 29 November 2026 (Australia/Brisbane)

## Rollback and isolation
- Baseline production frontend: 5d6d288397c3e88da54051cfca4e892e4951426c.
- Frontend rollback milestone: milestone/pkr-pre-notification-activation-20261129.
- Production Worker rollback version: c0657543-6ac2-4d6d-ae9d-e1e1d133d558.
- Staging Worker rollback version: 2816736f-3b7c-4be7-8484-eff85b01d1e1.
- Never force-push to main, replace user work or restore the entire live D1 database while other players may be writing game data.

## Staging database and Worker
- Additive migration: worker/migrations/20261129_notification_centre.sql; 3 notification tables and 2 indexes.
- Staging D1: pkr-reloaded-db-staging. Schema and foreign-key check passed.
- Notification-enabled staging version installed with complete previous bindings; production Worker and production storage remain isolated.
- Separate worker build used normal typecheck, dependency audit, complete Worker unit tests and read-only SQL preflight.

## Production database
- D1 Time Travel bookmark obtained before migration.
- Identical additive migration applied to pkr-db and verified by querying sqlite_master and PRAGMA foreign_key_check.
- Existing users, events and games counts were unchanged by schema creation. No client game or payment data was rewritten.

## Production Worker promotion preconditions
- Prepare source config using scripts/prepare-notification-production.py.
- Use version upload (not direct deploy) and Wrangler v4 with --keep-vars.
- Check the staged production version against every deployed production binding, including all secret_text, D1 and KV references, and feature flags. The only permitted new binding is PKR_NOTIFICATION_CENTRE_V1=1.
- Confirm full Worker test suite passes, user-facing staging health reports expected capabilities and unauthenticated notifications return Unauthorized.
- Promote version with Cloudflare Workers deployment API only after checks pass; retain the previous production version and restore original build trigger commands.
- Confirm live /health feature flags, private notification routes, existing club settings and app rendering post deployment.

## Browser acceptance
- Synthetic browser fixtures cover /notifications, /notifications/preferences and /notifications/quiet-hours. Tests must use fictional records, not production accounts.
- Run single-header responsive, all-viewports, dashboard-overflow, appearance/update, access/layout and gameplay suites before concluding release readiness.
- Real user push arrival on every iPhone/Android model cannot be established by automated staging tests alone; device-level delivery verification remains separate from server acceptance.

## Scope
This release finishes persistent notification history, read/archive actions, per-club category preferences, quiet hours, discreet payment previews and safe in-app links. Historical missed alerts before activation cannot be backfilled. Push-provider acceptance does not prove end-device delivery; diagnostic retries and advanced RSVP batching are separate features.
