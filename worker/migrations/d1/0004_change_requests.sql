-- Spec F5: a contributor proposes, an admin decides. Nothing changes on the map until then.
-- Apply to production before deploying code that reads these tables.
CREATE TABLE change_requests (
    id TEXT PRIMARY KEY,
    workshop_id TEXT NOT NULL REFERENCES tambal_ban(id) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    kind TEXT NOT NULL CHECK (kind IN ('update', 'location', 'closed', 'duplicate')),
    payload TEXT NOT NULL,
    note TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'applied', 'partially_applied', 'rejected')),
    decided_by TEXT,
    decided_at TEXT,
    decision_note TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_change_requests_queue ON change_requests(status, created_at);
CREATE INDEX idx_change_requests_user ON change_requests(user_id, workshop_id);

-- Spec F9. Written from the first applied change on: overwritten values cannot be recovered later.
CREATE TABLE audit_log (
    id TEXT PRIMARY KEY,
    actor_id TEXT,
    actor_kind TEXT NOT NULL CHECK (actor_kind IN ('user', 'admin', 'system')),
    action TEXT NOT NULL,
    entity TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    before TEXT,
    after TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_audit_log_entity ON audit_log(entity, entity_id, created_at);
