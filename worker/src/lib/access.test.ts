import { afterEach, describe, expect, it } from "vitest";
import { SqliteTestDB } from "./access.test-support.mjs";
import { fetchAdminUsersAccess, getAdminActor, getUserAccess, isUserActive, markAdminLoginVerified, setUserStatus } from "./access";
import { setSessionCookie } from "./admin-auth";
import { createSession, getSessionUser } from "./d1";

let db: SqliteTestDB;
afterEach(() => db?.close());
describe("additive access migration (actual SQLite)", () => {
  it("preserves all core rows/columns and defaults existing and future users active/user", () => {
    db = new SqliteTestDB(false);
    db.user("admin");
    db.workshop("original", "admin", 1);
    db.sql("INSERT INTO reviews (id,workshop_id,user_id,rating) VALUES ('review','original','admin',5)");
    db.sql("INSERT INTO sessions(token,user_id,expires_at) VALUES ('existing-session','admin','2099-01-01T00:00:00.000Z')");
    const before = ["users", "tambal_ban", "reviews", "sessions"].map((table) => ({
      columns: db.sql(`PRAGMA table_info(${table})`), rows: db.sql(`SELECT * FROM ${table}`),
    }));
    db.migrate("0003_admin_roles_moderation.sql");
    expect(["users", "tambal_ban", "reviews", "sessions"].map((table) => ({
      columns: db.sql(`PRAGMA table_info(${table})`), rows: db.sql(`SELECT * FROM ${table}`),
    }))).toEqual(before);
    db.user("new");
    expect(db.sql("SELECT user_id,role,status,admin_login_verified_at FROM user_access ORDER BY user_id")).toEqual([
      { user_id: "admin", role: "user", status: "active", admin_login_verified_at: null },
      { user_id: "new", role: "user", status: "active", admin_login_verified_at: null },
    ]);
    expect(db.sql("SELECT status,actor_user_id,decided_at FROM workshop_moderation WHERE workshop_id='original'"))
      .toEqual([{ status: "approved", actor_user_id: null, decided_at: null }]);
    expect(db.sql("PRAGMA foreign_key_check")).toEqual([]);
  });
});

describe("server-held access", () => {
  it("resolves real active session roles and ignores legacy cookies in roles mode", async () => {
    db = new SqliteTestDB();
    db.user("admin", "admin");
    db.user("ordinary");
    const admin = await createSession(db.env(), "admin");
    const ordinary = await createSession(db.env(), "ordinary");
    const cookie = `tb_access_token=${admin.token}`;
    expect(await getAdminActor(db.env("roles"), cookie)).toEqual({ kind: "user", userId: "admin" });
    expect(await getAdminActor(db.env(), `tb_access_token=${ordinary.token}`)).toBeNull();
    expect(await getAdminActor(db.env(), null)).toBeNull();
    const legacy = await setSessionCookie("fixture-secret", false);
    expect(await getAdminActor(db.env(), legacy)).toEqual({ kind: "legacy", userId: null });
    expect(await getAdminActor(db.env("legacy"), legacy)).toEqual({ kind: "legacy", userId: null });
    expect(await getAdminActor(db.env("roles"), legacy)).toBeNull();
    expect(await getAdminActor(db.env("roles"), `${cookie}; ${legacy}`)).toEqual({ kind: "user", userId: "admin" });
    await markAdminLoginVerified(db.env(), "admin");
    expect((await getUserAccess(db.env(), "admin"))?.admin_login_verified_at).toEqual(expect.any(String));
    await markAdminLoginVerified(db.env(), "ordinary");
    expect((await getUserAccess(db.env(), "ordinary"))?.admin_login_verified_at).toBeNull();
    db.sql("DELETE FROM user_access WHERE user_id='ordinary'");
    expect(await getUserAccess(db.env(), "ordinary")).toEqual({ user_id: "ordinary", role: "user", status: "active", admin_login_verified_at: null });
    expect(await isUserActive(db.env(), "ordinary")).toBe(true);
    expect(await isUserActive(db.env(), "missing")).toBe(false);
    expect(await getUserAccess(db.env(), "missing")).toBeNull();
  });

  it("fails closed on missing schema, expired sessions and suspended sessions without changing UserRow", async () => {
    db = new SqliteTestDB();
    db.user("ordinary");
    const session = await createSession(db.env(), "ordinary");
    const user = await getSessionUser(db.env(), session.token);
    expect(user).not.toHaveProperty("status");
    expect(user).not.toHaveProperty("password_hash");
    db.sql("UPDATE user_access SET status='suspended' WHERE user_id='ordinary'");
    expect(await getSessionUser(db.env(), session.token)).toBeNull();
    expect(db.sql("SELECT * FROM sessions")).toEqual([]);
    expect(await isUserActive(db.env(), "ordinary")).toBe(false);
    expect(await getAdminActor(db.env("roles"), `tb_access_token=${session.token}`)).toBeNull();
    db.sql("INSERT INTO sessions(token,user_id,expires_at) VALUES ('expired','ordinary','2000-01-01T00:00:00.000Z')");
    expect(await getSessionUser(db.env(), "expired")).toBeNull();
    expect(db.sql("SELECT * FROM sessions")).toEqual([]);
    db.sql("DROP TABLE user_access");
    await expect(getUserAccess(db.env(), "ordinary")).rejects.toThrow("no such table");
    await expect(isUserActive(db.env(), "ordinary")).rejects.toThrow("no such table");
  });
});

