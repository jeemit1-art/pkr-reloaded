-- Additive migration: existing financial, player, account and KV data is retained.
CREATE TABLE IF NOT EXISTS pkr_room_merge_cutover (
 id INTEGER PRIMARY KEY CHECK(id=1), ready INTEGER NOT NULL CHECK(ready=1), migrated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pkr_room_merges (
 event_id TEXT NOT NULL REFERENCES events(id),
 from_user_id TEXT NOT NULL, to_user_id TEXT NOT NULL,
 from_name TEXT NOT NULL, to_name TEXT NOT NULL, created_at INTEGER NOT NULL, created_by TEXT NOT NULL,
 PRIMARY KEY(event_id,from_user_id), CHECK(from_user_id<>to_user_id)
);
CREATE TABLE IF NOT EXISTS pkr_room_merge_audit (
 id TEXT PRIMARY KEY NOT NULL, event_id TEXT NOT NULL,
 action TEXT NOT NULL CHECK(action IN ('merge','undo')),
 actor_id TEXT NOT NULL, payload_json TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pkr_room_merge_audit ON pkr_room_merge_audit(event_id,created_at);
-- Requests are not completed deletions. Complete only after actual processing.
CREATE TABLE IF NOT EXISTS pkr_account_deletion_requests (
 id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','processing','completed','cancelled')),
 requested_at INTEGER NOT NULL DEFAULT (unixepoch()), updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pkr_deletion_open ON pkr_account_deletion_requests(user_id) WHERE status IN ('requested','processing');
CREATE INDEX IF NOT EXISTS idx_pkr_deletion_user ON pkr_account_deletion_requests(user_id,requested_at DESC);
