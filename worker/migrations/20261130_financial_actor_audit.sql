-- Additive actor-attributed financial audit. Rehearse against a private restored
-- backup before production activation. Existing historical rows are not rewritten.
-- Context rows exist only within an atomic D1 batch; no persistent actor guessing.
CREATE TABLE IF NOT EXISTS pkr_financial_write_context (
 game_id TEXT PRIMARY KEY NOT NULL,
 actor_id TEXT NOT NULL,
 action TEXT NOT NULL,
 request_id TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pkr_financial_actor_events (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 game_id TEXT NOT NULL,
 entity_type TEXT NOT NULL,
 entity_id TEXT NOT NULL,
 operation TEXT NOT NULL CHECK(operation IN ('insert','update','delete')),
 actor_id TEXT,
 action TEXT NOT NULL,
 request_id TEXT,
 old_json TEXT,
 new_json TEXT,
 changed_at INTEGER NOT NULL DEFAULT (unixepoch()),
 CHECK ((actor_id IS NULL AND request_id IS NULL) OR (actor_id IS NOT NULL AND request_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_pkr_financial_actor_events
 ON pkr_financial_actor_events(game_id,id DESC);

CREATE TRIGGER IF NOT EXISTS trg_pkr_actor_game_players_insert
AFTER INSERT ON game_players
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.game_id,'game_players',NEW.user_id,'insert',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),NULL,json_object('user_id',NEW.user_id,'display_name',NEW.display_name,'buy_ins',NEW.buy_ins,'buy_in_total',NEW.buy_in_total,'cashout',NEW.cashout,'net',NEW.net,'settled_at',NEW.settled_at,'seat_number',NEW.seat_number));
END;

CREATE TRIGGER IF NOT EXISTS trg_pkr_actor_game_players_update
AFTER UPDATE ON game_players
WHEN OLD.user_id IS NOT NEW.user_id OR OLD.display_name IS NOT NEW.display_name OR OLD.buy_ins IS NOT NEW.buy_ins OR OLD.buy_in_total IS NOT NEW.buy_in_total OR OLD.cashout IS NOT NEW.cashout OR OLD.net IS NOT NEW.net OR OLD.settled_at IS NOT NEW.settled_at OR OLD.seat_number IS NOT NEW.seat_number
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.game_id,'game_players',NEW.user_id,'update',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),json_object('user_id',OLD.user_id,'display_name',OLD.display_name,'buy_ins',OLD.buy_ins,'buy_in_total',OLD.buy_in_total,'cashout',OLD.cashout,'net',OLD.net,'settled_at',OLD.settled_at,'seat_number',OLD.seat_number),json_object('user_id',NEW.user_id,'display_name',NEW.display_name,'buy_ins',NEW.buy_ins,'buy_in_total',NEW.buy_in_total,'cashout',NEW.cashout,'net',NEW.net,'settled_at',NEW.settled_at,'seat_number',NEW.seat_number));
END;

CREATE TRIGGER IF NOT EXISTS trg_pkr_actor_game_players_delete
AFTER DELETE ON game_players
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(OLD.game_id,'game_players',OLD.user_id,'delete',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=OLD.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=OLD.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=OLD.game_id),json_object('user_id',OLD.user_id,'display_name',OLD.display_name,'buy_ins',OLD.buy_ins,'buy_in_total',OLD.buy_in_total,'cashout',OLD.cashout,'net',OLD.net,'settled_at',OLD.settled_at,'seat_number',OLD.seat_number),NULL);
END;

CREATE TRIGGER IF NOT EXISTS trg_pkr_actor_settlement_transfers_insert
AFTER INSERT ON settlement_transfers
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.game_id,'settlement_transfers',NEW.id,'insert',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),NULL,json_object('from_user',NEW.from_user,'to_user',NEW.to_user,'amount',NEW.amount,'status',NEW.status,'paid_at',NEW.paid_at));
END;

CREATE TRIGGER IF NOT EXISTS trg_pkr_actor_settlement_transfers_update
AFTER UPDATE ON settlement_transfers
WHEN OLD.from_user IS NOT NEW.from_user OR OLD.to_user IS NOT NEW.to_user OR OLD.amount IS NOT NEW.amount OR OLD.status IS NOT NEW.status OR OLD.paid_at IS NOT NEW.paid_at
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.game_id,'settlement_transfers',NEW.id,'update',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),json_object('from_user',OLD.from_user,'to_user',OLD.to_user,'amount',OLD.amount,'status',OLD.status,'paid_at',OLD.paid_at),json_object('from_user',NEW.from_user,'to_user',NEW.to_user,'amount',NEW.amount,'status',NEW.status,'paid_at',NEW.paid_at));
END;

CREATE TRIGGER IF NOT EXISTS trg_pkr_actor_settlement_transfers_delete
AFTER DELETE ON settlement_transfers
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(OLD.game_id,'settlement_transfers',OLD.id,'delete',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=OLD.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=OLD.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=OLD.game_id),json_object('from_user',OLD.from_user,'to_user',OLD.to_user,'amount',OLD.amount,'status',OLD.status,'paid_at',OLD.paid_at),NULL);
END;

CREATE TRIGGER IF NOT EXISTS trg_pkr_actor_games_insert
AFTER INSERT ON games
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.id,'games',NEW.id,'insert',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.id),NULL,json_object('status',NEW.status,'variance',NEW.variance));
END;

CREATE TRIGGER IF NOT EXISTS trg_pkr_actor_games_update
AFTER UPDATE ON games
WHEN OLD.status IS NOT NEW.status OR OLD.variance IS NOT NEW.variance
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.id,'games',NEW.id,'update',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.id),json_object('status',OLD.status,'variance',OLD.variance),json_object('status',NEW.status,'variance',NEW.variance));
END;

