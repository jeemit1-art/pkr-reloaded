-- Additive and opt-in. Rehearse on isolated staging before any live migration.
-- No identity, membership, game or settlement records are modified.
CREATE TABLE IF NOT EXISTS pkr_native_oauth_codes (
  code_hash TEXT PRIMARY KEY,
  origin TEXT NOT NULL,
  challenge TEXT NOT NULL,
  client_state TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  google_sub TEXT NOT NULL,
  google_email TEXT NOT NULL,
  link_expected_sub TEXT,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_pkr_native_oauth_expiry ON pkr_native_oauth_codes(expires_at);
