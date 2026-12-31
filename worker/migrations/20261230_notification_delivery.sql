-- Additive only. Rehearse against isolated D1, back up, then explicitly enable
-- PKR_NOTIFICATION_DELIVERY_V2. Never apply automatically to production.
CREATE TABLE IF NOT EXISTS pkr_notification_delivery_daily (
 event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 day_utc TEXT NOT NULL,
 channel TEXT NOT NULL CHECK(channel IN ('web','native')),
 attempted INTEGER NOT NULL DEFAULT 0 CHECK(attempted>=0),
 accepted INTEGER NOT NULL DEFAULT 0 CHECK(accepted>=0),
 failed INTEGER NOT NULL DEFAULT 0 CHECK(failed>=0),
 suppressed INTEGER NOT NULL DEFAULT 0 CHECK(suppressed>=0),
 CHECK(attempted=accepted+failed),
 PRIMARY KEY(event_id,day_utc,channel)
);
-- One reservation per logical reminder. A transport timeout is not evidence
-- that the provider rejected a message; do not automatically resend it.
CREATE TABLE IF NOT EXISTS pkr_reminder_dispatch (
 reminder_key TEXT PRIMARY KEY,
 event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 claimed_at INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('claimed','accepted','not_confirmed','uncertain')),
 finished_at INTEGER,
 accepted INTEGER CHECK(accepted>=0)
);
CREATE INDEX IF NOT EXISTS idx_pkr_reminder_dispatch_event ON pkr_reminder_dispatch(event_id,claimed_at);
