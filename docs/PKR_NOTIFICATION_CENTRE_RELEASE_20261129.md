# PKR Notification Centre – staged release (29 November 2026)

## Isolation and concurrency
- Baseline main commit: `553035ddf92b962a7254c754386d58b8829cae49`.
- Rollback branch: `milestone/pkr-before-notification-system-20261129`.
- Development branch: `feature/pkr-notification-system-20261129`.
- Any later main commits must be preserved during review and merge. No forced push or replacement of the production branch.
- No logo replacement is part of this release. Four options were presented for later approval.

## Implemented and tested
- Additive D1 inbox and category/quiet-hours preference tables, controlled by `PKR_NOTIFICATION_CENTRE_V1`.
- Per-member, per-club history, last 100 alerts, unread counter and read/archive actions.
- Safe PKR deep links with same-origin allowlist, and live-game navigation protection on system alert taps.
- Option C PKR foreground banner displayed only when the app is visible and not in a live game.
- App-icon badging where supported, using actual unread counts.
- Per-club category opt-outs and time-zone-aware quiet hours (silent pushes still appear in app history).
- Financial privacy defaults on native and web lock-screen push headings and messages.
- Time-limited web-push TTL for reminders and waitlist offers.
- Keep existing verified membership routing, game logic and payments untouched.
- Full frontend build, Worker typecheck and test suite, isolated SQLite migration rehearsal.

## Migration and live release requirements – BLOCKING
- The new D1 tables MUST be deployed and verified in isolated staging, followed by a verified production D1 backup and recovery plan before altering the production database.
- Existing Worker feature flag `PKR_NOTIFICATION_CENTRE_V1` is **off** unless explicitly configured. The frontend suppresses inbox and per-category settings until the server reports `available:true`.
- The Worker source change and feature flag must be deployed together. A Vercel-only frontend deployment cannot activate persistent notifications.
- Cloudflare account access was unavailable in this ChatGPT session; do not claim migration or live backend activation until confirmed via Worker health/API and real devices.
- No production D1 migration or Worker enablement was performed here.

## Further acceptance work
- Durable delivery retry/outbox and provider response diagnostics (not implemented). Current acceptance count does not prove device delivery.
- RSVP reminders filtered to declined attendees only after stable verified RSVP-to-user identities are available (not safe to match by name).
- Grouping/batching frequent RSVP host alerts to limit noise.
- Manual live iPhone/Android acceptance for full app-icon, banner and notification-click behaviour.
- Distinguish "archive notification" from real payment/RSVP action.

