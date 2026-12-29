-- Additive per-game policy. No historical game data is altered.
CREATE TABLE IF NOT EXISTS tournament_registration_policy (
 game_id TEXT PRIMARY KEY NOT NULL REFERENCES tournament_state(game_id) ON DELETE CASCADE,
 cutoff_level INTEGER NOT NULL CHECK(typeof(cutoff_level)='integer' AND cutoff_level BETWEEN 0 AND 100),
 updated_by TEXT NOT NULL CHECK(length(updated_by)>0),
 updated_at INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE TRIGGER IF NOT EXISTS trg_pkr_registration_policy_insert
 BEFORE INSERT ON tournament_registration_policy
 WHEN NOT EXISTS(SELECT 1 FROM tournament_state t WHERE t.game_id=NEW.game_id AND t.status='setup')
 OR (NEW.cutoff_level<>0 AND NOT EXISTS(SELECT 1 FROM tournament_levels l WHERE l.game_id=NEW.game_id AND l.level_num=NEW.cutoff_level AND l.is_break=0))
 BEGIN SELECT RAISE(ABORT,'Registration policy must be set before tournament start'); END;
CREATE TRIGGER IF NOT EXISTS trg_pkr_registration_policy_update
 BEFORE UPDATE ON tournament_registration_policy
 WHEN OLD.game_id<>NEW.game_id OR NOT EXISTS(SELECT 1 FROM tournament_state t WHERE t.game_id=NEW.game_id AND t.status='setup')
 OR (NEW.cutoff_level<>0 AND NOT EXISTS(SELECT 1 FROM tournament_levels l WHERE l.game_id=NEW.game_id AND l.level_num=NEW.cutoff_level AND l.is_break=0))
 BEGIN SELECT RAISE(ABORT,'Registration policy is locked after tournament start'); END;
