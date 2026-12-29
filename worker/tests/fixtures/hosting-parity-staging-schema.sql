-- Captured staging schema metadata only, after additive repair; no data or credentials.
CREATE TABLE event_members (   event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,   user_id TEXT NOT NULL REFERENCES users(id),   role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('host','cohost','member')),   joined_at INTEGER NOT NULL DEFAULT (unixepoch()),   PRIMARY KEY (event_id,user_id) );

CREATE TABLE event_players (   id TEXT PRIMARY KEY,   event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,   user_id TEXT,   display_name TEXT NOT NULL,   whatsapp TEXT,   games_played INTEGER NOT NULL DEFAULT 0,   created_at INTEGER NOT NULL DEFAULT (unixepoch()),   UNIQUE(event_id,display_name) );

CREATE TABLE events (   id TEXT PRIMARY KEY,   name TEXT NOT NULL,   description TEXT,   buy_in INTEGER NOT NULL DEFAULT 0,   host_id TEXT NOT NULL REFERENCES users(id),   master_password TEXT,   status TEXT NOT NULL DEFAULT 'active',   created_at INTEGER NOT NULL DEFAULT (unixepoch()) );

CREATE TABLE game_financial_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  old_buy_ins INTEGER,
  new_buy_ins INTEGER,
  old_buy_in_total INTEGER,
  new_buy_in_total INTEGER,
  old_cashout INTEGER,
  new_cashout INTEGER,
  old_seat_number INTEGER,
  new_seat_number INTEGER,
  changed_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE game_member_requests (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK(kind IN ('buyin','cashout','tournament_rebuy','addon')),
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK(status IN ('pending','approved','declined','resolved')),
  reviewed_by TEXT REFERENCES users(id),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE game_player_revisions (
  game_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0 CHECK(revision>=0),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY(game_id,user_id)
);

CREATE TABLE game_players (   game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,   user_id TEXT NOT NULL,   display_name TEXT NOT NULL,   whatsapp TEXT,   seat_number INTEGER,   buy_ins INTEGER NOT NULL DEFAULT 0,   buy_in_total INTEGER NOT NULL DEFAULT 0,   cashout INTEGER,   net INTEGER,   settled_at INTEGER,   created_at INTEGER NOT NULL DEFAULT (unixepoch()),   PRIMARY KEY(game_id,user_id),   UNIQUE(game_id,display_name) );

CREATE TABLE game_rsvp_arrivals (   game_id TEXT PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,   options_json TEXT NOT NULL DEFAULT '["19:00","20:00","21:00"]',   updated_at INTEGER NOT NULL DEFAULT (unixepoch()) );

CREATE TABLE game_rsvp_guests (   id TEXT PRIMARY KEY,   game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,   display_name TEXT NOT NULL,   status TEXT NOT NULL CHECK(status IN ('yes','no')),   arrival_option TEXT NOT NULL,   seat_number INTEGER CHECK(seat_number BETWEEN 1 AND 15),   edit_token_hash TEXT NOT NULL UNIQUE,   created_at INTEGER NOT NULL DEFAULT (unixepoch()),   updated_at INTEGER NOT NULL DEFAULT (unixepoch()), choice_value TEXT,   UNIQUE(game_id, display_name COLLATE NOCASE),   CHECK (     (status = 'no' AND seat_number IS NULL AND arrival_option = 'not-coming')     OR     (status = 'yes' AND arrival_option != 'not-coming')   ) );

CREATE TABLE game_rsvp_member_links (   game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,   user_id TEXT NOT NULL REFERENCES users(id),   rsvp_id TEXT NOT NULL UNIQUE REFERENCES game_rsvp_guests(id)     ON DELETE CASCADE,   PRIMARY KEY(game_id,user_id) );

CREATE TABLE game_rsvps (   id TEXT PRIMARY KEY,   game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,   display_name TEXT NOT NULL,   whatsapp TEXT,   status TEXT NOT NULL DEFAULT 'yes' CHECK(status IN ('yes','no','maybe')),   created_at INTEGER NOT NULL DEFAULT (unixepoch()),   UNIQUE(game_id,display_name) );

CREATE TABLE game_waitlist (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting','offered','claimed','expired','withdrawn')),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  offered_at INTEGER,
  expires_at INTEGER,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY(game_id,user_id)
);

CREATE TABLE games (   id TEXT PRIMARY KEY,   event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,   scheduled_at INTEGER NOT NULL,   location TEXT,   notes TEXT,   seats INTEGER NOT NULL DEFAULT 9,   game_password TEXT,   status TEXT NOT NULL DEFAULT 'scheduled'     CHECK(status IN ('scheduled','lobby','active','settled','cancelled')),   results_token TEXT UNIQUE,   live_token TEXT UNIQUE,   variance INTEGER,   hand_tracking INTEGER NOT NULL DEFAULT 0,   current_hand_no INTEGER NOT NULL DEFAULT 0,   current_dealer_seat INTEGER,   chip_value REAL NOT NULL DEFAULT 0,   starting_chips INTEGER NOT NULL DEFAULT 0,   live_cards_enabled INTEGER NOT NULL DEFAULT 0,   seat_draw_result TEXT,   created_at INTEGER NOT NULL DEFAULT (unixepoch()) );

CREATE TABLE group_phone_contacts (   id TEXT PRIMARY KEY,   event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,   display_name TEXT NOT NULL,   phone_lookup TEXT NOT NULL,   phone_cipher TEXT NOT NULL,   user_id TEXT REFERENCES users(id),   created_at INTEGER NOT NULL DEFAULT (unixepoch()),   updated_at INTEGER NOT NULL DEFAULT (unixepoch()),   UNIQUE(event_id, phone_lookup) );

CREATE TABLE group_phone_invites (   id TEXT PRIMARY KEY,   event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,   contact_id TEXT NOT NULL,   token_hash TEXT NOT NULL UNIQUE,   role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('member','cohost')),   expires_at INTEGER NOT NULL,   consumed_at INTEGER,   sent_count INTEGER NOT NULL DEFAULT 0,   last_sent_at INTEGER,   verify_count INTEGER NOT NULL DEFAULT 0,   created_at INTEGER NOT NULL DEFAULT (unixepoch()),   FOREIGN KEY(event_id,contact_id) REFERENCES group_phone_contacts(event_id,id) ON DELETE CASCADE );

