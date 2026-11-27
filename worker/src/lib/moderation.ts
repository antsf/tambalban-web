import type { Env } from "./env";
import type { AccessResult, AdminActor } from "./access";
import { toWorkshop } from "./d1";
import type { WorkshopRowD1 } from "./d1";
import type { Workshop } from "./supabase";

export type ModerationStatus = "pending" | "approved" | "rejected";
export type ModerationResult = { ok: true; status: "approved" | "rejected" }
  | { ok: false; status: 404 | 409; error: string };

export type ModeratedWorkshop = Workshop & {
  user_id: string | null;
  moderation_status: ModerationStatus;
  rejection_reason: string | null;
  decided_by: string | null;
  decided_at: string | null;
};
type PrivateWorkshopRow = WorkshopRowD1 & Pick<ModeratedWorkshop,
  "user_id" | "moderation_status" | "rejection_reason" | "decided_by" | "decided_at">;

const PRIVATE_SELECT = `SELECT t.*,
  CASE WHEN t.verified=1 THEN 'approved' ELSE COALESCE(m.status,'pending') END AS moderation_status,
  m.reason AS rejection_reason,m.actor_user_id AS decided_by,m.decided_at
  FROM tambal_ban t LEFT JOIN workshop_moderation m ON m.workshop_id=t.id`;
function privateWorkshop(row: PrivateWorkshopRow): ModeratedWorkshop {
  return { ...toWorkshop(row), user_id: row.user_id, moderation_status: row.moderation_status,
    rejection_reason: row.rejection_reason, decided_by: row.decided_by, decided_at: row.decided_at };
}

/** Private administrator queue: only undecided, unpublished user submissions. */
export async function fetchPendingWorkshops(env: Env): Promise<ModeratedWorkshop[]> {
  const { results } = await env.DB.prepare(`${PRIVATE_SELECT}
    WHERE t.source='user' AND t.verified=0 AND COALESCE(m.status,'pending')='pending'
    ORDER BY t.created_at ASC,t.id`).all<PrivateWorkshopRow>();
  return results.map(privateWorkshop);
}

/** The caller authenticates the owner; parameterized SQL enforces the ownership boundary. */
export async function fetchOwnModeratedWorkshops(env: Env, userId: string): Promise<ModeratedWorkshop[]> {
  const { results } = await env.DB.prepare(`${PRIVATE_SELECT}
    WHERE t.user_id=? ORDER BY t.created_at DESC,t.id`).bind(userId).all<PrivateWorkshopRow>();
  return results.map(privateWorkshop);
}

/** Embedded in each conditional write, not a stale pre-transaction role lookup. */
function actorCondition(env: Env, actor: AdminActor): { sql: string; params: unknown[] } {
  if (actor.kind === "user") return {
    sql: `EXISTS (SELECT 1 FROM user_access actor JOIN users actor_user ON actor_user.id=actor.user_id
      WHERE actor.user_id=? AND actor.role='admin' AND actor.status='active')`,
    params: [actor.userId],
  };
  const mode = (env as Env & { ADMIN_AUTH_MODE?: string }).ADMIN_AUTH_MODE;
  return { sql: "?=1", params: [mode === undefined || mode === "legacy" ? 1 : 0] };
}

