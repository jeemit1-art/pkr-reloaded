
-- Additive, idempotent and empty on installation. Historical blind amounts
-- are unknown; never backfill them from today's configuration.
CREATE TABLE IF NOT EXISTS hand_blind_terms (
 hand_id TEXT PRIMARY KEY NOT NULL REFERENCES hands(id) ON DELETE CASCADE,
 game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
 nominal_small_blind INTEGER NOT NULL CHECK(typeof(nominal_small_blind)='integer' AND nominal_small_blind>=1),
 nominal_big_blind INTEGER NOT NULL CHECK(typeof(nominal_big_blind)='integer' AND nominal_big_blind>nominal_small_blind AND nominal_big_blind<=500000000),
 confirmed_by TEXT NOT NULL CHECK(length(confirmed_by)>0),
 confirmed_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_hand_blind_terms_game ON hand_blind_terms(game_id,hand_id);
CREATE TRIGGER IF NOT EXISTS trg_pkr_hand_blind_terms_insert
 BEFORE INSERT ON hand_blind_terms
 WHEN NOT EXISTS(SELECT 1 FROM hands h JOIN games g ON g.id=h.game_id
   WHERE h.id=NEW.hand_id AND h.game_id=NEW.game_id AND h.mode='full' AND h.voided=0 AND g.status='active' AND g.current_hand_no=h.hand_no)
 OR EXISTS(SELECT 1 FROM hand_actions WHERE hand_id=NEW.hand_id)
 OR EXISTS(SELECT 1 FROM hand_results WHERE hand_id=NEW.hand_id)
 BEGIN SELECT RAISE(ABORT,'Recorded hand terms must be set at the active hand boundary'); END;
CREATE TRIGGER IF NOT EXISTS trg_pkr_hand_blind_terms_immutable
 BEFORE UPDATE ON hand_blind_terms
 BEGIN SELECT RAISE(ABORT,'Recorded hand terms are immutable'); END;