CREATE TABLE hand_actions (   id TEXT PRIMARY KEY,   hand_id TEXT NOT NULL REFERENCES hands(id) ON DELETE CASCADE,   game_id TEXT REFERENCES games(id) ON DELETE CASCADE,   user_id TEXT,   display_name TEXT NOT NULL,   street TEXT NOT NULL,   action TEXT NOT NULL,   chips INTEGER NOT NULL DEFAULT 0,   created_at INTEGER NOT NULL DEFAULT (unixepoch()) );

CREATE TABLE hand_analyses (   id TEXT PRIMARY KEY,   game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,   player_name TEXT,   analysis_type TEXT NOT NULL,   prompt_summary TEXT,   analysis TEXT NOT NULL,   created_at INTEGER NOT NULL DEFAULT (unixepoch()) );

CREATE TABLE hand_ante_terms (
 hand_id TEXT PRIMARY KEY NOT NULL REFERENCES hand_blind_terms(hand_id) ON DELETE CASCADE,
 game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
 nominal_ante INTEGER NOT NULL CHECK(typeof(nominal_ante)='integer' AND nominal_ante BETWEEN 1 AND 500000000)
);

CREATE TABLE hand_bb_ante_terms (
 hand_id TEXT PRIMARY KEY NOT NULL REFERENCES hand_ante_terms(hand_id) ON DELETE CASCADE,
 game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE
);

