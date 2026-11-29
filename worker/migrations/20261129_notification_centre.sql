-- Additive PKR notification centre, no writes to game or financial records.
-- Deploy only after isolated migration rehearsal and DB backup.
CREATE TABLE IF NOT EXISTS pkr_notification_preferences (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK(category IN ('game','rsvp','results','payment','host')),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  PRIMARY KEY(user_id,event_id,category)
);
CREATE TABLE IF NOT EXISTS pkr_notification_items (
 id TEXT PRIMARY KEY,
 event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 category TEXT NOT NULL CHECK(category IN ('game','rsvp','results','payment','host')),
 kind TEXT NOT NULL,
 title TEXT NOT NULL,
 body TEXT NOT NULL,
 target TEXT NOT NULL,
 dedup_key TEXT NOT NULL,
 read_at INTEGER,
 actioned_at INTEGER,
 created_at INTEGER NOT NULL DEFAULT (unixepoch()),
 UNIQUE(event_id,user_id,dedup_key)
);
CREATE INDEX IF NOT EXISTS idx_pkr_notification_inbox ON pkr_notification_items(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pkr_notification_room ON pkr_notification_items(event_id,user_id,created_at DESC);

-- Optional per-club quiet window, expressed in the user's chosen IANA timezone.
CREATE TABLE IF NOT EXISTS pkr_notification_quiet_hours (
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 start_hour INTEGER NOT NULL CHECK(start_hour BETWEEN 0 AND 23),
 end_hour INTEGER NOT NULL CHECK(end_hour BETWEEN 0 AND 23),
 timezone TEXT NOT NULL,
 PRIMARY KEY(user_id,event_id)
);
