-- Additive metadata for future status transitions only. No historical rows rewritten.
-- Apply to a restored, isolated database first. Keep PKR_PAYMENT_HISTORY_V1 off
-- until the migration, access matrix and atomic write rehearsal are accepted.
CREATE TABLE IF NOT EXISTS pkr_payment_event_details (
  event_id TEXT PRIMARY KEY REFERENCES settlement_confirmation_events(id) ON DELETE CASCADE,
  actor_role TEXT NOT NULL CHECK(actor_role IN ('member','cohost','host')),
  actor_capacity TEXT NOT NULL CHECK(actor_capacity IN ('payer','recipient','administrator')),
  reason TEXT,
  CHECK(actor_capacity <> 'administrator' OR (reason IS NOT NULL AND length(trim(reason)) BETWEEN 1 AND 500)),
  CHECK(reason IS NULL OR length(reason) <= 500)
);