CREATE TABLE hand_blind_terms (
 hand_id TEXT PRIMARY KEY NOT NULL REFERENCES hands(id) ON DELETE CASCADE,
 game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
 nominal_small_blind INTEGER NOT NULL CHECK(typeof(nominal_small_blind)='integer' AND nominal_small_blind>=1),
 nominal_big_blind INTEGER NOT NULL CHECK(typeof(nominal_big_blind)='integer' AND nominal_big_blind>nominal_small_blind AND nominal_big_blind<=500000000),
 confirmed_by TEXT NOT NULL CHECK(length(confirmed_by)>0),
 confirmed_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE hand_results (   id TEXT PRIMARY KEY,   hand_id TEXT NOT NULL UNIQUE REFERENCES hands(id) ON DELETE CASCADE,   game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,   winner_user_id TEXT,   winner_name TEXT NOT NULL,   pot_chips INTEGER NOT NULL DEFAULT 0,   hole_cards TEXT NOT NULL DEFAULT '{}',   split_pot INTEGER NOT NULL DEFAULT 0,   created_at INTEGER NOT NULL DEFAULT (unixepoch()) );

CREATE TABLE hand_stack_baselines (
  hand_id TEXT NOT NULL REFERENCES hands(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  seat_number INTEGER NOT NULL CHECK(seat_number>0),
  opening_chips INTEGER NOT NULL CHECK(opening_chips>=0),
  verified_by TEXT NOT NULL,
  verified_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY(hand_id,user_id),
  UNIQUE(hand_id,display_name),
  UNIQUE(hand_id,seat_number)
);

CREATE TABLE hands (   id TEXT PRIMARY KEY,   game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,   hand_no INTEGER NOT NULL,   dealer_seat INTEGER,   sb_seat INTEGER,   bb_seat INTEGER,   straddle INTEGER NOT NULL DEFAULT 0,   board TEXT NOT NULL DEFAULT '[]',   pot_chips INTEGER NOT NULL DEFAULT 0,   mode TEXT NOT NULL DEFAULT 'full',   voided INTEGER NOT NULL DEFAULT 0,   created_at INTEGER NOT NULL DEFAULT (unixepoch()),   UNIQUE(game_id,hand_no) );

CREATE TABLE host_free_first_games (
  host_id TEXT PRIMARY KEY REFERENCES users(id),
  
  
  event_id TEXT NOT NULL,
  game_id TEXT NOT NULL UNIQUE,
  claimed_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE host_planning_records (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(length(kind) BETWEEN 1 AND 120),
  payload_json TEXT NOT NULL CHECK(length(payload_json)<=65536),
  revision INTEGER NOT NULL CHECK(revision>0),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY(event_id,user_id,kind)
);

CREATE TABLE leaderboard (   event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,   user_id TEXT NOT NULL,   display_name TEXT NOT NULL,   games_played INTEGER NOT NULL DEFAULT 0,   games_won INTEGER NOT NULL DEFAULT 0,   total_net INTEGER NOT NULL DEFAULT 0,   biggest_win INTEGER NOT NULL DEFAULT 0,   biggest_loss INTEGER NOT NULL DEFAULT 0,   last_played INTEGER,   PRIMARY KEY(event_id,user_id) );

CREATE TABLE paid_carryover (   game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,   from_user TEXT NOT NULL,   to_user TEXT NOT NULL,   amount INTEGER NOT NULL,   paid_at INTEGER );

CREATE TABLE phone_verification_limits (   rate_key TEXT PRIMARY KEY,   window_start INTEGER NOT NULL DEFAULT (unixepoch()),   attempts INTEGER NOT NULL DEFAULT 0 );

CREATE TABLE pkr_account_deletion_requests (
 id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','processing','completed','cancelled')),
 requested_at INTEGER NOT NULL DEFAULT (unixepoch()), updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE pkr_financial_actor_events (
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

CREATE TABLE pkr_financial_write_context (
 game_id TEXT PRIMARY KEY NOT NULL,
 actor_id TEXT NOT NULL,
 action TEXT NOT NULL,
 request_id TEXT NOT NULL
);

CREATE TABLE pkr_historical_imports (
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

CREATE TABLE pkr_native_oauth_codes (
  code_hash TEXT PRIMARY KEY,
  origin TEXT NOT NULL,
  challenge TEXT NOT NULL,
  client_state TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  google_sub TEXT NOT NULL,
  google_email TEXT NOT NULL,
  link_expected_sub TEXT,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER
);

CREATE TABLE pkr_notification_items (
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

CREATE TABLE pkr_notification_preferences (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK(category IN ('game','rsvp','results','payment','host')),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  PRIMARY KEY(user_id,event_id,category)
);

CREATE TABLE pkr_notification_quiet_hours (
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 start_hour INTEGER NOT NULL CHECK(start_hour BETWEEN 0 AND 23),
 end_hour INTEGER NOT NULL CHECK(end_hour BETWEEN 0 AND 23),
 timezone TEXT NOT NULL,
 PRIMARY KEY(user_id,event_id)
);

CREATE TABLE pkr_room_merge_audit (
 id TEXT PRIMARY KEY NOT NULL, event_id TEXT NOT NULL,
 action TEXT NOT NULL CHECK(action IN ('merge','undo')),
 actor_id TEXT NOT NULL, payload_json TEXT NOT NULL, created_at INTEGER NOT NULL
);

CREATE TABLE pkr_room_merge_cutover (
 id INTEGER PRIMARY KEY CHECK(id=1), ready INTEGER NOT NULL CHECK(ready=1), migrated_at INTEGER NOT NULL
);

CREATE TABLE pkr_room_merges (
 event_id TEXT NOT NULL REFERENCES events(id),
 from_user_id TEXT NOT NULL, to_user_id TEXT NOT NULL,
 from_name TEXT NOT NULL, to_name TEXT NOT NULL, created_at INTEGER NOT NULL, created_by TEXT NOT NULL,
 PRIMARY KEY(event_id,from_user_id), CHECK(from_user_id<>to_user_id)
);

CREATE TABLE push_room_subscriptions (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh TEXT NOT NULL,
  auth_key TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (event_id, endpoint)
);

CREATE TABLE push_subscriptions (   id TEXT PRIMARY KEY,   event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,   user_id TEXT,   display_name TEXT,   endpoint TEXT NOT NULL UNIQUE,   p256dh TEXT NOT NULL,   auth_key TEXT NOT NULL,   created_at INTEGER NOT NULL DEFAULT (unixepoch()) );

CREATE TABLE room_date_poll_votes (
  poll_id TEXT NOT NULL REFERENCES room_date_polls(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  option_index INTEGER NOT NULL CHECK(option_index BETWEEN 0 AND 4),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY(poll_id,user_id)
);

CREATE TABLE room_date_polls (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 3 AND 100),
  options_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
  closes_at INTEGER NOT NULL,
  selected_index INTEGER,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE room_league_seasons (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 3 AND 80),
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  points_first INTEGER NOT NULL DEFAULT 10 CHECK(points_first BETWEEN 0 AND 100),
  points_second INTEGER NOT NULL DEFAULT 7 CHECK(points_second BETWEEN 0 AND 100),
  points_third INTEGER NOT NULL DEFAULT 5 CHECK(points_third BETWEEN 0 AND 100),
  points_other INTEGER NOT NULL DEFAULT 1 CHECK(points_other BETWEEN 0 AND 100),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK(ends_at>starts_at)
);

CREATE TABLE room_player_profiles (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  profile_key TEXT NOT NULL,
  screen_name TEXT,
  avatar_data TEXT,
  avatar_emoji TEXT,
  phone_cipher TEXT,
  preferred_contact TEXT NOT NULL DEFAULT 'none'
    CHECK(preferred_contact IN ('none','whatsapp','sms','email')),
  private_notes TEXT,
  updated_by TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY(event_id,profile_key)
);

CREATE TABLE room_shared_expense_splits (
  expense_id TEXT NOT NULL REFERENCES room_shared_expenses(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  share_cents INTEGER NOT NULL CHECK(share_cents>=0),
  status TEXT NOT NULL DEFAULT 'proposed'
    CHECK(status IN ('proposed','accepted','declined')),
  responded_at INTEGER,
  PRIMARY KEY(expense_id,user_id)
);

CREATE TABLE room_shared_expenses (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  game_id TEXT REFERENCES games(id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK(category IN ('food','venue','supplies','other')),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 3 AND 100),
  notes TEXT,
  amount_cents INTEGER NOT NULL CHECK(amount_cents BETWEEN 1 AND 5000000),
  paid_by_user_id TEXT NOT NULL REFERENCES users(id),
  created_by TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed','cancelled')),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE room_tournament_presets (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK(length(name) BETWEEN 3 AND 80),
  config_json TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(event_id,name COLLATE NOCASE)
);

CREATE TABLE settlement_confirmation_events (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  transfer_id TEXT REFERENCES settlement_transfers(id) ON DELETE SET NULL,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  previous_status TEXT,
  new_status TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE settlement_notification_settings (
  game_id TEXT PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  reminders_enabled INTEGER NOT NULL DEFAULT 0 CHECK(reminders_enabled IN (0,1)),
  last_broadcast_at INTEGER,
  started_at INTEGER,
  updated_by TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE settlement_transfers (   id TEXT PRIMARY KEY,   game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,   from_user TEXT NOT NULL,   to_user TEXT NOT NULL,   from_name TEXT,   to_name TEXT,   amount INTEGER NOT NULL,   status TEXT NOT NULL DEFAULT 'owed',   paid_at INTEGER,   last_reminded_at INTEGER,   reminder_count INTEGER NOT NULL DEFAULT 0,   created_at INTEGER NOT NULL DEFAULT (unixepoch()) );

CREATE TABLE settlements (   id TEXT PRIMARY KEY,   game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,   idempotency_key TEXT NOT NULL UNIQUE,   payload_json TEXT NOT NULL,   created_at INTEGER NOT NULL DEFAULT (unixepoch()),   UNIQUE(game_id) );

CREATE TABLE tournament_eliminations (   id TEXT PRIMARY KEY,   game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,   player_name TEXT NOT NULL,   finishing_position INTEGER NOT NULL,   eliminated_at INTEGER NOT NULL DEFAULT (unixepoch()),   UNIQUE(game_id,player_name) );

CREATE TABLE tournament_levels (   id TEXT PRIMARY KEY,   game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,   level_num INTEGER NOT NULL,   small_blind INTEGER NOT NULL,   big_blind INTEGER NOT NULL,   ante INTEGER NOT NULL DEFAULT 0,   duration_secs INTEGER NOT NULL DEFAULT 900,   is_break INTEGER NOT NULL DEFAULT 0,   UNIQUE(game_id,level_num) );

CREATE TABLE tournament_rebuys (   id TEXT PRIMARY KEY,   game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,   player_name TEXT NOT NULL,   type TEXT NOT NULL DEFAULT 'rebuy',   chips INTEGER NOT NULL,   amount_paid INTEGER NOT NULL DEFAULT 0,   created_at INTEGER NOT NULL DEFAULT (unixepoch()) );

CREATE TABLE tournament_registration_policy (
 game_id TEXT PRIMARY KEY NOT NULL REFERENCES tournament_state(game_id) ON DELETE CASCADE,
 cutoff_level INTEGER NOT NULL CHECK(typeof(cutoff_level)='integer' AND cutoff_level BETWEEN 0 AND 100),
 updated_by TEXT NOT NULL CHECK(length(updated_by)>0),
 updated_at INTEGER NOT NULL DEFAULT(unixepoch())
);

CREATE TABLE tournament_state (   game_id TEXT PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,   status TEXT NOT NULL DEFAULT 'setup',   current_level INTEGER NOT NULL DEFAULT 1,   starting_chips INTEGER NOT NULL DEFAULT 10000,   buy_in_amount INTEGER NOT NULL DEFAULT 0,   rebuy_allowed INTEGER NOT NULL DEFAULT 0,   rebuy_levels INTEGER NOT NULL DEFAULT 4,   addon_allowed INTEGER NOT NULL DEFAULT 0,   addon_chips INTEGER NOT NULL DEFAULT 0,   payout_structure TEXT NOT NULL DEFAULT '[]',   total_chips_in_play INTEGER NOT NULL DEFAULT 0,   started_at INTEGER,   level_started_at INTEGER,   paused_elapsed INTEGER NOT NULL DEFAULT 0 );

CREATE TABLE users (   id TEXT PRIMARY KEY,   google_sub TEXT NOT NULL UNIQUE,   email TEXT NOT NULL,   name TEXT NOT NULL,   avatar_url TEXT,   created_at INTEGER NOT NULL DEFAULT (unixepoch()),   plan TEXT NOT NULL DEFAULT 'trial',   trial_started_at INTEGER,   plan_expires_at INTEGER,   stripe_customer_id TEXT,   stripe_subscription_id TEXT );

CREATE TABLE verified_phone_identities (   phone_lookup TEXT PRIMARY KEY,   user_id TEXT NOT NULL UNIQUE REFERENCES users(id),   verified_at INTEGER NOT NULL DEFAULT (unixepoch()) );

CREATE INDEX idx_carryover_game ON paid_carryover(game_id);

CREATE INDEX idx_event_members_user ON event_members(user_id);

CREATE INDEX idx_event_players_event ON event_players(event_id);

CREATE INDEX idx_events_host ON events(host_id);

CREATE INDEX idx_game_member_requests_game ON game_member_requests(game_id,status,created_at);

CREATE UNIQUE INDEX idx_game_member_requests_pending
  ON game_member_requests(game_id,user_id,kind) WHERE status='pending';

CREATE INDEX idx_game_players_user ON game_players(user_id);

CREATE INDEX idx_game_rsvp_guests_game   ON game_rsvp_guests(game_id,updated_at DESC);

CREATE UNIQUE INDEX idx_game_rsvp_guests_seat   ON game_rsvp_guests(game_id,seat_number)   WHERE seat_number IS NOT NULL AND status='yes';

CREATE UNIQUE INDEX idx_game_waitlist_active_offer
  ON game_waitlist(game_id) WHERE status='offered';

CREATE INDEX idx_game_waitlist_queue ON game_waitlist(game_id,status,created_at);

CREATE INDEX idx_games_event ON games(event_id);

CREATE INDEX idx_games_scheduled ON games(scheduled_at);

CREATE UNIQUE INDEX idx_group_phone_contact_pair ON group_phone_contacts(event_id,id);

CREATE UNIQUE INDEX idx_group_phone_contacts_display_name   ON group_phone_contacts(event_id,display_name COLLATE NOCASE);

CREATE INDEX idx_group_phone_contacts_event   ON group_phone_contacts(event_id, display_name);

CREATE INDEX idx_group_phone_invites_contact   ON group_phone_invites(contact_id, expires_at DESC);

CREATE INDEX idx_hand_actions_game ON hand_actions(game_id);

CREATE INDEX idx_hand_actions_hand ON hand_actions(hand_id,created_at);

CREATE INDEX idx_hand_analyses_game ON hand_analyses(game_id);

CREATE INDEX idx_hand_blind_terms_game ON hand_blind_terms(game_id,hand_id);

CREATE INDEX idx_hand_results_game ON hand_results(game_id);

CREATE INDEX idx_hands_game ON hands(game_id,hand_no DESC);

CREATE INDEX idx_host_free_games_game
  ON host_free_first_games(game_id);

CREATE INDEX idx_leaderboard_event ON leaderboard(event_id,total_net DESC);

CREATE UNIQUE INDEX idx_pkr_deletion_open ON pkr_account_deletion_requests(user_id) WHERE status IN ('requested','processing');

CREATE INDEX idx_pkr_deletion_user ON pkr_account_deletion_requests(user_id,requested_at DESC);

CREATE INDEX idx_pkr_financial_actor_events
 ON pkr_financial_actor_events(game_id,id DESC);

CREATE INDEX idx_pkr_financial_audit
  ON game_financial_audit(game_id,user_id,revision);

CREATE INDEX idx_pkr_hand_stack_baselines
  ON hand_stack_baselines(game_id,hand_id);

CREATE INDEX idx_pkr_historical_import_event
 ON pkr_historical_imports(event_id,local_date);

CREATE INDEX idx_pkr_native_oauth_expiry ON pkr_native_oauth_codes(expires_at);

CREATE INDEX idx_pkr_notification_inbox ON pkr_notification_items(user_id,created_at DESC);

CREATE INDEX idx_pkr_notification_room ON pkr_notification_items(event_id,user_id,created_at DESC);

CREATE INDEX idx_pkr_player_revisions
  ON game_player_revisions(game_id,revision);

CREATE INDEX idx_pkr_room_merge_audit ON pkr_room_merge_audit(event_id,created_at);

CREATE INDEX idx_push_event ON push_subscriptions(event_id);

CREATE INDEX idx_push_name ON push_subscriptions(event_id,display_name);

CREATE INDEX idx_push_room_subscriptions_user
  ON push_room_subscriptions (user_id, event_id);

CREATE UNIQUE INDEX idx_room_date_polls_open ON room_date_polls(event_id) WHERE status='open';

CREATE INDEX idx_room_date_polls_room ON room_date_polls(event_id,status,created_at DESC);

CREATE INDEX idx_room_date_votes_option ON room_date_poll_votes(poll_id,option_index);

CREATE INDEX idx_room_expense_splits_member
  ON room_shared_expense_splits(user_id,expense_id);

CREATE INDEX idx_room_expenses_event ON room_shared_expenses(event_id,created_at DESC);

CREATE INDEX idx_room_league_seasons_room ON room_league_seasons(event_id,starts_at DESC);

CREATE INDEX idx_room_player_profiles_updated
  ON room_player_profiles(event_id,updated_at DESC);

CREATE INDEX idx_room_tournament_presets_room
  ON room_tournament_presets(event_id,updated_at DESC);

CREATE INDEX idx_rsvps_game ON game_rsvps(game_id);

CREATE INDEX idx_settlement_confirmation_events_game
  ON settlement_confirmation_events(game_id,created_at DESC);

CREATE INDEX idx_settlement_confirmation_events_transfer
  ON settlement_confirmation_events(transfer_id,created_at DESC);

CREATE INDEX idx_tournament_levels_game ON tournament_levels(game_id,level_num);

CREATE INDEX idx_tournament_rebuys_game ON tournament_rebuys(game_id);

CREATE INDEX idx_transfers_game ON settlement_transfers(game_id);

CREATE INDEX idx_users_google_sub ON users(google_sub);

CREATE TRIGGER trg_phone_rsvp_link_valid BEFORE INSERT ON game_rsvp_member_links WHEN NOT EXISTS (   SELECT 1   FROM game_rsvp_guests g   JOIN games gg ON gg.id = g.game_id   JOIN event_members em     ON em.event_id = gg.event_id    AND em.user_id = NEW.user_id   WHERE g.id = NEW.rsvp_id     AND g.game_id = NEW.game_id ) BEGIN   SELECT RAISE(     ABORT,     'RSVP must belong to a member of the same group and game'   ); END;

CREATE TRIGGER trg_pkr_actor_game_players_delete
AFTER DELETE ON game_players
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(OLD.game_id,'game_players',OLD.user_id,'delete',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=OLD.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=OLD.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=OLD.game_id),json_object('user_id',OLD.user_id,'display_name',OLD.display_name,'buy_ins',OLD.buy_ins,'buy_in_total',OLD.buy_in_total,'cashout',OLD.cashout,'net',OLD.net,'settled_at',OLD.settled_at,'seat_number',OLD.seat_number),NULL);
END;

CREATE TRIGGER trg_pkr_actor_game_players_insert
AFTER INSERT ON game_players
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.game_id,'game_players',NEW.user_id,'insert',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),NULL,json_object('user_id',NEW.user_id,'display_name',NEW.display_name,'buy_ins',NEW.buy_ins,'buy_in_total',NEW.buy_in_total,'cashout',NEW.cashout,'net',NEW.net,'settled_at',NEW.settled_at,'seat_number',NEW.seat_number));
END;

CREATE TRIGGER trg_pkr_actor_game_players_update
AFTER UPDATE ON game_players
WHEN OLD.user_id IS NOT NEW.user_id OR OLD.display_name IS NOT NEW.display_name OR OLD.buy_ins IS NOT NEW.buy_ins OR OLD.buy_in_total IS NOT NEW.buy_in_total OR OLD.cashout IS NOT NEW.cashout OR OLD.net IS NOT NEW.net OR OLD.settled_at IS NOT NEW.settled_at OR OLD.seat_number IS NOT NEW.seat_number
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.game_id,'game_players',NEW.user_id,'update',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),json_object('user_id',OLD.user_id,'display_name',OLD.display_name,'buy_ins',OLD.buy_ins,'buy_in_total',OLD.buy_in_total,'cashout',OLD.cashout,'net',OLD.net,'settled_at',OLD.settled_at,'seat_number',OLD.seat_number),json_object('user_id',NEW.user_id,'display_name',NEW.display_name,'buy_ins',NEW.buy_ins,'buy_in_total',NEW.buy_in_total,'cashout',NEW.cashout,'net',NEW.net,'settled_at',NEW.settled_at,'seat_number',NEW.seat_number));
END;

CREATE TRIGGER trg_pkr_actor_games_delete
AFTER DELETE ON games
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(OLD.id,'games',OLD.id,'delete',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=OLD.id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=OLD.id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=OLD.id),json_object('status',OLD.status,'variance',OLD.variance),NULL);
END;

CREATE TRIGGER trg_pkr_actor_games_insert
AFTER INSERT ON games
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.id,'games',NEW.id,'insert',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.id),NULL,json_object('status',NEW.status,'variance',NEW.variance));
END;

CREATE TRIGGER trg_pkr_actor_games_update
AFTER UPDATE ON games
WHEN OLD.status IS NOT NEW.status OR OLD.variance IS NOT NEW.variance
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.id,'games',NEW.id,'update',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.id),json_object('status',OLD.status,'variance',OLD.variance),json_object('status',NEW.status,'variance',NEW.variance));
END;

