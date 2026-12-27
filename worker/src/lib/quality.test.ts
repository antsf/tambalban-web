// Spec F10 on a real local D1.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { history } from "./audit";
import type { Env } from "./env";
import { filterCounts, merge, quality, trackRecords } from "./quality";
import { localD1 } from "./test-d1";

let env: Env;
let dispose: () => Promise<void>;
const id = (n: number) => `33333333-3333-4333-8333-00000000000${n}`;
const USER = "44444444-4444-4444-8444-000000000001";

beforeAll(async () => {
  ({ env, dispose } = await localD1());
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id, email) VALUES (?, 'ani@example.com')").bind(USER),
    env.DB.prepare("INSERT INTO tambal_ban (id, name, lat, lon, verified, phone, city) VALUES (?, 'Ban Ana', -6.25, 106.79, 1, '0812', 'Jakarta'), (?, 'Ban Anna', -6.2501, 106.79, 1, NULL, NULL), (?, 'Jauh', -6.3, 106.79, 1, NULL, NULL)").bind(id(1), id(2), id(3)),
    env.DB.prepare("UPDATE tambal_ban SET opening_hours = '24 jam', car_tyres = 1 WHERE id = ?").bind(id(2)),
    env.DB.prepare("INSERT INTO reviews (id, workshop_id, rating) VALUES ('r1', ?, 5)").bind(id(2)),
    env.DB.prepare("INSERT INTO tambal_ban (id, name, lat, lon, verified, source, user_id) VALUES (?, 'Kiriman', -7, 110, 0, 'user', ?)").bind(id(4), USER),
    env.DB.prepare("INSERT INTO change_requests (id, workshop_id, user_id, kind, payload, status) VALUES ('c1', ?, ?, 'update', '{}', 'applied')").bind(id(1), USER),
  ]);
}, 60_000);
afterAll(async () => { await dispose?.(); });

describe("data quality", () => {
  it("counts the gaps among published workshops and pairs the close ones", async () => {
    const data = await quality(env);
    expect(data.published).toBe(3);
    expect(data.missing).toMatchObject({ kota: 2, nomor: 2, jam: 2, foto: 3 });
    expect(data.pairs).toMatchObject([{ a: { name: "Ban Ana", phone: "0812", photo: false }, b: { name: "Ban Anna", hours: "24 jam" }, meters: 11, sameName: false }]);
  });
  it("counts what each Data filter would list, published or not", async () => {
    expect(await filterCounts(env)).toMatchObject({ "": 4, "belum-tayang": 1, "tanpa-kota": 3, "tanpa-nomor": 3 });
  });
  it("counts what a sender sent and what was taken", async () => {
    expect((await trackRecords(env, ["ani@example.com", "ani@example.com"])).get("ani@example.com")).toEqual({ sent: 2, accepted: 1 });
  });
  it("merges: fills the gaps, moves the reviews, takes the other off the map", async () => {
    expect(await merge(env, { id: null }, id(1), id(2))).toBe("merged");
    expect(await env.DB.prepare("SELECT phone, opening_hours, car_tyres, verified FROM tambal_ban WHERE id = ?").bind(id(1)).first())
      .toEqual({ phone: "0812", opening_hours: "24 jam", car_tyres: 1, verified: 1 });
    expect(await env.DB.prepare("SELECT verified, status FROM tambal_ban WHERE id = ?").bind(id(2)).first()).toEqual({ verified: 0, status: "rejected" });
    expect(await env.DB.prepare("SELECT workshop_id FROM reviews WHERE id = 'r1'").first()).toEqual({ workshop_id: id(1) });
    expect((await history(env)).map((entry) => entry.action)).toEqual(["merge", "merge"]);
    expect(await merge(env, { id: null }, id(1), id(2))).toBe("gone");
  });
});
