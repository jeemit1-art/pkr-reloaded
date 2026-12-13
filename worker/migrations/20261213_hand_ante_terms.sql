
-- Separate additive migration; existing blind records remain unchanged.
-- Only explicit equal per-player ante terms are supported in this version.
CREATE TABLE IF NOT EXISTS hand_ante_terms (
 hand_id TEXT PRIMARY KEY NOT NULL REFERENCES hand_blind_terms(hand_id) ON DELETE CASCADE,
 game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
 nominal_ante INTEGER NOT NULL CHECK(typeof(nominal_ante)='integer' AND nominal_ante BETWEEN 1 AND 500000000)
);
CREATE TRIGGER IF NOT EXISTS trg_pkr_hand_ante_terms_insert
 BEFORE INSERT ON hand_ante_terms
 WHEN NOT EXISTS(SELECT 1 FROM hand_blind_terms t JOIN hands h ON h.id=t.hand_id JOIN games g ON g.id=h.game_id
 WHERE t.hand_id=NEW.hand_id AND t.game_id=NEW.game_id AND h.game_id=NEW.game_id AND h.mode='full' AND h.voided=0 AND g.status='active' AND g.current_hand_no=h.hand_no)
 OR EXISTS(SELECT 1 FROM hand_actions WHERE hand_id=NEW.hand_id)
 OR EXISTS(SELECT 1 FROM hand_results WHERE hand_id=NEW.hand_id)
 BEGIN SELECT RAISE(ABORT,'Ante terms must be recorded before the first hand action'); END;
CREATE TRIGGER IF NOT EXISTS trg_pkr_hand_ante_terms_immutable
 BEFORE UPDATE ON hand_ante_terms
 BEGIN SELECT RAISE(ABORT,'Recorded ante terms are immutable'); END;

-- Explicit convention marker. Existing individual ante terms are unchanged.
CREATE TABLE IF NOT EXISTS hand_bb_ante_terms (
 hand_id TEXT PRIMARY KEY NOT NULL REFERENCES hand_ante_terms(hand_id) ON DELETE CASCADE,
 game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE
);
CREATE TRIGGER IF NOT EXISTS trg_pkr_hand_bb_ante_terms_insert
 BEFORE INSERT ON hand_bb_ante_terms
 WHEN NOT EXISTS(SELECT 1 FROM hand_ante_terms t JOIN hands h ON h.id=t.hand_id JOIN games g ON g.id=h.game_id
 WHERE t.hand_id=NEW.hand_id AND t.game_id=NEW.game_id AND h.game_id=NEW.game_id AND h.mode='full' AND h.voided=0 AND g.status='active' AND g.current_hand_no=h.hand_no)
 OR EXISTS(SELECT 1 FROM hand_actions WHERE hand_id=NEW.hand_id)
 OR EXISTS(SELECT 1 FROM hand_results WHERE hand_id=NEW.hand_id)
 BEGIN SELECT RAISE(ABORT,'Ante convention must be recorded before the first hand action'); END;
CREATE TRIGGER IF NOT EXISTS trg_pkr_hand_bb_ante_terms_immutable
 BEFORE UPDATE ON hand_bb_ante_terms
 BEGIN SELECT RAISE(ABORT,'Recorded ante convention is immutable'); END;