CREATE TRIGGER trg_pkr_actor_settlement_transfers_delete
AFTER DELETE ON settlement_transfers
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(OLD.game_id,'settlement_transfers',OLD.id,'delete',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=OLD.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=OLD.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=OLD.game_id),json_object('from_user',OLD.from_user,'to_user',OLD.to_user,'amount',OLD.amount,'status',OLD.status,'paid_at',OLD.paid_at),NULL);
END;

CREATE TRIGGER trg_pkr_actor_settlement_transfers_insert
AFTER INSERT ON settlement_transfers
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.game_id,'settlement_transfers',NEW.id,'insert',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),NULL,json_object('from_user',NEW.from_user,'to_user',NEW.to_user,'amount',NEW.amount,'status',NEW.status,'paid_at',NEW.paid_at));
END;

CREATE TRIGGER trg_pkr_actor_settlement_transfers_update
AFTER UPDATE ON settlement_transfers
WHEN OLD.from_user IS NOT NEW.from_user OR OLD.to_user IS NOT NEW.to_user OR OLD.amount IS NOT NEW.amount OR OLD.status IS NOT NEW.status OR OLD.paid_at IS NOT NEW.paid_at
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.game_id,'settlement_transfers',NEW.id,'update',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),json_object('from_user',OLD.from_user,'to_user',OLD.to_user,'amount',OLD.amount,'status',OLD.status,'paid_at',OLD.paid_at),json_object('from_user',NEW.from_user,'to_user',NEW.to_user,'amount',NEW.amount,'status',NEW.status,'paid_at',NEW.paid_at));
END;