export async function decideWorkshop(
  env: Env, actor: AdminActor, workshopId: string, decision: "approved" | "rejected", reason?: string,
): Promise<ModerationResult> {
  if (decision !== "approved" && decision !== "rejected") return { ok: false, status: 409, error: "Invalid decision" };
  const normalizedReason = decision === "rejected" ? reason?.trim() : null;
  if (decision === "rejected" && (actor.kind !== "user" || !normalizedReason || normalizedReason.length > 500)) {
    return { ok: false, status: 409, error: "Rejection requires an account administrator and a reason of 1–500 characters" };
  }
  const guard = actorCondition(env, actor);
  const operationId = crypto.randomUUID();
  const now = new Date().toISOString();
  const result = await env.DB.batch([
    env.DB.prepare(`INSERT INTO workshop_moderation(workshop_id,status)
      SELECT id,CASE WHEN verified=1 THEN 'approved' ELSE 'pending' END FROM tambal_ban
      WHERE id=? AND NOT EXISTS (SELECT 1 FROM workshop_moderation WHERE workshop_id=tambal_ban.id)
      AND ${guard.sql}`).bind(workshopId, ...guard.params),
    env.DB.prepare(`UPDATE workshop_moderation
      SET status=?,reason=?,actor_kind=?,actor_user_id=?,decided_at=?,operation_id=?
      WHERE workshop_id=? AND status='pending'
        AND EXISTS (SELECT 1 FROM tambal_ban WHERE id=? AND verified=0)
        AND ${guard.sql}`)
      .bind(decision, normalizedReason ?? null, actor.kind, actor.userId, now, operationId,
        workshopId, workshopId, ...guard.params),
    env.DB.prepare(`INSERT INTO admin_audit_log
      (operation_id,actor_kind,actor_user_id,action,target_type,target_id,reason,created_at)
      SELECT operation_id,actor_kind,actor_user_id,?,'workshop',workshop_id,reason,decided_at
      FROM workshop_moderation WHERE workshop_id=? AND operation_id=? AND ${guard.sql}`)
      .bind(decision === "approved" ? "workshop.approve" : "workshop.reject", workshopId, operationId, ...guard.params),
    env.DB.prepare(`UPDATE tambal_ban SET verified=?,verified_at=?
      WHERE id=? AND EXISTS (SELECT 1 FROM workshop_moderation
        WHERE workshop_id=? AND operation_id=? AND status=?) AND ${guard.sql}`)
      .bind(decision === "approved" ? 1 : 0, decision === "approved" ? now : null,
        workshopId, workshopId, operationId, decision, ...guard.params),
    env.DB.prepare(`SELECT CASE WHEN t.verified=1 THEN 'approved' ELSE COALESCE(m.status,'pending') END AS status,
        CASE WHEN ${guard.sql} THEN 1 ELSE 0 END AS authorized
      FROM tambal_ban t LEFT JOIN workshop_moderation m ON m.workshop_id=t.id WHERE t.id=?`)
      .bind(...guard.params, workshopId),
  ]);
  const row = result[4].results[0] as { status: ModerationStatus; authorized: number } | undefined;
  if (!row) return { ok: false, status: 404, error: "Workshop not found" };
  if (!row.authorized) return { ok: false, status: 409, error: "An active administrator is required" };
  if (row.status === decision) return { ok: true, status: decision };
  return { ok: false, status: 409, error: "Workshop already has a different moderation outcome" };
}

/** Permanent deletion is distinct from rejection; retain immutable audit identity. */
export async function removeWorkshop(env: Env, actor: AdminActor, workshopId: string): Promise<AccessResult> {
  const guard = actorCondition(env, actor);
  const operationId = crypto.randomUUID();
  const result = await env.DB.batch([
    env.DB.prepare(`INSERT INTO admin_audit_log
      (operation_id,actor_kind,actor_user_id,action,target_type,target_id,reason,created_at)
      SELECT ?,?,?,'workshop.delete','workshop',id,NULL,? FROM tambal_ban
      WHERE id=? AND ${guard.sql}`)
      .bind(operationId, actor.kind, actor.userId, new Date().toISOString(), workshopId, ...guard.params),
    env.DB.prepare(`DELETE FROM tambal_ban WHERE id=? AND ${guard.sql}
      AND EXISTS (SELECT 1 FROM admin_audit_log WHERE operation_id=?)`)
      .bind(workshopId, ...guard.params, operationId),
    env.DB.prepare("SELECT id FROM tambal_ban WHERE id=?").bind(workshopId),
  ]);
  if (result[1].meta.changes > 0) return { ok: true };
  return result[2].results.length === 0
    ? { ok: false, status: 404, error: "Workshop not found" }
    : { ok: false, status: 409, error: "An active administrator is required" };
}
