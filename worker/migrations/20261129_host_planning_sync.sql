-- Additive, no existing poker ledger, games or membership tables modified.
-- Each approved host/cohost owns their own per-club planning copy.
CREATE TABLE IF NOT EXISTS host_planning_records (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(length(kind) BETWEEN 1 AND 120),
  payload_json TEXT NOT NULL CHECK(length(payload_json)<=65536),
  revision INTEGER NOT NULL CHECK(revision>0),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY(event_id,user_id,kind)
);
