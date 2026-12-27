// Spec F9 on a real local D1: what gets logged, and reverting it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { history, revert } from "./audit";
import * as d1 from "./d1";
import type { Env } from "./env";
import * as moderation from "./moderation";
import { localD1 } from "./test-d1";

let env: Env;
let dispose: () => Promise<void>;
const SHOP = "33333333-3333-4333-8333-000000000001";
const actor = { id: null };
const row = () => env.DB.prepare("SELECT name, verified, status FROM tambal_ban WHERE id = ?").bind(SHOP).first();

beforeAll(async () => {
  ({ env, dispose } = await localD1());
  await env.DB.prepare("INSERT INTO tambal_ban (id, name, lat, lon, source, verified) VALUES (?, 'Ban Ana', -6.25, 106.79, 'user', 0)").bind(SHOP).run();
}, 60_000);
afterAll(async () => { await dispose?.(); });

describe("audit log", () => {
  it("records only what changed, and nothing when nothing did", async () => {
    await moderation.publishWorkshop(env, actor, SHOP);
    const [entry] = await history(env);
    expect(entry).toMatchObject({ action: "publish", name: "Ban Ana", before: { verified: 0, status: "pending" }, after: { verified: 1, status: "published" } });
    expect(entry!.after).not.toHaveProperty("name");
    await moderation.unpublishWorkshop(env, actor, "33333333-3333-4333-8333-000000000009");
    expect(await history(env)).toHaveLength(1);
  });

  it("reverts the newest change and refuses an older one that was written over", async () => {
    await moderation.setStatus(env, actor, SHOP, "closed");
    const [closing, publishing] = await history(env);
    expect(await revert(env, actor, publishing!.id)).toBe("changed");
    expect(await revert(env, actor, closing!.id)).toBe("reverted");
    expect(await row()).toEqual({ name: "Ban Ana", verified: 1, status: "published" });
    expect((await history(env))[0]).toMatchObject({ action: "revert" });
  });

  it("keeps a rejected submission, out of the queue", async () => {
    await moderation.unpublishWorkshop(env, actor, SHOP);
    await moderation.setStatus(env, actor, SHOP, "rejected");
    expect(await d1.fetchQueueD1(env)).toEqual([]);
    expect(await row()).toMatchObject({ name: "Ban Ana", status: "rejected" });
  });

  it("keeps the whole row of a deleted one, which cannot be reverted", async () => {
    await moderation.bulkRemove(env, actor, [SHOP]);
    const [entry] = await history(env);
    expect(entry).toMatchObject({ action: "delete", name: "Ban Ana", after: null, before: { lat: -6.25 } });
    expect(await revert(env, actor, entry!.id)).toBe("gone");
  });
});