CREATE TRIGGER trg_pkr_actor_tournament_eliminations_delete
AFTER DELETE ON tournament_eliminations
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(OLD.game_id,'tournament_eliminations',OLD.id,'delete',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=OLD.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=OLD.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=OLD.game_id),json_object('player_name',OLD.player_name,'finishing_position',OLD.finishing_position),NULL);
END;

CREATE TRIGGER trg_pkr_actor_tournament_eliminations_insert
AFTER INSERT ON tournament_eliminations
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.game_id,'tournament_eliminations',NEW.id,'insert',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),NULL,json_object('player_name',NEW.player_name,'finishing_position',NEW.finishing_position));
END;

CREATE TRIGGER trg_pkr_actor_tournament_eliminations_update
AFTER UPDATE ON tournament_eliminations
WHEN OLD.player_name IS NOT NEW.player_name OR OLD.finishing_position IS NOT NEW.finishing_position
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.game_id,'tournament_eliminations',NEW.id,'update',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),json_object('player_name',OLD.player_name,'finishing_position',OLD.finishing_position),json_object('player_name',NEW.player_name,'finishing_position',NEW.finishing_position));
END;

CREATE TRIGGER trg_pkr_actor_tournament_rebuys_delete
AFTER DELETE ON tournament_rebuys
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(OLD.game_id,'tournament_rebuys',OLD.id,'delete',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=OLD.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=OLD.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=OLD.game_id),json_object('player_name',OLD.player_name,'type',OLD.type,'chips',OLD.chips,'amount_paid',OLD.amount_paid),NULL);
END;

