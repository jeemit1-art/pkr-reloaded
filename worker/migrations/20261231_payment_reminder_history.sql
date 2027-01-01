-- PAY13 additive observation only. Never modify existing transfers or statuses.
-- A record exists only for a durably reserved scheduler occurrence.
CREATE TABLE IF NOT EXISTS pkr_payment_reminder_observations (
 reminder_key TEXT PRIMARY KEY REFERENCES pkr_reminder_dispatch(reminder_key) ON DELETE CASCADE,
 event_id TEXT NOT NULL,
 game_id TEXT NOT NULL,
 transfer_id TEXT NOT NULL,
 attempted INTEGER,
 accepted INTEGER,
 failed INTEGER,
 suppressed INTEGER,
 CHECK((attempted IS NULL AND accepted IS NULL AND failed IS NULL AND suppressed IS NULL)
 OR (attempted IS NOT NULL AND accepted IS NOT NULL AND failed IS NOT NULL AND suppressed IS NOT NULL
 AND attempted>=0 AND accepted>=0 AND failed>=0 AND suppressed>=0 AND attempted=accepted+failed))
);
CREATE INDEX IF NOT EXISTS idx_pkr_payment_reminder_observations_transfer
 ON pkr_payment_reminder_observations(event_id,game_id,transfer_id);
