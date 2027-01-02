-- Batch 4 optional, additive membership audit. Rehearse on disposable copies
-- before applying to an isolated staging database. Do not enable automatically.
-- No historical joins, actors or removals are fabricated.
CREATE TABLE IF NOT EXISTS pkr_member_audit_policy (
 id INTEGER PRIMARY KEY CHECK(id=1),
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
 installed_at INTEGER NOT NULL DEFAULT (unixepoch())
);
INSERT OR IGNORE INTO pkr_member_audit_policy(id,enabled) VALUES(1,0);
CREATE TABLE IF NOT EXISTS pkr_member_audit_context (
 event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 request_id TEXT NOT NULL UNIQUE,
 PRIMARY KEY(event_id,user_id)
);
CREATE TABLE IF NOT EXISTS pkr_member_audit_events (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
 old_role TEXT CHECK(old_role IN ('host','cohost','member')),
 new_role TEXT CHECK(new_role IN ('host','cohost','member')),
 action TEXT NOT NULL CHECK(action IN ('joined','restored','archived','role_changed')),
 source TEXT NOT NULL CHECK(source IN ('host_review','existing_membership_flow')),
 request_id TEXT UNIQUE,
 created_at INTEGER NOT NULL DEFAULT (unixepoch()),
 CHECK((action IN ('joined','restored') AND old_role IS NULL AND new_role IS NOT NULL) OR
 (action='archived' AND old_role IS NOT NULL AND new_role IS NULL) OR
 (action='role_changed' AND old_role IS NOT NULL AND new_role IS NOT NULL AND old_role<>new_role))
);
CREATE INDEX IF NOT EXISTS idx_pkr_member_audit_target ON pkr_member_audit_events(event_id,user_id,id DESC);
CREATE INDEX IF NOT EXISTS idx_pkr_member_audit_club ON pkr_member_audit_events(event_id,id DESC);
CREATE TRIGGER IF NOT EXISTS pkr_member_audit_insert AFTER INSERT ON event_members
WHEN EXISTS(SELECT 1 FROM events WHERE id=NEW.event_id) AND EXISTS(SELECT 1 FROM users WHERE id=NEW.user_id)
BEGIN
 INSERT INTO pkr_member_audit_events(event_id,user_id,actor_id,old_role,new_role,action,source,request_id)
 VALUES(NEW.event_id,NEW.user_id,
 (SELECT actor_id FROM pkr_member_audit_context WHERE event_id=NEW.event_id AND user_id=NEW.user_id),
 NULL,NEW.role,
 CASE WHEN EXISTS(SELECT 1 FROM pkr_member_audit_events WHERE event_id=NEW.event_id AND user_id=NEW.user_id AND action='archived') THEN 'restored' ELSE 'joined' END,
 CASE WHEN EXISTS(SELECT 1 FROM pkr_member_audit_context WHERE event_id=NEW.event_id AND user_id=NEW.user_id) THEN 'host_review' ELSE 'existing_membership_flow' END,
 (SELECT request_id FROM pkr_member_audit_context WHERE event_id=NEW.event_id AND user_id=NEW.user_id));
END;
CREATE TRIGGER IF NOT EXISTS pkr_member_audit_delete AFTER DELETE ON event_members
WHEN EXISTS(SELECT 1 FROM events WHERE id=OLD.event_id) AND EXISTS(SELECT 1 FROM users WHERE id=OLD.user_id)
BEGIN
 INSERT INTO pkr_member_audit_events(event_id,user_id,actor_id,old_role,new_role,action,source,request_id)
 VALUES(OLD.event_id,OLD.user_id,
 (SELECT actor_id FROM pkr_member_audit_context WHERE event_id=OLD.event_id AND user_id=OLD.user_id),
 OLD.role,NULL,'archived',
 CASE WHEN EXISTS(SELECT 1 FROM pkr_member_audit_context WHERE event_id=OLD.event_id AND user_id=OLD.user_id) THEN 'host_review' ELSE 'existing_membership_flow' END,
 (SELECT request_id FROM pkr_member_audit_context WHERE event_id=OLD.event_id AND user_id=OLD.user_id));
END;
CREATE TRIGGER IF NOT EXISTS pkr_member_audit_role AFTER UPDATE OF role ON event_members
WHEN OLD.role<>NEW.role
BEGIN
 INSERT INTO pkr_member_audit_events(event_id,user_id,actor_id,old_role,new_role,action,source,request_id)
 VALUES(NEW.event_id,NEW.user_id,
 (SELECT actor_id FROM pkr_member_audit_context WHERE event_id=NEW.event_id AND user_id=NEW.user_id),
 OLD.role,NEW.role,'role_changed',
 CASE WHEN EXISTS(SELECT 1 FROM pkr_member_audit_context WHERE event_id=NEW.event_id AND user_id=NEW.user_id) THEN 'host_review' ELSE 'existing_membership_flow' END,
 (SELECT request_id FROM pkr_member_audit_context WHERE event_id=NEW.event_id AND user_id=NEW.user_id));
END;
