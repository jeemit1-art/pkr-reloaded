-- Optional host-operated timer and separate side-award records, staging review required.
-- No original tournament, settlement, gameplay, or payment records are changed.
CREATE TABLE IF NOT EXISTS pkr_tournament_advanced_snapshots (
 game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
 event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 128),
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json) AND length(snapshot_json) BETWEEN 2 AND 24000),
 action_kind TEXT NOT NULL CHECK(action_kind IN ('settings','enrolment','finalise')),
 actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
 created_at INTEGER NOT NULL DEFAULT (unixepoch()),
 PRIMARY KEY(game_id,revision)
);
CREATE INDEX IF NOT EXISTS idx_pkr_advanced_event ON pkr_tournament_advanced_snapshots(event_id,game_id,revision);
CREATE TRIGGER IF NOT EXISTS trg_pkr_advanced_immutable
BEFORE UPDATE ON pkr_tournament_advanced_snapshots
WHEN NEW.game_id IS NOT OLD.game_id OR NEW.event_id IS NOT OLD.event_id OR NEW.revision IS NOT OLD.revision OR NEW.snapshot_json IS NOT OLD.snapshot_json OR NEW.action_kind IS NOT OLD.action_kind OR NEW.created_at IS NOT OLD.created_at OR (NEW.actor_id IS NOT OLD.actor_id AND NEW.actor_id IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'Advanced tournament snapshots are immutable'); END;
CREATE TABLE IF NOT EXISTS pkr_tournament_action_clock (
 game_id TEXT PRIMARY KEY NOT NULL REFERENCES games(id) ON DELETE CASCADE,
 event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL CHECK(revision>=1),
 player_id TEXT,
 deadline_ms INTEGER,
 actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
 updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
 CHECK((player_id IS NULL AND deadline_ms IS NULL) OR (player_id IS NOT NULL AND deadline_ms IS NOT NULL AND deadline_ms>0))
);

CREATE TRIGGER IF NOT EXISTS trg_pkr_advanced_scope
BEFORE INSERT ON pkr_tournament_advanced_snapshots
WHEN NOT EXISTS(SELECT 1 FROM games g WHERE g.id=NEW.game_id AND g.event_id=NEW.event_id)
BEGIN SELECT RAISE(ABORT,'Advanced record game and club do not match'); END;
CREATE TRIGGER IF NOT EXISTS trg_pkr_action_clock_scope_insert
BEFORE INSERT ON pkr_tournament_action_clock
WHEN NOT EXISTS(SELECT 1 FROM games g WHERE g.id=NEW.game_id AND g.event_id=NEW.event_id)
BEGIN SELECT RAISE(ABORT,'Action clock game and club do not match'); END;
CREATE TRIGGER IF NOT EXISTS trg_pkr_action_clock_scope_update
BEFORE UPDATE ON pkr_tournament_action_clock
WHEN NEW.game_id IS NOT OLD.game_id OR NEW.event_id IS NOT OLD.event_id
BEGIN SELECT RAISE(ABORT,'Action clock identity is immutable'); END;
