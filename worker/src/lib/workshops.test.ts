// Search and the status column (0005) on a real local D1.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as d1 from "./d1";
import type { Env } from "./env";
import { localD1 } from "./test-d1";
import * as workshops from "./workshops";

let env: Env;
let dispose: () => Promise<void>;
const id = (n: number) => `33333333-3333-4333-8333-00000000000${n}`;
const state = async (n: number) => env.DB.prepare("SELECT status, closed_at IS NOT NULL AS dated FROM tambal_ban WHERE id = ?").bind(id(n)).first();

beforeAll(async () => {
  ({ env, dispose } = await localD1());
  await env.DB.prepare("INSERT INTO tambal_ban (id, name, lat, lon, verified) VALUES (?, 'C dekat', -6.2501, 106.79, 1), (?, 'B tengah', -6.26, 106.79, 1), (?, 'A jauh', -6.3, 106.79, 1), (?, 'D baru', -6.25, 106.79, 0)")
    .bind(id(1), id(2), id(3), id(4)).run();
}, 60_000);
afterAll(async () => { await dispose?.(); });

describe("search", () => {
  it("answers a bare call as before: published, by name, nothing added", async () => {
    const found = await workshops.search(env, {});
    expect(found.truncated).toBe(false);
    expect(found.workshops.map((w) => w.name)).toEqual(["A jauh", "B tengah", "C dekat"]);
    expect(found.workshops[0]).not.toHaveProperty("distance_m");
  });
  it("orders by distance when asked from a point, and says when there is more", async () => {
    const found = await workshops.search(env, { near: [-6.25, 106.79], limit: 2 });
    expect(found.truncated).toBe(true);
    expect(found.workshops).toMatchObject([{ name: "C dekat", distance_m: 11 }, { name: "B tengah", distance_m: 1112 }]);
  });
});

describe("status follows verified", () => {
  it("a closed submission is not waiting for review", async () => {
    await env.DB.prepare("INSERT INTO tambal_ban (id, name, lat, lon, verified, source, status) VALUES (?, 'E tutup', -6.4, 106.79, 0, 'user', 'closed'), (?, 'F antre', -6.4, 106.79, 0, 'user', 'pending')").bind(id(5), id(6)).run();
    expect((await d1.fetchQueueD1(env)).map((w) => w.name)).toEqual(["F antre"]);
    expect((await d1.fetchUnverifiedD1(env)).map((w) => w.name)).toEqual(["F antre"]);
  });

  it("through publishing, unpublishing and closing", async () => {
    expect(await state(1)).toEqual({ status: "published", dated: 0 });
    expect(await state(4)).toEqual({ status: "pending", dated: 0 });
    await d1.publishWorkshopD1(env, id(4));
    expect(await state(4)).toEqual({ status: "published", dated: 0 });
    await d1.unpublishWorkshopD1(env, id(4));
    expect(await state(4)).toEqual({ status: "pending", dated: 0 });
    await env.DB.prepare("UPDATE tambal_ban SET verified = 0, status = 'closed', closed_at = 'now' WHERE id = ?").bind(id(4)).run();
    expect(await state(4)).toEqual({ status: "closed", dated: 1 });
    await d1.publishWorkshopD1(env, id(4));
    expect(await state(4)).toEqual({ status: "published", dated: 0 });
  });
});