CREATE TRIGGER trg_pkr_actor_tournament_rebuys_insert
AFTER INSERT ON tournament_rebuys
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.game_id,'tournament_rebuys',NEW.id,'insert',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),NULL,json_object('player_name',NEW.player_name,'type',NEW.type,'chips',NEW.chips,'amount_paid',NEW.amount_paid));
END;

CREATE TRIGGER trg_pkr_actor_tournament_rebuys_update
AFTER UPDATE ON tournament_rebuys
WHEN OLD.player_name IS NOT NEW.player_name OR OLD.type IS NOT NEW.type OR OLD.chips IS NOT NEW.chips OR OLD.amount_paid IS NOT NEW.amount_paid
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.game_id,'tournament_rebuys',NEW.id,'update',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),json_object('player_name',OLD.player_name,'type',OLD.type,'chips',OLD.chips,'amount_paid',OLD.amount_paid),json_object('player_name',NEW.player_name,'type',NEW.type,'chips',NEW.chips,'amount_paid',NEW.amount_paid));
END;

CREATE TRIGGER trg_pkr_actor_tournament_state_delete
AFTER DELETE ON tournament_state
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(OLD.game_id,'tournament_state',OLD.game_id,'delete',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=OLD.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=OLD.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=OLD.game_id),json_object('starting_chips',OLD.starting_chips,'buy_in_amount',OLD.buy_in_amount,'rebuy_allowed',OLD.rebuy_allowed,'rebuy_levels',OLD.rebuy_levels,'addon_allowed',OLD.addon_allowed,'addon_chips',OLD.addon_chips,'payout_structure',OLD.payout_structure),NULL);
END;

CREATE TRIGGER trg_pkr_actor_tournament_state_insert
AFTER INSERT ON tournament_state
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.game_id,'tournament_state',NEW.game_id,'insert',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),NULL,json_object('starting_chips',NEW.starting_chips,'buy_in_amount',NEW.buy_in_amount,'rebuy_allowed',NEW.rebuy_allowed,'rebuy_levels',NEW.rebuy_levels,'addon_allowed',NEW.addon_allowed,'addon_chips',NEW.addon_chips,'payout_structure',NEW.payout_structure));
END;

CREATE TRIGGER trg_pkr_actor_tournament_state_update
AFTER UPDATE ON tournament_state
WHEN OLD.starting_chips IS NOT NEW.starting_chips OR OLD.buy_in_amount IS NOT NEW.buy_in_amount OR OLD.rebuy_allowed IS NOT NEW.rebuy_allowed OR OLD.rebuy_levels IS NOT NEW.rebuy_levels OR OLD.addon_allowed IS NOT NEW.addon_allowed OR OLD.addon_chips IS NOT NEW.addon_chips OR OLD.payout_structure IS NOT NEW.payout_structure
BEGIN
 INSERT INTO pkr_financial_actor_events(game_id,entity_type,entity_id,operation,actor_id,action,request_id,old_json,new_json)
 VALUES(NEW.game_id,'tournament_state',NEW.game_id,'update',(SELECT actor_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),COALESCE((SELECT action FROM pkr_financial_write_context WHERE game_id=NEW.game_id),'unattributed'),(SELECT request_id FROM pkr_financial_write_context WHERE game_id=NEW.game_id),json_object('starting_chips',OLD.starting_chips,'buy_in_amount',OLD.buy_in_amount,'rebuy_allowed',OLD.rebuy_allowed,'rebuy_levels',OLD.rebuy_levels,'addon_allowed',OLD.addon_allowed,'addon_chips',OLD.addon_chips,'payout_structure',OLD.payout_structure),json_object('starting_chips',NEW.starting_chips,'buy_in_amount',NEW.buy_in_amount,'rebuy_allowed',NEW.rebuy_allowed,'rebuy_levels',NEW.rebuy_levels,'addon_allowed',NEW.addon_allowed,'addon_chips',NEW.addon_chips,'payout_structure',NEW.payout_structure));
END;

