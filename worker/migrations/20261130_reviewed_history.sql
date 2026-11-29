-- Add reviewed cash-game history without inferring historic payment instructions.
CREATE TABLE IF NOT EXISTS pkr_historical_imports (
 game_id TEXT PRIMARY KEY NOT NULL REFERENCES games(id) ON DELETE RESTRICT,
 event_id TEXT NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
 source_key TEXT NOT NULL,
 local_date TEXT NOT NULL,
 preview_hash TEXT NOT NULL,
 payload_json TEXT NOT NULL,
 imported_by TEXT NOT NULL,
 imported_at INTEGER NOT NULL DEFAULT (unixepoch()),
 UNIQUE(event_id,source_key),
 UNIQUE(event_id,local_date)
);
CREATE INDEX IF NOT EXISTS idx_pkr_historical_import_event
 ON pkr_historical_imports(event_id,local_date);
CREATE TRIGGER IF NOT EXISTS trg_pkr_history_provenance_update
BEFORE UPDATE ON pkr_historical_imports BEGIN
 SELECT RAISE(ABORT,'Imported historical provenance is immutable');
END;
CREATE TRIGGER IF NOT EXISTS trg_pkr_history_provenance_delete
BEFORE DELETE ON pkr_historical_imports BEGIN
 SELECT RAISE(ABORT,'Imported historical provenance is immutable');
END;
CREATE TRIGGER IF NOT EXISTS trg_pkr_history_games_update
BEFORE UPDATE ON games
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id IN (OLD.id,NEW.id))
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;
CREATE TRIGGER IF NOT EXISTS trg_pkr_history_games_delete
BEFORE DELETE ON games
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id=OLD.id)
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;
CREATE TRIGGER IF NOT EXISTS trg_pkr_history_game_players_insert
BEFORE INSERT ON game_players
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id=NEW.game_id)
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;
CREATE TRIGGER IF NOT EXISTS trg_pkr_history_game_players_update
BEFORE UPDATE ON game_players
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id IN (OLD.game_id,NEW.game_id))
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;
CREATE TRIGGER IF NOT EXISTS trg_pkr_history_game_players_delete
BEFORE DELETE ON game_players
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id=OLD.game_id)
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;
CREATE TRIGGER IF NOT EXISTS trg_pkr_history_settlement_transfers_insert
BEFORE INSERT ON settlement_transfers
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id=NEW.game_id)
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;
CREATE TRIGGER IF NOT EXISTS trg_pkr_history_settlement_transfers_update
BEFORE UPDATE ON settlement_transfers
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id IN (OLD.game_id,NEW.game_id))
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;
CREATE TRIGGER IF NOT EXISTS trg_pkr_history_settlement_transfers_delete
BEFORE DELETE ON settlement_transfers
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id=OLD.game_id)
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;
CREATE TRIGGER IF NOT EXISTS trg_pkr_history_settlements_insert
BEFORE INSERT ON settlements
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id=NEW.game_id)
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;
CREATE TRIGGER IF NOT EXISTS trg_pkr_history_settlements_update
BEFORE UPDATE ON settlements
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id IN (OLD.game_id,NEW.game_id))
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;
CREATE TRIGGER IF NOT EXISTS trg_pkr_history_settlements_delete
BEFORE DELETE ON settlements
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id=OLD.game_id)
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;
CREATE TRIGGER IF NOT EXISTS trg_pkr_history_settlement_notification_settings_insert
BEFORE INSERT ON settlement_notification_settings
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id=NEW.game_id)
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;
CREATE TRIGGER IF NOT EXISTS trg_pkr_history_settlement_notification_settings_update
BEFORE UPDATE ON settlement_notification_settings
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id IN (OLD.game_id,NEW.game_id))
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;
CREATE TRIGGER IF NOT EXISTS trg_pkr_history_settlement_notification_settings_delete
BEFORE DELETE ON settlement_notification_settings
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id=OLD.game_id)
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;
