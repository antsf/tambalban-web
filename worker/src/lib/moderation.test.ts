import { afterEach, describe, expect, it } from "vitest";
import { SqliteTestDB } from "./access.test-support.mjs";
import { decideWorkshop, fetchOwnModeratedWorkshops, fetchPendingWorkshops, removeWorkshop } from "./moderation";
import { bulkPublishD1, fetchUnverifiedD1, fetchVerifiedWorkshopsD1, fetchWorkshopByIdD1, publishWorkshopD1, toWorkshop } from "./d1";

let db: SqliteTestDB;
afterEach(() => db?.close());
const actor = { kind: "user", userId: "admin" } as const;
function setup(): void {
  db = new SqliteTestDB();
  db.user("admin", "admin");
  db.user("owner");
}

describe("real SQL workshop decisions", () => {
  it("approves pending atomically and preserves its original decision on retries", async () => {
    setup();
    db.workshop("pending", "owner");
    expect(await decideWorkshop(db.env("roles"), actor, "pending", "approved")).toEqual({ ok: true, status: "approved" });
    expect(db.sql("SELECT verified,verified_at FROM tambal_ban WHERE id='pending'")[0]).toMatchObject({ verified: 1, verified_at: expect.any(String) });
    const state = db.sql("SELECT * FROM workshop_moderation WHERE workshop_id='pending'");
    expect(state[0]).toMatchObject({ status: "approved", reason: null, actor_user_id: "admin", actor_kind: "user", decided_at: expect.any(String) });
    const audit = db.sql("SELECT * FROM admin_audit_log");
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ operation_id: state[0].operation_id, actor_user_id: "admin", action: "workshop.approve", target_id: "pending", created_at: state[0].decided_at });
    db.user("other", "admin");
    expect(await decideWorkshop(db.env(), { kind: "user", userId: "other" }, "pending", "approved")).toEqual({ ok: true, status: "approved" });
    expect(db.sql("SELECT * FROM workshop_moderation WHERE workshop_id='pending'")).toEqual(state);
    expect(db.sql("SELECT * FROM admin_audit_log")).toEqual(audit);
    expect(await decideWorkshop(db.env(), actor, "pending", "rejected", "Do not unpublish")).toMatchObject({ ok: false, status: 409 });
    expect(db.sql("SELECT * FROM workshop_moderation WHERE workshop_id='pending'")).toEqual(state);
    expect(await decideWorkshop(db.env(), actor, "absent", "approved")).toMatchObject({ ok: false, status: 404 });
  });

  it("retains rejected submissions and prohibits publish/re-review and audit tampering", async () => {
    setup();
    db.workshop("rejected", "owner");
    for (const reason of [undefined, " ", "x".repeat(501)]) {
      expect(await decideWorkshop(db.env(), actor, "rejected", "rejected", reason)).toMatchObject({ ok: false, status: 409 });
    }
    expect(await decideWorkshop(db.env(), { kind: "legacy", userId: null }, "rejected", "rejected", "Invalid recovery authority"))
      .toMatchObject({ ok: false, status: 409 });
    expect(db.sql("SELECT * FROM admin_audit_log")).toEqual([]);
    expect(await decideWorkshop(db.env(), actor, "rejected", "rejected", "  Duplicate location  "))
      .toEqual({ ok: true, status: "rejected" });
    const state = db.sql("SELECT * FROM workshop_moderation WHERE workshop_id='rejected'");
    expect(state[0]).toMatchObject({ status: "rejected", reason: "Duplicate location", actor_kind: "user", actor_user_id: "admin", decided_at: expect.any(String) });
    expect(db.sql("SELECT verified,verified_at FROM tambal_ban WHERE id='rejected'")).toEqual([{ verified: 0, verified_at: null }]);
    expect(await decideWorkshop(db.env(), actor, "rejected", "rejected", "Replacement reason")).toEqual({ ok: true, status: "rejected" });
    expect(db.sql("SELECT * FROM workshop_moderation WHERE workshop_id='rejected'")).toEqual(state);
    expect(db.sql("SELECT * FROM admin_audit_log")).toHaveLength(1);
    expect(await decideWorkshop(db.env(), actor, "rejected", "approved")).toMatchObject({ ok: false, status: 409 });
    await expect(publishWorkshopD1(db.env(), "rejected")).rejects.toThrow("rejected_workshop");
    await expect(bulkPublishD1(db.env(), ["rejected"])).rejects.toThrow("rejected_workshop");
    expect(() => db.sql("UPDATE workshop_moderation SET status='pending' WHERE workshop_id='rejected'")).toThrow("moderation_final");
    expect(() => db.sql("UPDATE admin_audit_log SET reason='forged'")).toThrow("audit_append_only");
    expect(() => db.sql("DELETE FROM admin_audit_log")).toThrow("audit_append_only");
  });

  it("isolates owner history, excludes rejection from both pending queues, and leaves public DTOs unchanged", async () => {
    setup();
    db.user("stranger");
    db.workshop("pending", "owner");
    db.workshop("rejected", "owner");
    db.workshop("approved", "owner", 1);
    db.workshop("other-owner", "stranger");
    db.workshop("osm");
    db.sql("UPDATE tambal_ban SET source='osm' WHERE id='osm'");
    await decideWorkshop(db.env(), actor, "rejected", "rejected", "Private rejection");
    expect((await fetchPendingWorkshops(db.env())).map((w) => w.id).sort()).toEqual(["other-owner", "pending"]);
    expect((await fetchUnverifiedD1(db.env())).map((w) => w.id).sort()).toEqual(["other-owner", "pending"]);
    const own = await fetchOwnModeratedWorkshops(db.env(), "owner");
    expect(own.map((w) => w.id).sort()).toEqual(["approved", "pending", "rejected"]);
    expect(own.find((w) => w.id === "rejected")).toMatchObject({ verified: false, moderation_status: "rejected", rejection_reason: "Private rejection", decided_by: "admin", decided_at: expect.any(String) });
    expect((await fetchOwnModeratedWorkshops(db.env(), "stranger")).map((w) => w.id)).toEqual(["other-owner"]);
    expect(await fetchOwnModeratedWorkshops(db.env(), "' OR 1=1 --")).toEqual([]);
    const publicRows = await fetchVerifiedWorkshopsD1(db.env());
    expect(publicRows.map((w) => w.id)).toEqual(["approved"]);
    expect(await fetchWorkshopByIdD1(db.env(), "rejected")).toBeNull();
    expect(JSON.stringify(publicRows.map(toWorkshop))).not.toMatch(/moderation_status|rejection_reason|decided_by|operation_id|Private rejection/);
  });

  it("has exactly one durable decision/audit winner for real concurrent writers", async () => {
    setup();
    db.user("other", "admin");
    db.workshop("race", "owner");
    const result = await Promise.all([
      decideWorkshop(db.env(), actor, "race", "approved"),
      decideWorkshop(db.env(), { kind: "user", userId: "other" }, "race", "rejected", "Race reason"),
    ]);
    expect(result.filter((r) => r.ok)).toHaveLength(1);
    expect(result.filter((r) => !r.ok && r.status === 409)).toHaveLength(1);
    const state = db.sql("SELECT * FROM workshop_moderation WHERE workshop_id='race'")[0];
    const audit = db.sql("SELECT * FROM admin_audit_log");
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ operation_id: state.operation_id, actor_user_id: state.actor_user_id, created_at: state.decided_at, reason: state.reason });
    expect(db.sql("SELECT verified FROM tambal_ban WHERE id='race'")[0].verified).toBe(state.status === "approved" ? 1 : 0);
    db.workshop("same", "owner");
    expect(await Promise.all([
      decideWorkshop(db.env(), actor, "same", "rejected", "First reason"),
      decideWorkshop(db.env(), { kind: "user", userId: "other" }, "same", "rejected", "Second reason"),
    ])).toEqual([{ ok: true, status: "rejected" }, { ok: true, status: "rejected" }]);
    expect(db.sql("SELECT * FROM admin_audit_log WHERE target_id='same'")).toHaveLength(1);
    expect(db.sql("PRAGMA foreign_key_check")).toEqual([]);
  });

  it("rechecks suspended/demoted actors inside SQL and rolls back if the audit write fails", async () => {
    setup();
    db.user("second", "admin");
    db.workshop("stale", "owner");
    db.beforeBatch = () => { db.sql("UPDATE user_access SET role='user' WHERE user_id='admin'"); };
    expect(await decideWorkshop(db.env(), actor, "stale", "approved")).toMatchObject({ ok: false, status: 409 });
    expect(db.sql("SELECT * FROM admin_audit_log")).toEqual([]);
    expect(db.sql("SELECT status FROM workshop_moderation WHERE workshop_id='stale'")).toEqual([{ status: "pending" }]);
    db.sql("UPDATE user_access SET role='admin' WHERE user_id='admin'");
    db.beforeBatch = () => { db.sql("UPDATE user_access SET status='suspended' WHERE user_id='admin'"); };
    expect(await decideWorkshop(db.env(), actor, "stale", "rejected", "Stale actor")).toMatchObject({ ok: false, status: 409 });
    db.sql("UPDATE user_access SET status='active' WHERE user_id='admin'");
    db.sql("CREATE TRIGGER test_audit_failure BEFORE INSERT ON admin_audit_log BEGIN SELECT RAISE(ABORT,'test_audit_failure'); END");
    await expect(decideWorkshop(db.env(), actor, "stale", "approved")).rejects.toThrow("test_audit_failure");
    expect(db.sql("SELECT status,actor_user_id,operation_id FROM workshop_moderation WHERE workshop_id='stale'"))
      .toEqual([{ status: "pending", actor_user_id: null, operation_id: null }]);
    expect(db.sql("SELECT verified FROM tambal_ban WHERE id='stale'")).toEqual([{ verified: 0 }]);
    expect(db.sql("SELECT * FROM admin_audit_log")).toEqual([]);
  });

  it("does not allow deleting terminal metadata to make a rejected workshop pending again", async () => {
    setup();
    db.workshop("rejected", "owner");
    await decideWorkshop(db.env(), actor, "rejected", "rejected", "Retained reason");
    expect(() => db.sql("DELETE FROM workshop_moderation WHERE workshop_id='rejected'")).toThrow("moderation_final");
    expect(() => db.sql("INSERT OR REPLACE INTO workshop_moderation(workshop_id,status) VALUES ('rejected','pending')")).toThrow("moderation_final");
    const operationId = db.sql("SELECT operation_id FROM admin_audit_log")[0].operation_id;
    expect(() => db.sql("INSERT OR REPLACE INTO admin_audit_log(operation_id,actor_kind,action,target_type,target_id,created_at) VALUES (?,'legacy','forged','workshop','rejected','2000-01-01')", operationId)).toThrow("audit_append_only");
  });

  it("explicitly audits legacy recovery approval/deletion but blocks recovery mutations in roles mode", async () => {
    setup();
    const legacy = { kind: "legacy", userId: null } as const;
    db.workshop("legacy", "owner");
    expect(await decideWorkshop(db.env("roles"), legacy, "legacy", "approved")).toMatchObject({ ok: false, status: 409 });
    expect(await removeWorkshop(db.env("roles"), legacy, "legacy")).toMatchObject({ ok: false, status: 409 });
    expect(db.sql("SELECT * FROM admin_audit_log")).toEqual([]);
    expect(await decideWorkshop(db.env(), legacy, "legacy", "approved")).toEqual({ ok: true, status: "approved" });
    expect(await removeWorkshop(db.env("legacy"), legacy, "legacy")).toEqual({ ok: true });
    expect(db.sql("SELECT * FROM tambal_ban WHERE id='legacy'")).toEqual([]);
    expect(db.sql("SELECT * FROM workshop_moderation WHERE workshop_id='legacy'")).toEqual([]);
    expect(db.sql("SELECT actor_kind,actor_user_id,action,target_id FROM admin_audit_log ORDER BY created_at")).toEqual([
      { actor_kind: "legacy", actor_user_id: null, action: "workshop.approve", target_id: "legacy" },
      { actor_kind: "legacy", actor_user_id: null, action: "workshop.delete", target_id: "legacy" },
    ]);
    expect(await removeWorkshop(db.env(), legacy, "legacy")).toMatchObject({ ok: false, status: 404 });
    db.workshop("rejected", "owner");
    await decideWorkshop(db.env(), actor, "rejected", "rejected", "Retained in audit");
    expect(await removeWorkshop(db.env(), actor, "rejected")).toEqual({ ok: true });
    expect(db.sql("SELECT reason FROM admin_audit_log WHERE action='workshop.reject'")).toEqual([{ reason: "Retained in audit" }]);
    expect(db.sql("PRAGMA foreign_key_check")).toEqual([]);
  });
});