describe("atomic admin status management", () => {
  it("audits suspension once, revokes sessions, reactivates and keeps lists safe", async () => {
    db = new SqliteTestDB();
    db.user("admin", "admin");
    db.user("ordinary");
    await createSession(db.env(), "ordinary");
    expect(await setUserStatus(db.env(), "admin", "ordinary", "suspended")).toEqual({ ok: true });
    expect(await setUserStatus(db.env(), "admin", "ordinary", "suspended")).toEqual({ ok: true });
    expect(db.sql("SELECT * FROM sessions")).toEqual([]);
    expect(db.sql("SELECT actor_kind,actor_user_id,action,target_type,target_id FROM admin_audit_log")).toEqual([
      { actor_kind: "user", actor_user_id: "admin", action: "user.suspend", target_type: "user", target_id: "ordinary" },
    ]);
    expect(await setUserStatus(db.env(), "admin", "ordinary", "active")).toEqual({ ok: true });
    expect(db.sql("SELECT * FROM admin_audit_log")).toHaveLength(2);
    expect(await setUserStatus(db.env(), "ordinary", "admin", "suspended")).toMatchObject({ ok: false, status: 409 });
    expect(await setUserStatus(db.env(), "admin", "missing", "suspended")).toMatchObject({ ok: false, status: 404 });
    const list = await fetchAdminUsersAccess(db.env());
    expect(list.total).toBe(2);
    expect(list.users).toHaveLength(2);
    expect(list.users.find((u) => u.id === "admin")).toMatchObject({ role: "admin", status: "active" });
    expect(JSON.stringify(list)).not.toMatch(/password_hash|token|fixture-hash/);
    expect((await fetchAdminUsersAccess(db.env(), "ordinary")).total).toBe(1);
    expect((await fetchAdminUsersAccess(db.env(), "%")).total).toBe(0);
  });
  it("blocks last-admin suspension/demotion/deletion even under competing writers", async () => {
    db = new SqliteTestDB();
    db.user("admin", "admin");
    expect(await setUserStatus(db.env(), "admin", "admin", "suspended")).toMatchObject({ ok: false, status: 409 });
    expect(db.sql("SELECT * FROM admin_audit_log")).toEqual([]);
    expect(() => db.sql("UPDATE user_access SET role='user' WHERE user_id='admin'")).toThrow("last_active_admin");
    expect(() => db.sql("DELETE FROM user_access WHERE user_id='admin'")).toThrow("last_active_admin");
    expect(() => db.sql("DELETE FROM users WHERE id='admin'")).toThrow("last_active_admin");
    expect(() => db.sql("INSERT OR REPLACE INTO user_access(user_id,role,status) VALUES ('admin','user','active')")).toThrow("last_active_admin");
    db.user("second", "admin");
    const race = await Promise.all([
      setUserStatus(db.env(), "admin", "admin", "suspended"),
      setUserStatus(db.env(), "second", "second", "suspended"),
    ]);
    expect(race.filter((r) => r.ok)).toHaveLength(1);
    expect(race.filter((r) => !r.ok && r.status === 409)).toHaveLength(1);
    expect(db.sql("SELECT user_id FROM user_access WHERE role='admin' AND status='active'")).toHaveLength(1);
    expect(db.sql("SELECT * FROM admin_audit_log")).toHaveLength(1);
    expect(db.sql("PRAGMA foreign_key_check")).toEqual([]);
  });

  it("rechecks actor role/status inside the status transaction, not just before it", async () => {
    db = new SqliteTestDB();
    db.user("admin", "admin");
    db.user("second", "admin");
    db.user("ordinary");
    db.beforeBatch = () => { db.sql("UPDATE user_access SET status='suspended' WHERE user_id='admin'"); };
    expect(await setUserStatus(db.env(), "admin", "ordinary", "suspended")).toMatchObject({ ok: false, status: 409 });
    expect((await getUserAccess(db.env(), "ordinary"))?.status).toBe("active");
    expect(db.sql("SELECT * FROM admin_audit_log")).toEqual([]);
  });
  it("does not return a revoked session when suspension happens during session resolution", async () => {
    db = new SqliteTestDB();
    db.user("ordinary");
    const session = await createSession(db.env(), "ordinary");
    db.afterExecute = () => { db.sql("UPDATE user_access SET status='suspended' WHERE user_id='ordinary'"); };
    expect(await getSessionUser(db.env(), session.token)).toBeNull();
    expect(db.sql("SELECT * FROM sessions")).toEqual([]);
  });
});
