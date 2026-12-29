-- Additive subscription bookkeeping; no existing user, game or financial rows changed.
CREATE TABLE IF NOT EXISTS pkr_billing_lifecycle_locks (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token TEXT NOT NULL,
  lease_until INTEGER NOT NULL CHECK(lease_until>0)
);
CREATE TABLE IF NOT EXISTS pkr_billing_event_receipts (
  event_id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  processed_at INTEGER NOT NULL CHECK(processed_at>0),
  lease_token TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pkr_billing_receipts_user ON pkr_billing_event_receipts(user_id,processed_at);
