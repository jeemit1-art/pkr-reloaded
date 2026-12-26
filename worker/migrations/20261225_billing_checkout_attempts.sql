-- Optional CL02 additive migration. No existing financial or subscription rows modified.
-- Apply only to independently restored/staging-tested databases after approval.
CREATE TABLE IF NOT EXISTS pkr_billing_checkout_attempts (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attempt_id TEXT UNIQUE NOT NULL,
  plan TEXT NOT NULL CHECK(plan IN ('starter','pro')),
  price_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  created_at INTEGER NOT NULL CHECK(created_at>0),
  session_id TEXT UNIQUE
);