CREATE TRIGGER trg_pkr_hand_ante_terms_immutable
 BEFORE UPDATE ON hand_ante_terms
 BEGIN SELECT RAISE(ABORT,'Recorded ante terms are immutable'); END;

CREATE TRIGGER trg_pkr_hand_ante_terms_insert
 BEFORE INSERT ON hand_ante_terms
 WHEN NOT EXISTS(SELECT 1 FROM hand_blind_terms t JOIN hands h ON h.id=t.hand_id JOIN games g ON g.id=h.game_id
 WHERE t.hand_id=NEW.hand_id AND t.game_id=NEW.game_id AND h.game_id=NEW.game_id AND h.mode='full' AND h.voided=0 AND g.status='active' AND g.current_hand_no=h.hand_no)
 OR EXISTS(SELECT 1 FROM hand_actions WHERE hand_id=NEW.hand_id)
 OR EXISTS(SELECT 1 FROM hand_results WHERE hand_id=NEW.hand_id)
 BEGIN SELECT RAISE(ABORT,'Ante terms must be recorded before the first hand action'); END;

CREATE TRIGGER trg_pkr_hand_bb_ante_terms_immutable
 BEFORE UPDATE ON hand_bb_ante_terms
 BEGIN SELECT RAISE(ABORT,'Recorded ante convention is immutable'); END;

CREATE TRIGGER trg_pkr_hand_bb_ante_terms_insert
 BEFORE INSERT ON hand_bb_ante_terms
 WHEN NOT EXISTS(SELECT 1 FROM hand_ante_terms t JOIN hands h ON h.id=t.hand_id JOIN games g ON g.id=h.game_id
 WHERE t.hand_id=NEW.hand_id AND t.game_id=NEW.game_id AND h.game_id=NEW.game_id AND h.mode='full' AND h.voided=0 AND g.status='active' AND g.current_hand_no=h.hand_no)
 OR EXISTS(SELECT 1 FROM hand_actions WHERE hand_id=NEW.hand_id)
 OR EXISTS(SELECT 1 FROM hand_results WHERE hand_id=NEW.hand_id)
 BEGIN SELECT RAISE(ABORT,'Ante convention must be recorded before the first hand action'); END;

CREATE TRIGGER trg_pkr_hand_blind_terms_immutable
 BEFORE UPDATE ON hand_blind_terms
 BEGIN SELECT RAISE(ABORT,'Recorded hand terms are immutable'); END;

CREATE TRIGGER trg_pkr_hand_blind_terms_insert
 BEFORE INSERT ON hand_blind_terms
 WHEN NOT EXISTS(SELECT 1 FROM hands h JOIN games g ON g.id=h.game_id
   WHERE h.id=NEW.hand_id AND h.game_id=NEW.game_id AND h.mode='full' AND h.voided=0 AND g.status='active' AND g.current_hand_no=h.hand_no)
 OR EXISTS(SELECT 1 FROM hand_actions WHERE hand_id=NEW.hand_id)
 OR EXISTS(SELECT 1 FROM hand_results WHERE hand_id=NEW.hand_id)
 BEGIN SELECT RAISE(ABORT,'Recorded hand terms must be set at the active hand boundary'); END;

CREATE TRIGGER trg_pkr_history_game_players_delete
BEFORE DELETE ON game_players
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id=OLD.game_id)
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;

CREATE TRIGGER trg_pkr_history_game_players_insert
BEFORE INSERT ON game_players
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id=NEW.game_id)
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;

CREATE TRIGGER trg_pkr_history_game_players_update
BEFORE UPDATE ON game_players
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id IN (OLD.game_id,NEW.game_id))
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;

CREATE TRIGGER trg_pkr_history_games_delete
BEFORE DELETE ON games
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id=OLD.id)
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;

CREATE TRIGGER trg_pkr_history_games_update
BEFORE UPDATE ON games
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id IN (OLD.id,NEW.id))
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;

CREATE TRIGGER trg_pkr_history_provenance_delete
BEFORE DELETE ON pkr_historical_imports BEGIN
 SELECT RAISE(ABORT,'Imported historical provenance is immutable');
END;

CREATE TRIGGER trg_pkr_history_provenance_update
BEFORE UPDATE ON pkr_historical_imports BEGIN
 SELECT RAISE(ABORT,'Imported historical provenance is immutable');
END;

CREATE TRIGGER trg_pkr_history_settlement_notification_settings_delete
BEFORE DELETE ON settlement_notification_settings
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id=OLD.game_id)
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;

CREATE TRIGGER trg_pkr_history_settlement_notification_settings_insert
BEFORE INSERT ON settlement_notification_settings
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id=NEW.game_id)
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;

CREATE TRIGGER trg_pkr_history_settlement_notification_settings_update
BEFORE UPDATE ON settlement_notification_settings
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id IN (OLD.game_id,NEW.game_id))
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;

CREATE TRIGGER trg_pkr_history_settlement_transfers_delete
BEFORE DELETE ON settlement_transfers
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id=OLD.game_id)
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;

CREATE TRIGGER trg_pkr_history_settlement_transfers_insert
BEFORE INSERT ON settlement_transfers
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id=NEW.game_id)
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;

CREATE TRIGGER trg_pkr_history_settlement_transfers_update
BEFORE UPDATE ON settlement_transfers
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id IN (OLD.game_id,NEW.game_id))
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;

CREATE TRIGGER trg_pkr_history_settlements_delete
BEFORE DELETE ON settlements
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id=OLD.game_id)
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;

CREATE TRIGGER trg_pkr_history_settlements_insert
BEFORE INSERT ON settlements
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id=NEW.game_id)
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;

CREATE TRIGGER trg_pkr_history_settlements_update
BEFORE UPDATE ON settlements
WHEN EXISTS (SELECT 1 FROM pkr_historical_imports WHERE game_id IN (OLD.game_id,NEW.game_id))
BEGIN
 SELECT RAISE(ABORT,'Imported historical results require separate audited correction');
END;

