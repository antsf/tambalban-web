// The admin queries run against a real local D1 (workerd) with the committed migrations:
// mocks cannot catch a wrong column, join or parameter order.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error Vitest runs in Node; Worker production deliberately has no Node ambient types.
import { readFileSync, readdirSync } from "node:fs";
import * as d1 from "./d1";
import type { Env } from "./env";

let env: Env;
let dispose: () => Promise<void>;

/** One statement per entry; a trigger body keeps its own semicolons until END. */
function statements(sql: string): string[] {
  const out: string[] = [];
  let buffer = "";
  for (const line of sql.split("\n")) {
    if (line.trim().startsWith("--")) continue;
    buffer += line + "\n";
    const done = /^\s*CREATE TRIGGER/i.test(buffer) ? /^\s*END;/i.test(line) : /;\s*(--.*)?$/.test(line);
    if (done) { out.push(buffer.trim()); buffer = ""; }
  }
  return out;
}

const SENDER = "11111111-1111-4111-8111-000000000001";
const OLDER = "22222222-2222-4222-8222-000000000001";
const NEWER = "22222222-2222-4222-8222-000000000002";
const LIVE = "33333333-3333-4333-8333-000000000001";
const FAR = "33333333-3333-4333-8333-000000000002";

async function insert(id: string, values: Record<string, unknown>) {
  const row = { id, name: id, lat: -6.25, lon: 106.79, ...values };
  const keys = Object.keys(row);
  await env.DB.prepare(`INSERT INTO tambal_ban (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`)
    .bind(...Object.values(row))
    .run();
}

beforeAll(async () => {
  const { getPlatformProxy } = await import("wrangler" as string);
  const proxy = await getPlatformProxy({ persist: false });
  env = proxy.env as Env;
  dispose = proxy.dispose;
  // @ts-expect-error Node ESM URL exists in Vitest, not the Worker type library.
  const dir = new URL("../../migrations/d1/", import.meta.url);
  for (const file of (readdirSync(dir) as string[]).sort()) {
    for (const sql of statements(readFileSync(new URL(file, dir), "utf8"))) await env.DB.prepare(sql).run();
  }
  await env.DB.prepare("INSERT INTO users (id, email) VALUES (?, ?)").bind(SENDER, "pengirim@example.com").run();
  await insert(NEWER, { source: "user", verified: 0, user_id: SENDER, created_at: "2026-02-02T00:00:00.000Z" });
  await insert(OLDER, { source: "user", verified: 0, user_id: SENDER, created_at: "2026-01-01T00:00:00.000Z", image_url: "/images/workshops/a.webp", phone: "08123" });
  await insert(LIVE, { source: "osm", verified: 1, lat: -6.2504, address: "Jalan Contoh", opening_hours: "  " });
  await insert(FAR, { source: "osm", verified: 1, lat: -6.3 });
}, 60_000);

afterAll(async () => { await dispose?.(); });

