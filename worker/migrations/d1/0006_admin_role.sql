-- Spec F12, ADR 0003. Promoting is done by a maintainer, never from the web:
--   wrangler d1 execute DB --remote --command "UPDATE users SET role = 'admin' WHERE email = '...'"
ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin'));