CREATE TRIGGER IF NOT EXISTS trg_pkr_actor_games_delete
AFTER DELETE ON games
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(OLD.id,'games',OLD.id,'delete',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=OLD.id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=OLD.id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=OLD.id),json_object('status',OLD.status,'variance',OLD.variance),NULL);
END;

CREATE TRIGGER IF NOT EXISTS trg_pkr_actor_tournament_rebuys_insert
AFTER INSERT ON tournament_rebuys
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.game_id,'tournament_rebuys',NEW.id,'insert',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),NULL,json_object('player_name',NEW.player_name,'type',NEW.type,'chips',NEW.chips,'amount_paid',NEW.amount_paid));
END;

CREATE TRIGGER IF NOT EXISTS trg_pkr_actor_tournament_rebuys_update
AFTER UPDATE ON tournament_rebuys
WHEN OLD.player_name IS NOT NEW.player_name OR OLD.type IS NOT NEW.type OR OLD.chips IS NOT NEW.chips OR OLD.amount_paid IS NOT NEW.amount_paid
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.game_id,'tournament_rebuys',NEW.id,'update',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),json_object('player_name',OLD.player_name,'type',OLD.type,'chips',OLD.chips,'amount_paid',OLD.amount_paid),json_object('player_name',NEW.player_name,'type',NEW.type,'chips',NEW.chips,'amount_paid',NEW.amount_paid));
END;

CREATE TRIGGER IF NOT EXISTS trg_pkr_actor_tournament_rebuys_delete
AFTER DELETE ON tournament_rebuys
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(OLD.game_id,'tournament_rebuys',OLD.id,'delete',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=OLD.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=OLD.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=OLD.game_id),json_object('player_name',OLD.player_name,'type',OLD.type,'chips',OLD.chips,'amount_paid',OLD.amount_paid),NULL);
END;

CREATE TRIGGER IF NOT EXISTS trg_pkr_actor_tournament_eliminations_insert
AFTER INSERT ON tournament_eliminations
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.game_id,'tournament_eliminations',NEW.id,'insert',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),NULL,json_object('player_name',NEW.player_name,'finishing_position',NEW.finishing_position));
END;

CREATE TRIGGER IF NOT EXISTS trg_pkr_actor_tournament_eliminations_update
AFTER UPDATE ON tournament_eliminations
WHEN OLD.player_name IS NOT NEW.player_name OR OLD.finishing_position IS NOT NEW.finishing_position
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.game_id,'tournament_eliminations',NEW.id,'update',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),json_object('player_name',OLD.player_name,'finishing_position',OLD.finishing_position),json_object('player_name',NEW.player_name,'finishing_position',NEW.finishing_position));
END;

CREATE TRIGGER IF NOT EXISTS trg_pkr_actor_tournament_eliminations_delete
AFTER DELETE ON tournament_eliminations
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(OLD.game_id,'tournament_eliminations',OLD.id,'delete',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=OLD.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=OLD.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=OLD.game_id),json_object('player_name',OLD.player_name,'finishing_position',OLD.finishing_position),NULL);
END;

CREATE TRIGGER IF NOT EXISTS trg_pkr_actor_tournament_state_insert
AFTER INSERT ON tournament_state
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.game_id,'tournament_state',NEW.game_id,'insert',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),NULL,json_object('starting_chips',NEW.starting_chips,'buy_in_amount',NEW.buy_in_amount,'rebuy_allowed',NEW.rebuy_allowed,'rebuy_levels',NEW.rebuy_levels,'addon_allowed',NEW.addon_allowed,'addon_chips',NEW.addon_chips,'payout_structure',NEW.payout_structure));
END;

CREATE TRIGGER IF NOT EXISTS trg_pkr_actor_tournament_state_update
AFTER UPDATE ON tournament_state
WHEN OLD.starting_chips IS NOT NEW.starting_chips OR OLD.buy_in_amount IS NOT NEW.buy_in_amount OR OLD.rebuy_allowed IS NOT NEW.rebuy_allowed OR OLD.rebuy_levels IS NOT NEW.rebuy_levels OR OLD.addon_allowed IS NOT NEW.addon_allowed OR OLD.addon_chips IS NOT NEW.addon_chips OR OLD.payout_structure IS NOT NEW.payout_structure
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.game_id,'tournament_state',NEW.game_id,'update',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),json_object('starting_chips',OLD.starting_chips,'buy_in_amount',OLD.buy_in_amount,'rebuy_allowed',OLD.rebuy_allowed,'rebuy_levels',OLD.rebuy_levels,'addon_allowed',OLD.addon_allowed,'addon_chips',OLD.addon_chips,'payout_structure',OLD.payout_structure),json_object('starting_chips',NEW.starting_chips,'buy_in_amount',NEW.buy_in_amount,'rebuy_allowed',NEW.rebuy_allowed,'rebuy_levels',NEW.rebuy_levels,'addon_allowed',NEW.addon_allowed,'addon_chips',NEW.addon_chips,'payout_structure',NEW.payout_structure));
END;

CREATE TRIGGER IF NOT EXISTS trg_pkr_actor_tournament_state_delete
AFTER DELETE ON tournament_state
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(OLD.game_id,'tournament_state',OLD.game_id,'delete',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=OLD.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=OLD.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=OLD.game_id),json_object('starting_chips',OLD.starting_chips,'buy_in_amount',OLD.buy_in_amount,'rebuy_allowed',OLD.rebuy_allowed,'rebuy_levels',OLD.rebuy_levels,'addon_allowed',OLD.addon_allowed,'addon_chips',OLD.addon_chips,'payout_structure',OLD.payout_structure),NULL);
END;
