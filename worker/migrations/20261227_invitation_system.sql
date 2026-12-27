-- PKR unified invitations. Additive staging-first, deliberately disabled.
-- Apply only after backup and rehearsal. No historical user, game or money rows rewritten.
CREATE TABLE IF NOT EXISTS pkr_invitation_policy (
  id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1))
);
INSERT OR IGNORE INTO pkr_invitation_policy(id,enabled) VALUES(1,0);
CREATE TABLE IF NOT EXISTS pkr_invitations (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  game_id TEXT REFERENCES games(id) ON DELETE CASCADE,
  issued_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope TEXT NOT NULL CHECK(scope IN ('club','game','both')),
  role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('member','cohost')),
  audience TEXT NOT NULL CHECK(audience IN ('account','email','phone','group')),
  recipient_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  recipient_email TEXT,
  recipient_phone_cipher TEXT,
  recipient_phone_lookup TEXT,
  recipient_name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  request_key TEXT NOT NULL,
  max_uses INTEGER NOT NULL CHECK(max_uses BETWEEN 1 AND 50),
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  share_count INTEGER NOT NULL DEFAULT 0,
  last_shared_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(event_id,issued_by,request_key),
  CHECK((scope='club' AND game_id IS NULL) OR (scope IN ('game','both') AND game_id IS NOT NULL)),
  CHECK((scope='club' AND audience<>'group') OR role='member'),
  CHECK((audience='group' AND max_uses BETWEEN 1 AND 50) OR (audience<>'group' AND max_uses=1)),
  CHECK((audience='account' AND recipient_id IS NOT NULL) OR (audience='email' AND recipient_email IS NOT NULL)
     OR (audience='phone' AND recipient_phone_cipher IS NOT NULL AND recipient_phone_lookup IS NOT NULL) OR audience='group')
);
CREATE INDEX IF NOT EXISTS idx_pkr_invites_club ON pkr_invitations(event_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pkr_invites_game ON pkr_invitations(game_id,expires_at);
CREATE TABLE IF NOT EXISTS pkr_invitation_claims (
  invitation_id TEXT NOT NULL REFERENCES pkr_invitations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('pending','accepted','declined')),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  decided_at INTEGER,
  decided_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY(invitation_id,user_id)
);
CREATE INDEX IF NOT EXISTS idx_pkr_claims_user ON pkr_invitation_claims(user_id,status);
CREATE TABLE IF NOT EXISTS pkr_game_invite_access (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invitation_id TEXT NOT NULL REFERENCES pkr_invitations(id) ON DELETE CASCADE,
  granted_at INTEGER NOT NULL DEFAULT (unixepoch()),
  revoked_at INTEGER,
  PRIMARY KEY(game_id,user_id)
);
CREATE TABLE IF NOT EXISTS pkr_invitation_activity (
  id TEXT PRIMARY KEY,
  invitation_id TEXT NOT NULL REFERENCES pkr_invitations(id) ON DELETE CASCADE,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL CHECK(action IN ('created','share_initiated','requested','approved','accepted','declined','revoked','game_access_revoked')),
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_pkr_invite_activity ON pkr_invitation_activity(invitation_id,created_at DESC);
-- New or returning phone-only account claims. Phone ownership is NOT verified.
-- The host must explicitly recognise the person; a forwarded URL is insufficient.
CREATE TABLE IF NOT EXISTS pkr_invitation_phone_accounts (
 event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 phone_lookup TEXT NOT NULL,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 created_at INTEGER NOT NULL DEFAULT (unixepoch()),
 PRIMARY KEY(event_id,phone_lookup)
);
CREATE TABLE IF NOT EXISTS pkr_invitation_phone_claims (
 invitation_id TEXT PRIMARY KEY REFERENCES pkr_invitations(id) ON DELETE CASCADE,
 device_hash TEXT NOT NULL UNIQUE,
 account_id TEXT NOT NULL,
 phone_lookup TEXT NOT NULL,
 requested_name TEXT NOT NULL CHECK(length(requested_name) BETWEEN 2 AND 60),
 recovery INTEGER NOT NULL CHECK(recovery IN (0,1)),
 status TEXT NOT NULL CHECK(status IN ('pending','approved','declined','completed')),
 created_at INTEGER NOT NULL DEFAULT (unixepoch()),
 decided_by TEXT REFERENCES users(id) ON DELETE SET NULL,
 decided_at INTEGER,
 completed_at INTEGER
);
CREATE TRIGGER IF NOT EXISTS pkr_phone_request_guard BEFORE INSERT ON pkr_invitation_phone_claims
WHEN NEW.status<>'pending' OR NOT EXISTS(
 SELECT 1 FROM pkr_invitations i JOIN events e ON e.id=i.event_id
 WHERE i.id=NEW.invitation_id AND i.audience='phone' AND i.recipient_phone_lookup=NEW.phone_lookup AND i.revoked_at IS NULL AND i.expires_at>unixepoch()
 AND e.status='active' AND (i.game_id IS NULL OR EXISTS(SELECT 1 FROM games g WHERE g.id=i.game_id AND g.event_id=i.event_id AND g.status IN ('scheduled','lobby')))
 AND NOT EXISTS(SELECT 1 FROM pkr_invitation_claims c WHERE c.invitation_id=i.id AND c.status IN ('pending','accepted'))
 AND ((NEW.recovery=1 AND i.recipient_id=NEW.account_id AND EXISTS(SELECT 1 FROM users u WHERE u.id=NEW.account_id AND u.email='' AND u.google_sub LIKE 'approval:%'))
 OR (NEW.recovery=0 AND i.recipient_id IS NULL AND NOT EXISTS(SELECT 1 FROM users u WHERE u.id=NEW.account_id)))
 AND NOT EXISTS(SELECT 1 FROM pkr_invitation_phone_accounts a WHERE a.event_id=i.event_id AND a.phone_lookup=NEW.phone_lookup AND a.user_id<>NEW.account_id)
 AND NOT EXISTS(SELECT 1 FROM group_phone_contacts a WHERE a.event_id=i.event_id AND a.phone_lookup=NEW.phone_lookup AND a.user_id IS NOT NULL AND a.user_id<>NEW.account_id)
)
BEGIN SELECT RAISE(ABORT,'Phone invitation request unavailable'); END;
CREATE TRIGGER IF NOT EXISTS pkr_phone_decision_guard BEFORE UPDATE OF status ON pkr_invitation_phone_claims
WHEN OLD.status<>NEW.status AND (
 (OLD.status='pending' AND NEW.status IN ('approved','declined') AND NOT EXISTS(
 SELECT 1 FROM pkr_invitations i JOIN event_members em ON em.event_id=i.event_id AND em.user_id=NEW.decided_by AND em.role='host'
 JOIN events e ON e.id=i.event_id WHERE i.id=NEW.invitation_id AND e.status='active' AND i.revoked_at IS NULL AND i.expires_at>unixepoch()
 AND (i.game_id IS NULL OR EXISTS(SELECT 1 FROM games g WHERE g.id=i.game_id AND g.event_id=i.event_id AND g.status IN ('scheduled','lobby')))
 )) OR (OLD.status='approved' AND NEW.status='completed' AND NOT EXISTS(
 SELECT 1 FROM pkr_invitations i JOIN events e ON e.id=i.event_id WHERE i.id=NEW.invitation_id AND e.status='active' AND i.revoked_at IS NULL AND i.expires_at>unixepoch()
 AND (i.game_id IS NULL OR EXISTS(SELECT 1 FROM games g WHERE g.id=i.game_id AND g.event_id=i.event_id AND g.status IN ('scheduled','lobby')))
 AND NOT EXISTS(SELECT 1 FROM pkr_invitation_claims c WHERE c.invitation_id=i.id AND c.status IN ('pending','accepted'))
 AND ((NEW.recovery=1 AND i.recipient_id=NEW.account_id AND EXISTS(SELECT 1 FROM users u WHERE u.id=NEW.account_id AND u.email='' AND u.google_sub LIKE 'approval:%'))
 OR (NEW.recovery=0 AND i.recipient_id IS NULL AND NOT EXISTS(SELECT 1 FROM users u WHERE u.id=NEW.account_id)))
 AND NOT EXISTS(SELECT 1 FROM pkr_invitation_phone_accounts a WHERE a.event_id=i.event_id AND a.phone_lookup=NEW.phone_lookup AND a.user_id<>NEW.account_id)
 AND NOT EXISTS(SELECT 1 FROM group_phone_contacts a WHERE a.event_id=i.event_id AND a.phone_lookup=NEW.phone_lookup AND a.user_id IS NOT NULL AND a.user_id<>NEW.account_id)
 )) OR NOT ((OLD.status='pending' AND NEW.status IN ('approved','declined')) OR (OLD.status='approved' AND NEW.status='completed'))
)
BEGIN SELECT RAISE(ABORT,'Phone invitation decision unavailable'); END;
-- Completion is one atomic D1 statement. A lost response cannot create a
-- second account; recovery always uses the saved original account ID.
CREATE TRIGGER IF NOT EXISTS pkr_phone_cleanup AFTER DELETE ON users
BEGIN DELETE FROM pkr_invitation_phone_claims WHERE account_id=OLD.id; END;
CREATE TRIGGER IF NOT EXISTS pkr_phone_complete AFTER UPDATE OF status ON pkr_invitation_phone_claims
WHEN OLD.status='approved' AND NEW.status='completed'
BEGIN
 INSERT INTO users(id,google_sub,email,name,plan,trial_started_at)
 SELECT NEW.account_id,'approval:'||NEW.account_id,'',NEW.requested_name,'trial',unixepoch() WHERE NEW.recovery=0;
 INSERT INTO pkr_invitation_phone_accounts(event_id,phone_lookup,user_id)
 SELECT i.event_id,NEW.phone_lookup,NEW.account_id FROM pkr_invitations i WHERE i.id=NEW.invitation_id
 ON CONFLICT(event_id,phone_lookup) DO NOTHING;
 INSERT INTO pkr_invitation_claims(invitation_id,user_id,status,decided_at,decided_by)
 VALUES(NEW.invitation_id,NEW.account_id,'accepted',NEW.decided_at,NEW.decided_by);
END;

-- Every insert must be made by the actual club host; enforce game ownership in the database.
CREATE TRIGGER IF NOT EXISTS pkr_invite_scope_insert
BEFORE INSERT ON pkr_invitations WHEN NOT EXISTS (
 SELECT 1 FROM events e JOIN event_members m ON m.event_id=e.id AND m.user_id=NEW.issued_by AND m.role='host'
 WHERE e.id=NEW.event_id AND e.status='active'
 AND (NEW.game_id IS NULL OR EXISTS(SELECT 1 FROM games g WHERE g.id=NEW.game_id AND g.event_id=e.id AND g.status IN ('scheduled','lobby')))
)
BEGIN SELECT RAISE(ABORT,'Invalid invitation scope'); END;
-- Both the first claim and later host approval must be valid at the actual write.
CREATE TRIGGER IF NOT EXISTS pkr_invite_claim_insert
BEFORE INSERT ON pkr_invitation_claims WHEN NOT EXISTS (
 SELECT 1 FROM pkr_invitations i JOIN events e ON e.id=i.event_id JOIN users u ON u.id=NEW.user_id
 WHERE i.id=NEW.invitation_id AND e.status='active' AND i.revoked_at IS NULL AND i.expires_at>unixepoch()
 AND (i.game_id IS NULL OR EXISTS(SELECT 1 FROM games g WHERE g.id=i.game_id AND g.event_id=i.event_id AND g.status IN ('scheduled','lobby')))
 AND (i.recipient_id IS NULL OR i.recipient_id=NEW.user_id)
 AND (i.audience<>'phone' OR (
 NOT EXISTS(SELECT 1 FROM pkr_invitation_phone_accounts a WHERE a.event_id=i.event_id AND a.phone_lookup=i.recipient_phone_lookup AND a.user_id<>NEW.user_id)
 AND NOT EXISTS(SELECT 1 FROM group_phone_contacts a WHERE a.event_id=i.event_id AND a.phone_lookup=i.recipient_phone_lookup AND a.user_id IS NOT NULL AND a.user_id<>NEW.user_id)
 ))
 AND (i.audience<>'email' OR lower(trim(u.email))=i.recipient_email)
 AND (NOT EXISTS(SELECT 1 FROM pkr_invitation_phone_claims p WHERE p.invitation_id=i.id AND p.status IN ('pending','approved'))
 OR EXISTS(SELECT 1 FROM pkr_invitation_phone_claims p WHERE p.invitation_id=i.id AND p.status='completed' AND p.account_id=NEW.user_id))
 AND (NEW.status='pending' OR (NEW.status='accepted' AND i.recipient_id=NEW.user_id AND i.audience='account')
 OR (NEW.status='accepted' AND i.audience='phone' AND EXISTS(SELECT 1 FROM pkr_invitation_phone_claims p WHERE p.invitation_id=i.id AND p.status='completed' AND p.account_id=NEW.user_id AND p.decided_by=NEW.decided_by)))
 AND (SELECT count(*) FROM pkr_invitation_claims c WHERE c.invitation_id=i.id AND c.status='accepted')<i.max_uses
 AND (SELECT count(*) FROM pkr_invitation_claims c WHERE c.invitation_id=i.id AND c.status='pending')<100
)
BEGIN SELECT RAISE(ABORT,'Invitation unavailable or recipient mismatch'); END;
CREATE TRIGGER IF NOT EXISTS pkr_invite_claim_decision
BEFORE UPDATE OF status ON pkr_invitation_claims WHEN NEW.status<>OLD.status AND (
 OLD.status<>'pending' OR NEW.status NOT IN ('accepted','declined') OR NOT EXISTS (
 SELECT 1 FROM pkr_invitations i JOIN events e ON e.id=i.event_id
 JOIN event_members m ON m.event_id=i.event_id AND m.user_id=NEW.decided_by AND m.role='host'
 JOIN users u ON u.id=NEW.user_id
 WHERE i.id=NEW.invitation_id AND e.status='active' AND i.revoked_at IS NULL AND i.expires_at>unixepoch()
 AND (i.game_id IS NULL OR EXISTS(SELECT 1 FROM games g WHERE g.id=i.game_id AND g.event_id=i.event_id AND g.status IN ('scheduled','lobby')))
 AND (i.recipient_id IS NULL OR i.recipient_id=NEW.user_id)
 AND (i.audience<>'phone' OR (
 NOT EXISTS(SELECT 1 FROM pkr_invitation_phone_accounts a WHERE a.event_id=i.event_id AND a.phone_lookup=i.recipient_phone_lookup AND a.user_id<>NEW.user_id)
 AND NOT EXISTS(SELECT 1 FROM group_phone_contacts a WHERE a.event_id=i.event_id AND a.phone_lookup=i.recipient_phone_lookup AND a.user_id IS NOT NULL AND a.user_id<>NEW.user_id)
 ))
 AND (i.audience<>'email' OR lower(trim(u.email))=i.recipient_email)
 AND (NEW.status='declined' OR (SELECT count(*) FROM pkr_invitation_claims c WHERE c.invitation_id=i.id AND c.status='accepted')<i.max_uses)
 ))
BEGIN SELECT RAISE(ABORT,'Invitation decision no longer valid'); END;
-- Acceptance, membership and game grant are in the same SQLite transaction.
-- Never silently promote an existing member, or grant club access to a game-only guest.
CREATE TRIGGER IF NOT EXISTS pkr_invite_grant_insert
AFTER INSERT ON pkr_invitation_claims WHEN NEW.status='accepted'
BEGIN
 INSERT INTO event_members(event_id,user_id,role)
 SELECT i.event_id,NEW.user_id,i.role FROM pkr_invitations i WHERE i.id=NEW.invitation_id AND i.scope IN ('club','both')
 ON CONFLICT(event_id,user_id) DO NOTHING;
 INSERT INTO pkr_game_invite_access(game_id,user_id,invitation_id)
 SELECT i.game_id,NEW.user_id,i.id FROM pkr_invitations i WHERE i.id=NEW.invitation_id AND i.scope='game'
 ON CONFLICT(game_id,user_id) DO UPDATE SET invitation_id=excluded.invitation_id,granted_at=unixepoch(),revoked_at=NULL;
 INSERT INTO pkr_invitation_phone_accounts(event_id,phone_lookup,user_id)
 SELECT i.event_id,i.recipient_phone_lookup,NEW.user_id FROM pkr_invitations i WHERE i.id=NEW.invitation_id AND i.audience='phone'
 ON CONFLICT(event_id,phone_lookup) DO NOTHING;
END;
CREATE TRIGGER IF NOT EXISTS pkr_invite_grant_update
AFTER UPDATE OF status ON pkr_invitation_claims WHEN NEW.status='accepted' AND OLD.status='pending'
BEGIN
 INSERT INTO event_members(event_id,user_id,role)
 SELECT i.event_id,NEW.user_id,i.role FROM pkr_invitations i WHERE i.id=NEW.invitation_id AND i.scope IN ('club','both')
 ON CONFLICT(event_id,user_id) DO NOTHING;
 INSERT INTO pkr_game_invite_access(game_id,user_id,invitation_id)
 SELECT i.game_id,NEW.user_id,i.id FROM pkr_invitations i WHERE i.id=NEW.invitation_id AND i.scope='game'
 ON CONFLICT(game_id,user_id) DO UPDATE SET invitation_id=excluded.invitation_id,granted_at=unixepoch(),revoked_at=NULL;
 INSERT INTO pkr_invitation_phone_accounts(event_id,phone_lookup,user_id)
 SELECT i.event_id,i.recipient_phone_lookup,NEW.user_id FROM pkr_invitations i WHERE i.id=NEW.invitation_id AND i.audience='phone'
 ON CONFLICT(event_id,phone_lookup) DO NOTHING;
END;
CREATE TRIGGER IF NOT EXISTS pkr_invite_member_removed
AFTER DELETE ON event_members WHEN (SELECT enabled FROM pkr_invitation_policy WHERE id=1)=1
BEGIN
 UPDATE pkr_game_invite_access SET revoked_at=unixepoch() WHERE user_id=OLD.user_id AND revoked_at IS NULL
 AND game_id IN (SELECT id FROM games WHERE event_id=OLD.event_id);
 UPDATE game_waitlist SET status='withdrawn',updated_at=unixepoch() WHERE user_id=OLD.user_id
 AND status IN ('waiting','offered') AND game_id IN (SELECT id FROM games WHERE event_id=OLD.event_id);
 UPDATE game_rsvp_guests SET status='no',arrival_option='not-coming',choice_value='not-coming',seat_number=NULL,updated_at=unixepoch()
 WHERE id IN(SELECT l.rsvp_id FROM game_rsvp_member_links l JOIN games g ON g.id=l.game_id
 WHERE g.event_id=OLD.event_id AND g.status IN ('scheduled','lobby') AND l.user_id=OLD.user_id);
END;
-- Existing account-to-RSVP links remain authoritative. A one-game access
-- grant may own an RSVP without broadening any club endpoint's permissions.
DROP TRIGGER IF EXISTS trg_phone_rsvp_link_valid;
CREATE TRIGGER trg_phone_rsvp_link_valid BEFORE INSERT ON game_rsvp_member_links
WHEN NOT EXISTS(
 SELECT 1 FROM game_rsvp_guests r JOIN games g ON g.id=r.game_id
 WHERE r.id=NEW.rsvp_id AND r.game_id=NEW.game_id
 AND (EXISTS(SELECT 1 FROM event_members em WHERE em.event_id=g.event_id AND em.user_id=NEW.user_id)
 OR ((SELECT enabled FROM pkr_invitation_policy WHERE id=1)=1 AND EXISTS(
 SELECT 1 FROM pkr_game_invite_access a WHERE a.game_id=g.id AND a.user_id=NEW.user_id AND a.revoked_at IS NULL)))
)
BEGIN SELECT RAISE(ABORT,'RSVP must belong to an authorised account for this game'); END;
-- Include unassigned confirmations as well as seated players. Legacy names
-- are used only to avoid double-counting existing unlinked historical rows.
CREATE VIEW IF NOT EXISTS pkr_invitation_capacity AS
SELECT g.id AS game_id,g.seats,
 (SELECT count(*) FROM game_players p WHERE p.game_id=g.id)
 + (SELECT count(*) FROM game_rsvp_guests r LEFT JOIN game_rsvp_member_links l ON l.rsvp_id=r.id
    WHERE r.game_id=g.id AND r.status='yes' AND NOT EXISTS(SELECT 1 FROM game_players p WHERE p.game_id=g.id
      AND ((l.user_id IS NOT NULL AND p.user_id=l.user_id) OR (l.user_id IS NULL AND lower(trim(p.display_name))=lower(trim(r.display_name))))))
 + (SELECT count(*) FROM game_rsvps r WHERE r.game_id=g.id AND r.status='yes'
    AND NOT EXISTS(SELECT 1 FROM game_rsvp_guests n WHERE n.game_id=g.id AND lower(trim(n.display_name))=lower(trim(r.display_name)))
    AND NOT EXISTS(SELECT 1 FROM game_players p WHERE p.game_id=g.id AND lower(trim(p.display_name))=lower(trim(r.display_name)))) AS filled
FROM games g;
CREATE TRIGGER IF NOT EXISTS pkr_invite_capacity_rsvp_insert BEFORE INSERT ON game_rsvp_guests
WHEN (SELECT enabled FROM pkr_invitation_policy WHERE id=1)=1 AND NEW.status='yes'
 AND EXISTS(SELECT 1 FROM games WHERE id=NEW.game_id AND status IN ('scheduled','lobby'))
 AND EXISTS(SELECT 1 FROM pkr_invitation_capacity WHERE game_id=NEW.game_id AND filled>=seats)
 AND NOT EXISTS(SELECT 1 FROM game_players WHERE game_id=NEW.game_id AND lower(trim(display_name))=lower(trim(NEW.display_name)))
 AND NOT EXISTS(SELECT 1 FROM game_rsvps WHERE game_id=NEW.game_id AND status='yes' AND lower(trim(display_name))=lower(trim(NEW.display_name)))
BEGIN SELECT RAISE(ABORT,'INVITATION_CAPACITY_FULL'); END;
CREATE TRIGGER IF NOT EXISTS pkr_invite_capacity_rsvp_update BEFORE UPDATE OF status ON game_rsvp_guests
WHEN (SELECT enabled FROM pkr_invitation_policy WHERE id=1)=1 AND NEW.status='yes' AND OLD.status<>'yes'
 AND EXISTS(SELECT 1 FROM games WHERE id=NEW.game_id AND status IN ('scheduled','lobby'))
 AND EXISTS(SELECT 1 FROM pkr_invitation_capacity WHERE game_id=NEW.game_id AND filled>=seats)
 AND NOT EXISTS(SELECT 1 FROM game_players WHERE game_id=NEW.game_id AND lower(trim(display_name))=lower(trim(NEW.display_name)))
BEGIN SELECT RAISE(ABORT,'INVITATION_CAPACITY_FULL'); END;
CREATE TRIGGER IF NOT EXISTS pkr_invite_capacity_host_insert BEFORE INSERT ON game_players
WHEN (SELECT enabled FROM pkr_invitation_policy WHERE id=1)=1
 AND EXISTS(SELECT 1 FROM games WHERE id=NEW.game_id AND status IN ('scheduled','lobby'))
 AND EXISTS(SELECT 1 FROM pkr_invitation_capacity WHERE game_id=NEW.game_id AND filled>=seats)
 AND NOT EXISTS(SELECT 1 FROM game_rsvp_guests r LEFT JOIN game_rsvp_member_links l ON l.rsvp_id=r.id
 WHERE r.game_id=NEW.game_id AND r.status='yes' AND ((l.user_id=NEW.user_id) OR (l.user_id IS NULL AND lower(trim(r.display_name))=lower(trim(NEW.display_name)))))
 AND NOT EXISTS(SELECT 1 FROM game_rsvps WHERE game_id=NEW.game_id AND status='yes' AND lower(trim(display_name))=lower(trim(NEW.display_name)))
BEGIN SELECT RAISE(ABORT,'INVITATION_CAPACITY_FULL'); END;

-- No name-only host seating may take an already account-bound RSVP.
CREATE TRIGGER IF NOT EXISTS pkr_invite_seat_identity_insert BEFORE INSERT ON game_players
WHEN (SELECT enabled FROM pkr_invitation_policy WHERE id=1)=1
 AND EXISTS(SELECT 1 FROM games WHERE id=NEW.game_id AND status IN ('scheduled','lobby'))
 AND EXISTS(SELECT 1 FROM game_rsvp_guests r JOIN game_rsvp_member_links l ON l.rsvp_id=r.id
 WHERE r.game_id=NEW.game_id AND r.status='yes' AND lower(trim(r.display_name))=lower(trim(NEW.display_name)) AND l.user_id<>NEW.user_id)
BEGIN SELECT RAISE(ABORT,'INVITATION_IDENTITY_CONFLICT'); END;
CREATE TRIGGER IF NOT EXISTS pkr_invite_seat_identity_update BEFORE UPDATE OF user_id,display_name ON game_players
WHEN (SELECT enabled FROM pkr_invitation_policy WHERE id=1)=1
 AND EXISTS(SELECT 1 FROM games WHERE id=NEW.game_id AND status IN ('scheduled','lobby'))
 AND EXISTS(SELECT 1 FROM game_rsvp_guests r JOIN game_rsvp_member_links l ON l.rsvp_id=r.id
 WHERE r.game_id=NEW.game_id AND r.status='yes' AND lower(trim(r.display_name))=lower(trim(NEW.display_name)) AND l.user_id<>NEW.user_id)
BEGIN SELECT RAISE(ABORT,'INVITATION_IDENTITY_CONFLICT'); END;
CREATE TRIGGER IF NOT EXISTS pkr_invite_match_identity BEFORE INSERT ON game_rsvp_member_links
WHEN (SELECT enabled FROM pkr_invitation_policy WHERE id=1)=1
 AND EXISTS(SELECT 1 FROM game_rsvp_guests r JOIN game_players p ON p.game_id=r.game_id
 WHERE r.id=NEW.rsvp_id AND lower(trim(p.display_name))=lower(trim(r.display_name)) AND p.user_id<>NEW.user_id)
BEGIN SELECT RAISE(ABORT,'INVITATION_IDENTITY_CONFLICT'); END;
