import type { Env } from "./env";
import type { AdminUserD1 } from "./d1";
import { getSessionUser } from "./d1";
import { getUserToken } from "./user-auth";
import { isAdmin } from "./admin-auth";

export interface UserAccess {
  user_id: string;
  role: "user" | "admin";
  status: "active" | "suspended";
  admin_login_verified_at: string | null;
}
export type AdminActor = { kind: "user"; userId: string } | { kind: "legacy"; userId: null };
export type AccessResult = { ok: true } | { ok: false; status: 404 | 409; error: string };
export type AdminUserAccess = AdminUserD1 & Pick<UserAccess, "role" | "status">;

/** Missing auxiliary rows default only for real users; missing schema is not swallowed. */
export async function getUserAccess(env: Env, userId: string): Promise<UserAccess | null> {
  return env.DB.prepare(`
    SELECT u.id AS user_id, COALESCE(a.role,'user') AS role,
           COALESCE(a.status,'active') AS status, a.admin_login_verified_at
    FROM users u LEFT JOIN user_access a ON a.user_id=u.id WHERE u.id=?
  `).bind(userId).first<UserAccess>();
}

/** SQL-only, independent of d1 session helpers to avoid authentication cycles. */
export async function isUserActive(env: Env, userId: string): Promise<boolean> {
  const row = await env.DB.prepare(`
    SELECT u.id FROM users u LEFT JOIN user_access a ON a.user_id=u.id
    WHERE u.id=? AND COALESCE(a.status,'active')='active'
  `).bind(userId).first<{ id: string }>();
  return row !== null;
}

export async function getAdminActor(env: Env, cookieHeader: string | null | undefined): Promise<AdminActor | null> {
  const token = getUserToken(cookieHeader);
  if (token) {
    const user = await getSessionUser(env, token);
    const access = user ? await getUserAccess(env, user.id) : null;
    if (access?.role === "admin" && access.status === "active") return { kind: "user", userId: access.user_id };
  }
  const mode = (env as Env & { ADMIN_AUTH_MODE?: string }).ADMIN_AUTH_MODE;
  if ((mode === undefined || mode === "legacy") && await isAdmin(cookieHeader, env.ADMIN_SESSION_SECRET)) {
    return { kind: "legacy", userId: null };
  }
  return null;
}

export async function markAdminLoginVerified(env: Env, userId: string): Promise<void> {
  await env.DB.prepare(`UPDATE user_access SET admin_login_verified_at=?
    WHERE user_id=? AND role='admin' AND status='active'`)
    .bind(new Date().toISOString(), userId).run();
}

export async function setUserStatus(
  env: Env, actorUserId: string, targetUserId: string, status: UserAccess["status"],
): Promise<AccessResult> {
  if (status !== "active" && status !== "suspended") return { ok: false, status: 409, error: "Invalid user status" };
  const operationId = crypto.randomUUID();
  const now = new Date().toISOString();
  const actorGuard = `EXISTS (SELECT 1 FROM user_access actor JOIN users actor_user ON actor_user.id=actor.user_id
    WHERE actor.user_id=? AND actor.role='admin' AND actor.status='active')`;
  let result: D1Result[];
  try {
    result = await env.DB.batch([
      env.DB.prepare(`INSERT INTO user_access(user_id)
        SELECT id FROM users WHERE id=? AND NOT EXISTS (SELECT 1 FROM user_access WHERE user_id=users.id)
        AND ${actorGuard}`).bind(targetUserId, actorUserId),
      env.DB.prepare(`INSERT INTO admin_audit_log
        (operation_id,actor_kind,actor_user_id,action,target_type,target_id,reason,created_at)
        SELECT ?,'user',?,?,'user',user_id,NULL,? FROM user_access
        WHERE user_id=? AND status<>? AND ${actorGuard}`)
        .bind(operationId, actorUserId, status === "suspended" ? "user.suspend" : "user.reactivate", now,
          targetUserId, status, actorUserId),
      env.DB.prepare(`UPDATE user_access SET status=?,updated_at=?
        WHERE user_id=? AND status<>? AND ${actorGuard}
        AND EXISTS (SELECT 1 FROM admin_audit_log WHERE operation_id=?)`)
        .bind(status, now, targetUserId, status, actorUserId, operationId),
      env.DB.prepare(`SELECT status FROM user_access WHERE user_id=? AND ${actorGuard}`)
        .bind(targetUserId, actorUserId),
      env.DB.prepare("SELECT id FROM users WHERE id=?").bind(targetUserId),
    ]);
  } catch (error) {
    if (error instanceof Error && error.message.includes("last_active_admin")) {
      return { ok: false, status: 409, error: "Cannot deactivate the last active administrator" };
    }
    throw error;
  }
  if (result[2].meta.changes > 0 || (result[3].results[0] as { status?: string } | undefined)?.status === status) return { ok: true };
  return result[4].results.length === 0
    ? { ok: false, status: 404, error: "User not found" }
    : { ok: false, status: 409, error: "An active administrator is required" };
}

export async function fetchAdminUsersAccess(env: Env, search?: string): Promise<{ users: AdminUserAccess[]; total: number }> {
  const where = search ? `WHERE (u.email LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\' OR u.full_name LIKE ? ESCAPE '\\')` : "";
  const pattern = search ? `%${search.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : "";
  const params = search ? [pattern, pattern, pattern] : [];
  const count = await env.DB.prepare(`SELECT COUNT(*) AS total FROM users u ${where}`).bind(...params).first<{ total: number }>();
  const { results } = await env.DB.prepare(`SELECT u.id,u.email,u.phone,u.created_at,NULL AS last_sign_in_at,
      COALESCE(a.role,'user') AS role,COALESCE(a.status,'active') AS status
    FROM users u LEFT JOIN user_access a ON a.user_id=u.id ${where}
    ORDER BY u.created_at DESC,u.id LIMIT 200`).bind(...params).all<AdminUserAccess>();
  return { users: results, total: count?.total ?? 0 };
}
