-- Spec §5, F8: the state of a workshop. `verified` stays (the Android app reads it) and remains the
-- thing code writes; the triggers keep `status` in step, so no write path can forget. Closing is the
-- one state `verified` cannot express: it is written as verified = 0 together with status = 'closed'.
ALTER TABLE tambal_ban ADD COLUMN status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'rejected', 'closed'));
ALTER TABLE tambal_ban ADD COLUMN closed_at TEXT;
UPDATE tambal_ban SET status = 'published' WHERE verified = 1;
CREATE TRIGGER tambal_ban_status_insert AFTER INSERT ON tambal_ban WHEN NEW.verified = 1
BEGIN
    UPDATE tambal_ban SET status = 'published' WHERE id = NEW.id;
END;
CREATE TRIGGER tambal_ban_status_publish AFTER UPDATE OF verified ON tambal_ban WHEN NEW.verified = 1
BEGIN
    UPDATE tambal_ban SET status = 'published', closed_at = NULL WHERE id = NEW.id;
END;
CREATE TRIGGER tambal_ban_status_unpublish AFTER UPDATE OF verified ON tambal_ban WHEN NEW.verified = 0 AND OLD.verified = 1 AND NEW.status = 'published'
BEGIN
    UPDATE tambal_ban SET status = 'pending' WHERE id = NEW.id;
END;
