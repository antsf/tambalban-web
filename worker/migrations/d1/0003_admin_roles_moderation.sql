-- Additive Web administration metadata; never alters the shared core tables.
PRAGMA foreign_keys = ON;

CREATE TABLE user_access (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
    admin_login_verified_at TEXT,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
INSERT INTO user_access (user_id) SELECT id FROM users;
CREATE INDEX idx_user_access_role_status ON user_access(role, status);
-- REPLACE does not necessarily fire delete triggers (recursive_triggers may be
-- off). Guard its implicit demotion too, rather than relying on delete alone.
CREATE TRIGGER trg_access_last_admin_replace BEFORE INSERT ON user_access
WHEN (NEW.role<>'admin' OR NEW.status<>'active')
 AND EXISTS (SELECT 1 FROM user_access WHERE user_id=NEW.user_id AND role='admin' AND status='active')
 AND NOT EXISTS (SELECT 1 FROM user_access WHERE user_id<>NEW.user_id AND role='admin' AND status='active')
BEGIN SELECT RAISE(ABORT, 'last_active_admin'); END;
-- SQLite serializes writers. These guards run in the same transaction as any
-- update/delete (including an operator's SQL), so simultaneous changes cannot
-- each observe the other administrator and remove the final active account.
CREATE TRIGGER trg_access_last_admin_update BEFORE UPDATE ON user_access
WHEN OLD.role='admin' AND OLD.status='active'
 AND (NEW.role<>'admin' OR NEW.status<>'active' OR NEW.user_id<>OLD.user_id)
 AND NOT EXISTS (SELECT 1 FROM user_access WHERE role='admin' AND status='active' AND user_id<>OLD.user_id)
BEGIN SELECT RAISE(ABORT, 'last_active_admin'); END;
CREATE TRIGGER trg_access_last_admin_delete BEFORE DELETE ON user_access
WHEN OLD.role='admin' AND OLD.status='active'
 AND NOT EXISTS (SELECT 1 FROM user_access WHERE role='admin' AND status='active' AND user_id<>OLD.user_id)
BEGIN SELECT RAISE(ABORT, 'last_active_admin'); END;
CREATE TRIGGER trg_users_last_admin_delete BEFORE DELETE ON users
WHEN EXISTS (SELECT 1 FROM user_access WHERE user_id=OLD.id AND role='admin' AND status='active')
 AND NOT EXISTS (SELECT 1 FROM user_access WHERE role='admin' AND status='active' AND user_id<>OLD.id)
BEGIN SELECT RAISE(ABORT, 'last_active_admin'); END;
CREATE TRIGGER trg_access_revoke_sessions AFTER UPDATE OF status, role ON user_access
WHEN NEW.status = 'suspended' OR (OLD.role = 'admin' AND NEW.role <> 'admin') BEGIN
    DELETE FROM sessions WHERE user_id = NEW.user_id;
END;
CREATE TRIGGER trg_users_access_insert AFTER INSERT ON users BEGIN
    INSERT INTO user_access (user_id) VALUES (NEW.id);
END;

CREATE TABLE workshop_moderation (
    workshop_id TEXT PRIMARY KEY REFERENCES tambal_ban(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    reason TEXT,
    actor_kind TEXT CHECK (actor_kind IN ('user', 'legacy')),
    actor_user_id TEXT,
    decided_at TEXT,
    operation_id TEXT UNIQUE
);
INSERT INTO workshop_moderation (workshop_id, status)
    SELECT id, CASE WHEN verified = 1 THEN 'approved' ELSE 'pending' END FROM tambal_ban;
CREATE INDEX idx_workshop_moderation_status ON workshop_moderation(status, workshop_id);
CREATE TRIGGER trg_moderation_final_replace BEFORE INSERT ON workshop_moderation
WHEN EXISTS (SELECT 1 FROM workshop_moderation WHERE workshop_id=NEW.workshop_id AND status IN ('approved','rejected'))
BEGIN SELECT RAISE(ABORT, 'moderation_final'); END;
CREATE TRIGGER trg_moderation_final BEFORE UPDATE ON workshop_moderation
WHEN OLD.status IN ('approved','rejected') BEGIN
    SELECT RAISE(ABORT, 'moderation_final');
END;
-- Parent workshop deletion may cascade; metadata alone must not erase a decision.
CREATE TRIGGER trg_moderation_final_delete BEFORE DELETE ON workshop_moderation
WHEN OLD.status IN ('approved','rejected') AND EXISTS (SELECT 1 FROM tambal_ban WHERE id=OLD.workshop_id)
BEGIN SELECT RAISE(ABORT, 'moderation_final'); END;
CREATE TRIGGER trg_moderation_reject_verified BEFORE UPDATE ON workshop_moderation
WHEN NEW.status='rejected' AND EXISTS (SELECT 1 FROM tambal_ban WHERE id=NEW.workshop_id AND verified=1)
BEGIN SELECT RAISE(ABORT, 'approved_workshop'); END;
CREATE TRIGGER trg_workshop_rejected_publish BEFORE UPDATE OF verified ON tambal_ban
WHEN NEW.verified=1 AND EXISTS (SELECT 1 FROM workshop_moderation WHERE workshop_id=NEW.id AND status='rejected')
BEGIN SELECT RAISE(ABORT, 'rejected_workshop'); END;
CREATE TRIGGER trg_workshop_moderation_insert AFTER INSERT ON tambal_ban BEGIN
    INSERT INTO workshop_moderation (workshop_id, status)
    VALUES (NEW.id, CASE WHEN NEW.verified = 1 THEN 'approved' ELSE 'pending' END);
END;

-- Deliberately no actor/target FK: audit identity survives record deletion.
CREATE TABLE admin_audit_log (
    operation_id TEXT PRIMARY KEY,
    actor_kind TEXT NOT NULL CHECK (actor_kind IN ('user', 'legacy')),
    actor_user_id TEXT,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL CHECK (target_type IN ('user', 'workshop')),
    target_id TEXT NOT NULL,
    reason TEXT,
    created_at TEXT NOT NULL,
    CHECK ((actor_kind = 'user' AND actor_user_id IS NOT NULL) OR
           (actor_kind = 'legacy' AND actor_user_id IS NULL))
);
CREATE INDEX idx_admin_audit_target ON admin_audit_log(target_type, target_id, created_at);
CREATE TRIGGER trg_audit_no_replace BEFORE INSERT ON admin_audit_log
WHEN EXISTS (SELECT 1 FROM admin_audit_log WHERE operation_id=NEW.operation_id)
BEGIN SELECT RAISE(ABORT, 'audit_append_only'); END;
CREATE TRIGGER trg_audit_no_update BEFORE UPDATE ON admin_audit_log
BEGIN SELECT RAISE(ABORT, 'audit_append_only'); END;
CREATE TRIGGER trg_audit_no_delete BEFORE DELETE ON admin_audit_log
BEGIN SELECT RAISE(ABORT, 'audit_append_only'); END;
