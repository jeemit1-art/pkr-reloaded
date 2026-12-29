-- Additive private club coordination; apply only to independently reviewed staging.
CREATE TABLE IF NOT EXISTS pkr_club_announcements (
 id TEXT PRIMARY KEY,
 event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 title TEXT NOT NULL CHECK(length(title) BETWEEN 3 AND 80),
 message TEXT NOT NULL CHECK(length(message) BETWEEN 3 AND 500),
 created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
 created_at INTEGER NOT NULL DEFAULT (unixepoch()),
 withdrawn_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pkr_announcement_active ON pkr_club_announcements(event_id,title,message) WHERE withdrawn_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_pkr_announcement_room ON pkr_club_announcements(event_id,created_at DESC);
CREATE TABLE IF NOT EXISTS pkr_club_meal_choices (
 game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
 event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL,
 choice TEXT NOT NULL CHECK(choice IN ('standard','vegetarian','none')),
 updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
 PRIMARY KEY(game_id,user_id),
 FOREIGN KEY(event_id,user_id) REFERENCES event_members(event_id,user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_pkr_meal_room ON pkr_club_meal_choices(event_id,game_id,choice);