describe("admin queries on D1", () => {
  it("lists waiting submissions oldest first with the sender's email", async () => {
    const queue = await d1.fetchQueueD1(env);
    expect(queue.map((r) => r.id)).toEqual([OLDER, NEWER]);
    expect(queue[0]).toMatchObject({ sender_email: "pengirim@example.com", user_id: SENDER, image_url: "/images/workshops/a.webp", motorcycle_tyres: 0 });
  });

  it("finds only published neighbours, for the whole queue or one row", async () => {
    const all = await d1.fetchNearbyPublishedD1(env);
    expect(all.map((n) => [n.for_id, n.id]).sort()).toEqual([[OLDER, LIVE], [NEWER, LIVE]]);
    expect((await d1.fetchNearbyPublishedD1(env, LIVE)).map((n) => n.id)).toEqual([]);
  });

  it("filters the data list by what is missing", async () => {
    const ids = async (missing: d1.MissingField) => (await d1.fetchAllWorkshopsD1(env, { missing })).map((r) => r.id).sort();
    expect(await ids("nomor")).toEqual([NEWER, LIVE, FAR].sort());
    expect(await ids("foto")).toEqual([NEWER, LIVE, FAR].sort());
    expect(await ids("alamat")).toEqual([OLDER, NEWER, FAR].sort());
  });

  it("searches with words longer than D1 accepts in a LIKE pattern", async () => {
    // Local workerd enforces D1's limit of 50 bytes; wildcards cost 2 bytes once escaped.
    for (const q of ["a".repeat(60), "é".repeat(40), "%".repeat(30), "😀".repeat(20)]) {
      await expect(d1.listPublishedD1(env, { q })).resolves.toEqual([]);
    }
  });

  it("lists published rows for /daftar by every word, filter or distance", async () => {
    const ids = async (f: d1.ListFilter, limit?: number) => (await d1.listPublishedD1(env, f, limit)).map((r) => r.id);
    expect(await ids({ q: "jalan contoh" })).toEqual([LIVE]);
    expect(await ids({ q: "Jl. Contoh" })).toEqual([LIVE]); // the street is stored as "Jalan"
    expect(await ids({ q: "contoh 33333333-4444" })).toEqual([]);
    expect(await ids({ q: NEWER })).toEqual([]); // not published
    expect(await ids({ q: "%" })).toEqual([]);
    // One row past the limit tells the page there is more.
    expect(await ids({ q: "33333333" }, 1)).toEqual([LIVE, FAR]);
    expect(await ids({ near: [-6.3, 106.79] })).toEqual([FAR, LIVE]);
    expect(await ids({ near: [-6.25, 106.79] })).toEqual([LIVE, FAR]);
    // Blank does not count: LIVE's hours are spaces only.
    expect(await ids({ hours: true })).toEqual([]);
    expect(await ids({ phone: true })).toEqual([]);
    await env.DB.prepare("UPDATE tambal_ban SET whatsapp = '0812', opening_hours = '24 jam' WHERE id = ?").bind(FAR).run();
    expect(await ids({ hours: true, phone: true })).toEqual([FAR]);
    await env.DB.prepare("UPDATE tambal_ban SET whatsapp = NULL, opening_hours = NULL WHERE id = ?").bind(FAR).run();
  });

  it("lists only the contributor's own workshops, newest first", async () => {
    // Before any publish below: both of the sender's rows are still waiting.
    expect(await d1.fetchOwnSubmissionsD1(env, SENDER)).toEqual([
      { id: NEWER, name: NEWER, verified: 0, verified_at: null },
      { id: OLDER, name: OLDER, verified: 0, verified_at: null },
    ]);
    expect(await d1.fetchOwnSubmissionsD1(env, "44444444-4444-4444-8444-000000000001")).toEqual([]);
  });

  it("edits and publishes in one statement without touching source or sender", async () => {
    await d1.updateWorkshopD1(env, OLDER, {
      name: "Nama baru", lat: -6.251, lon: 106.791, address: "Jalan Baru", city: "Jakarta", phone: "0811",
      motorcycle_tyres: true, car_tyres: false, truck_tyres: false, tubeless_repair: true,
      vulcanizer: false, balancing: false, spooring: false, roadside_service: true,
      remove_image: false, publish: false,
    });
    let row = (await d1.fetchAdminWorkshopD1(env, OLDER))!;
    expect(row).toMatchObject({
      name: "Nama baru", lat: -6.251, lon: 106.791, address: "Jalan Baru", city: "Jakarta", phone: "0811", whatsapp: null,
      motorcycle_tyres: 1, car_tyres: 0, tubeless_repair: 1, roadside_service: 1,
      image_url: "/images/workshops/a.webp", verified: 0, verified_at: null, source: "user", user_id: SENDER,
    });

    await d1.updateWorkshopD1(env, OLDER, {
      name: "Nama baru", lat: -6.251, lon: 106.791,
      motorcycle_tyres: false, car_tyres: false, truck_tyres: false, tubeless_repair: false,
      vulcanizer: false, balancing: false, spooring: false, roadside_service: false,
      remove_image: true, publish: true,
    });
    row = (await d1.fetchAdminWorkshopD1(env, OLDER))!;
    expect(row).toMatchObject({ image_url: null, address: null, verified: 1, source: "user", user_id: SENDER });
    expect(row.verified_at).toBeTruthy();
  });

  it("unpublishes without deleting anything", async () => {
    await d1.unpublishWorkshopD1(env, LIVE);
    expect(await d1.fetchAdminWorkshopD1(env, LIVE)).toMatchObject({ verified: 0, address: "Jalan Contoh" });
    expect(await d1.fetchWorkshopByIdD1(env, LIVE)).toBeNull();
    // An unpublished submission keeps verified_at: that is how Profil tells it from a waiting one.
    await d1.unpublishWorkshopD1(env, OLDER);
    expect(await d1.fetchOwnSubmissionsD1(env, SENDER)).toEqual([
      { id: NEWER, name: NEWER, verified: 0, verified_at: null },
      { id: OLDER, name: "Nama baru", verified: 0, verified_at: expect.any(String) },
    ]);
  });
});