CREATE TRIGGER trg_pkr_player_revision_delete
AFTER DELETE ON game_players
BEGIN
  INSERT INTO game_player_revisions(game_id,user_id,revision,updated_at)
  VALUES(OLD.game_id,OLD.user_id,1,unixepoch())
  ON CONFLICT(game_id,user_id) DO UPDATE SET
    revision=revision+1,updated_at=unixepoch();

  INSERT INTO game_financial_audit(
    game_id,user_id,revision,old_buy_ins,new_buy_ins,
    old_buy_in_total,new_buy_in_total,old_cashout,new_cashout,
    old_seat_number,new_seat_number,changed_at
  ) SELECT OLD.game_id,OLD.user_id,revision,
    OLD.buy_ins,NULL,OLD.buy_in_total,NULL,OLD.cashout,NULL,
    OLD.seat_number,NULL,unixepoch()
    FROM game_player_revisions
    WHERE game_id=OLD.game_id AND user_id=OLD.user_id;
END;

CREATE TRIGGER trg_pkr_player_revision_insert
AFTER INSERT ON game_players
BEGIN
  -- A newly registered player starts with revision 1. If an old player ID
  -- is reused, keep the prior revision and increment it to prevent ABA.
  INSERT INTO game_player_revisions(game_id,user_id,revision,updated_at)
  VALUES(NEW.game_id,NEW.user_id,1,unixepoch())
  ON CONFLICT(game_id,user_id) DO UPDATE SET
    revision=revision+1,updated_at=unixepoch();

  INSERT INTO game_financial_audit(
    game_id,user_id,revision,old_buy_ins,new_buy_ins,
    old_buy_in_total,new_buy_in_total,old_cashout,new_cashout,
    old_seat_number,new_seat_number,changed_at
  ) SELECT NEW.game_id,NEW.user_id,revision,
    NULL,NEW.buy_ins,NULL,NEW.buy_in_total,NULL,NEW.cashout,
    NULL,NEW.seat_number,unixepoch()
    FROM game_player_revisions
    WHERE game_id=NEW.game_id AND user_id=NEW.user_id;
END;

CREATE TRIGGER trg_pkr_player_revision_update
AFTER UPDATE OF buy_ins,buy_in_total,cashout,seat_number ON game_players
WHEN OLD.buy_ins IS NOT NEW.buy_ins
  OR OLD.buy_in_total IS NOT NEW.buy_in_total
  OR OLD.cashout IS NOT NEW.cashout
  OR OLD.seat_number IS NOT NEW.seat_number
BEGIN
  INSERT INTO game_player_revisions(game_id,user_id,revision,updated_at)
  VALUES(NEW.game_id,NEW.user_id,1,unixepoch())
  ON CONFLICT(game_id,user_id) DO UPDATE SET
    revision=revision+1,updated_at=unixepoch();
  INSERT INTO game_financial_audit(
    game_id,user_id,revision,old_buy_ins,new_buy_ins,
    old_buy_in_total,new_buy_in_total,old_cashout,new_cashout,
    old_seat_number,new_seat_number,changed_at
  ) SELECT NEW.game_id,NEW.user_id,revision,
    OLD.buy_ins,NEW.buy_ins,OLD.buy_in_total,NEW.buy_in_total,
    OLD.cashout,NEW.cashout,OLD.seat_number,NEW.seat_number,
    unixepoch() FROM game_player_revisions
  WHERE game_id=NEW.game_id AND user_id=NEW.user_id;
END;

CREATE TRIGGER trg_pkr_registration_policy_insert
 BEFORE INSERT ON tournament_registration_policy
 WHEN NOT EXISTS(SELECT 1 FROM tournament_state t WHERE t.game_id=NEW.game_id AND t.status='setup')
 OR (NEW.cutoff_level<>0 AND NOT EXISTS(SELECT 1 FROM tournament_levels l WHERE l.game_id=NEW.game_id AND l.level_num=NEW.cutoff_level AND l.is_break=0))
 BEGIN SELECT RAISE(ABORT,'Registration policy must be set before tournament start'); END;

CREATE TRIGGER trg_pkr_registration_policy_update
 BEFORE UPDATE ON tournament_registration_policy
 WHEN OLD.game_id<>NEW.game_id OR NOT EXISTS(SELECT 1 FROM tournament_state t WHERE t.game_id=NEW.game_id AND t.status='setup')
 OR (NEW.cutoff_level<>0 AND NOT EXISTS(SELECT 1 FROM tournament_levels l WHERE l.game_id=NEW.game_id AND l.level_num=NEW.cutoff_level AND l.is_break=0))
 BEGIN SELECT RAISE(ABORT,'Registration policy is locked after tournament start'); END;

CREATE TRIGGER trg_rsvp_host_seat_insert BEFORE INSERT ON game_players WHEN NEW.seat_number IS NOT NULL   AND EXISTS(     SELECT 1 FROM game_rsvp_guests     WHERE game_id=NEW.game_id       AND seat_number=NEW.seat_number       AND status='yes'       AND display_name COLLATE NOCASE <> NEW.display_name COLLATE NOCASE   ) BEGIN   SELECT RAISE(ABORT,'Seat is reserved by another RSVP'); END;

CREATE TRIGGER trg_rsvp_host_seat_update BEFORE UPDATE OF seat_number,display_name ON game_players WHEN NEW.seat_number IS NOT NULL   AND EXISTS(     SELECT 1 FROM game_rsvp_guests     WHERE game_id=NEW.game_id       AND seat_number=NEW.seat_number       AND status='yes'       AND display_name COLLATE NOCASE <> NEW.display_name COLLATE NOCASE   ) BEGIN   SELECT RAISE(ABORT,'Seat is reserved by another RSVP'); END;

CREATE TRIGGER trg_rsvp_reserve_vacant_insert BEFORE INSERT ON game_rsvp_guests WHEN NEW.status='yes' AND NEW.seat_number IS NOT NULL   AND EXISTS(     SELECT 1 FROM game_players     WHERE game_id=NEW.game_id AND seat_number=NEW.seat_number   ) BEGIN   SELECT RAISE(ABORT,'RSVP seat is already assigned'); END;

CREATE TRIGGER trg_rsvp_reserve_vacant_update BEFORE UPDATE OF seat_number,status ON game_rsvp_guests WHEN NEW.status='yes' AND NEW.seat_number IS NOT NULL   AND EXISTS(     SELECT 1 FROM game_players     WHERE game_id=NEW.game_id AND seat_number=NEW.seat_number   ) BEGIN   SELECT RAISE(ABORT,'RSVP seat is already assigned'); END;
