// Change requests (F5) on a real local D1: what counts as changed, the queue, and what a decision writes.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as changes from "./changes";
import * as d1 from "./d1";
import type { Env } from "./env";
import * as workshops from "./workshops";
import { localD1 } from "./test-d1";

let env: Env;
let dispose: () => Promise<void>;

const ANA = "11111111-1111-4111-8111-000000000001";
const BUDI = "11111111-1111-4111-8111-000000000002";
const SHOP = "33333333-3333-4333-8333-000000000001";
const PHOTO = "https://tambalban.dpdns.org/images/workshops/22222222-2222-4222-8222-000000000001.jpg";

const form = (over: Partial<changes.ChangeForm> = {}): changes.ChangeForm => ({
  name: "Ban Ana", address: "Jalan Contoh 1", phone: "0812-3456-7890", phone_is_whatsapp: true,
  opening_hours: "08.00-17.00", motorcycle_tyres: true, car_tyres: false, truck_tyres: false,
  tubeless_repair: false, vulcanizer: false, balancing: false, spooring: false, roadside_service: false,
  ...over,
});
const current = async () => (await d1.fetchWorkshopByIdD1(env, SHOP))!;
const one = <T>(sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args).first<T>();

beforeAll(async () => {
  ({ env, dispose } = await localD1());
  await env.DB.prepare("INSERT INTO users (id, email) VALUES (?, ?), (?, ?)").bind(ANA, "ana@example.com", BUDI, "budi@example.com").run();
}, 60_000);
afterAll(async () => { await dispose?.(); });

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM change_requests"), env.DB.prepare("DELETE FROM audit_log"), env.DB.prepare("DELETE FROM tambal_ban"),
    env.DB.prepare(`INSERT INTO tambal_ban (id, name, lat, lon, address, phone, whatsapp, opening_hours, motorcycle_tyres, verified)
      VALUES (?, 'Ban Ana', -6.25, 106.79, 'Jalan Contoh 1', '0812-3456-7890', '+62 812 3456 7890', '08.00-17.00', 1, 1)`).bind(SHOP),
  ]);
});

describe("what a sent form changes", () => {
  it("is nothing when it is sent as it was filled in", async () => {
    expect(changes.proposedChanges(await current(), form())).toEqual({});
  });

  it("keeps only the changed fields, an emptied one as null", async () => {
    const sent = form({ name: "Ban Ana Jaya", address: undefined, phone: "0899 111 222", car_tyres: true, image_url: PHOTO });
    expect(changes.proposedChanges(await current(), sent)).toEqual({
      name: "Ban Ana Jaya", address: null, phone: "0899 111 222", whatsapp: "0899 111 222",
      services: ["motorcycle_tyres", "car_tyres"], image_url: PHOTO,
    });
  });

  it("reads the WhatsApp box: unticking drops only a number that was the phone", async () => {
    const same = await current();
    expect(changes.proposedChanges(same, form({ phone_is_whatsapp: false }))).toEqual({ whatsapp: null });
    const separate = { ...same, whatsapp: "0800 000 000" };
    expect(changes.proposedChanges(separate, form({ phone_is_whatsapp: false }))).toEqual({});
    expect(changes.proposedChanges(separate, form({ phone_is_whatsapp: true }))).toEqual({ whatsapp: "0812-3456-7890" });
  });
});

describe("requests and decisions", () => {
  it("keeps one open request per sender and workshop, the newest", async () => {
    await changes.saveChange(env, ANA, SHOP, { phone: "1" }, null);
    await changes.saveChange(env, BUDI, SHOP, { address: "Jalan Lain" }, "pindah");
    await changes.saveChange(env, ANA, SHOP, { phone: "2" }, null);
    const queue = await changes.pendingChanges(env);
    expect(queue.map((item) => [item.sender_email, item.changes, item.note])).toEqual([
      ["budi@example.com", { address: "Jalan Lain" }, "pindah"],
      ["ana@example.com", { phone: "2" }, null],
    ]);
    expect(queue[0]!.workshop).toMatchObject({ id: SHOP, name: "Ban Ana", motorcycle_tyres: true, verified: true });
    expect(await changes.pendingChange(env, ANA, SHOP)).toEqual({ changes: { phone: "2" }, note: null });
    expect(await changes.pendingChange(env, BUDI, "33333333-3333-4333-8333-00000000000f")).toBeNull();
  });

  it("writes only the ticked fields, keeps what was there, and closes the request once", async () => {
    const id = await changes.saveChange(env, ANA, SHOP, { name: "Nama Baru", phone: "0899", services: ["car_tyres"] }, null);
    expect(await changes.applyChange(env, id, ["phone", "services"])).toBe("partially_applied");
    expect(await current()).toMatchObject({ name: "Ban Ana", phone: "0899", motorcycle_tyres: 0, car_tyres: 1, address: "Jalan Contoh 1" });
    const log = await one<{ action: string; actor_kind: string; entity: string; entity_id: string; before: string; after: string }>("SELECT * FROM audit_log");
    expect(log).toMatchObject({ action: "apply_change", actor_kind: "admin", entity: "tambal_ban", entity_id: SHOP });
    expect(JSON.parse(log!.before)).toMatchObject({ phone: "0812-3456-7890", motorcycle_tyres: 1, car_tyres: 0 });
    expect(JSON.parse(log!.after)).toMatchObject({ phone: "0899", motorcycle_tyres: 0, car_tyres: 1 });
    expect(JSON.parse(log!.before)).not.toHaveProperty("name"); // untouched fields are not part of this change
    expect(await one("SELECT status, decided_at IS NOT NULL AS dated FROM change_requests")).toEqual({ status: "partially_applied", dated: 1 });

    expect(await changes.applyChange(env, id, ["name"])).toBe("gone");
    expect((await current()).name).toBe("Ban Ana");
    expect(await one("SELECT COUNT(*) AS n FROM audit_log")).toEqual({ n: 1 });
  });

  it("changes nothing when no proposed field is ticked", async () => {
    const id = await changes.saveChange(env, ANA, SHOP, { phone: "0899" }, null);
    expect(await changes.applyChange(env, id, ["name"])).toBe("nothing");
    expect(await one("SELECT status FROM change_requests")).toEqual({ status: "pending" });
    expect(await changes.applyChange(env, id, ["phone"])).toBe("applied");
  });

  it("does not apply a request that was replaced while the admin was reading it", async () => {
    const seen = await changes.saveChange(env, ANA, SHOP, { phone: "1" }, null);
    await changes.saveChange(env, ANA, SHOP, { phone: "2" }, null);
    expect(await changes.applyChange(env, seen, ["phone"])).toBe("gone");
    expect((await current()).phone).toBe("0812-3456-7890");
  });

  it("applies once when two taps arrive together", async () => {
    const id = await changes.saveChange(env, ANA, SHOP, { phone: "0899" }, null);
    const results = await Promise.all([changes.applyChange(env, id, ["phone"]), changes.applyChange(env, id, ["phone"])]);
    expect(results.sort()).toEqual(["applied", "gone"]);
    expect(await one("SELECT COUNT(*) AS n FROM audit_log")).toEqual({ n: 1 });
  });

  it("rejects once, with a reason the sender sees", async () => {
    const id = await changes.saveChange(env, BUDI, SHOP, { name: "Spam" }, null);
    expect(await changes.rejectChange(env, id, "Bukan nama bengkelnya")).toBe(true);
    expect(await changes.rejectChange(env, id, "lagi")).toBe(false);
    expect(await changes.applyChange(env, id, ["name"])).toBe("gone");
    expect((await current()).name).toBe("Ban Ana");
    expect(await changes.ownChanges(env, BUDI)).toEqual([
      expect.objectContaining({ workshop_id: SHOP, name: "Ban Ana", verified: 1, status: "rejected", decision_note: "Bukan nama bengkelnya" }),
    ]);
    expect(await changes.ownChanges(env, ANA)).toEqual([]);
  });
});

describe("a wrong pin", () => {
  const TO = { lat: -6.2612, lon: 106.8105 };
  const nominatim = vi.fn();
  const area = (address: Record<string, string>) => nominatim.mockResolvedValue(new Response(JSON.stringify({ address })));
  const place = () => one("SELECT lat, lon, address, city, district, province FROM tambal_ban");
  beforeEach(async () => {
    await env.DB.prepare("UPDATE tambal_ban SET city = 'Kota Lama', district = 'Kecamatan Lama'").run();
    nominatim.mockReset();
    vi.stubGlobal("fetch", nominatim);
    env.NOMINATIM_GATE = undefined; // the turn queue is a Durable Object, which this local D1 does not run
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("is one open request beside the data one, and the newest replaces it", async () => {
    await changes.saveChange(env, ANA, SHOP, { phone: "1" }, null);
    await changes.saveLocation(env, ANA, SHOP, { lat: -6.3, lon: 106.8 }, null);
    await changes.saveLocation(env, ANA, SHOP, TO, "di seberang jalan");
    const queue = await changes.pendingChanges(env);
    expect(queue.map((item) => [item.kind, item.changes, item.to])).toEqual([["update", { phone: "1" }, undefined], ["location", {}, TO]]);
    expect(await changes.pendingLocation(env, ANA, SHOP)).toEqual({ point: TO, note: "di seberang jalan" });
    expect(await changes.pendingLocation(env, BUDI, SHOP)).toBeNull();
    expect(await changes.pendingChange(env, ANA, SHOP)).toEqual({ changes: { phone: "1" }, note: null });
    expect((await changes.ownChanges(env, ANA)).map((c) => c.kind)).toEqual(["location", "update"]);
  });

  it("moves the pin and the area under it, keeping the old values", async () => {
    area({ city: "Jakarta Selatan", "ISO3166-2-lvl4": "ID-JK", suburb: "Cilandak" });
    const id = await changes.saveLocation(env, ANA, SHOP, TO, null);
    expect(await changes.applyChange(env, id, [])).toBe("applied");
    expect(await place()).toEqual({ ...TO, address: "Jalan Contoh 1", city: "Jakarta Selatan", district: "Cilandak", province: "DKI Jakarta" });
    const log = await one<{ before: string; after: string }>("SELECT before, after FROM audit_log");
    expect(JSON.parse(log!.before)).toEqual({ lat: -6.25, lon: 106.79, city: "Kota Lama", district: "Kecamatan Lama", province: null });
    expect(JSON.parse(log!.after)).toMatchObject({ ...TO, province: "DKI Jakarta" });
    expect(await changes.applyChange(env, id, [])).toBe("gone");
  });

  it("still moves the pin when the area cannot be looked up, and leaves the area as it was", async () => {
    nominatim.mockRejectedValue(new Error("offline"));
    const id = await changes.saveLocation(env, ANA, SHOP, TO, null);
    expect(await changes.applyChange(env, id, [])).toBe("applied");
    expect(await place()).toMatchObject({ ...TO, city: "Kota Lama", district: "Kecamatan Lama", province: null });
  });
});

describe("closed and duplicate reports", () => {
  const TWIN = "33333333-3333-4333-8333-000000000002";
  const shops = async () => (await env.DB.prepare("SELECT id, verified FROM tambal_ban ORDER BY id").all()).results;
  beforeEach(async () => {
    await env.DB.prepare("INSERT INTO tambal_ban (id, name, lat, lon, verified) VALUES (?, 'Ban Ana 2', -6.2501, 106.79, 1)").bind(TWIN).run();
  });

  it("queues each beside the workshop, one open per kind, the duplicate with its twin", async () => {
    await changes.saveReport(env, ANA, SHOP, "closed", { state: "unsure" }, null);
    await changes.saveReport(env, ANA, SHOP, "closed", { state: "moved" }, "pindah");
    await changes.saveReport(env, ANA, SHOP, "duplicate", { other_id: TWIN }, null);
    const queue = await changes.pendingChanges(env);
    expect(queue.map((item) => [item.kind, item.state, item.other?.name, item.note])).toEqual([
      ["closed", "moved", undefined, "pindah"], ["duplicate", undefined, "Ban Ana 2", null],
    ]);
    expect(queue[1]!.other).toMatchObject({ id: TWIN, lat: -6.2501, verified: true });
  });

  it("takes a closed workshop off the map once, and records it", async () => {
    const id = await changes.saveReport(env, ANA, SHOP, "closed", { state: "closed" }, null);
    expect(await changes.applyChange(env, id, [])).toBe("applied");
    expect(await shops()).toEqual([{ id: SHOP, verified: 0 }, { id: TWIN, verified: 1 }]);
    const log = await one<{ before: string; after: string; entity_id: string }>("SELECT * FROM audit_log");
    expect([log!.entity_id, JSON.parse(log!.before), JSON.parse(log!.after)]).toMatchObject([SHOP, { verified: 1, status: "published" }, { verified: 0, status: "closed" }]);
    expect(await workshops.closedById(env, SHOP)).toMatchObject({ name: "Ban Ana" });
    expect(await changes.applyChange(env, id, [])).toBe("gone");
  });

  it("unpublishes whichever of the two the admin picks, and nothing else", async () => {
    const id = await changes.saveReport(env, ANA, SHOP, "duplicate", { other_id: TWIN }, null);
    expect(await changes.applyChange(env, id, [], "33333333-3333-4333-8333-00000000000f")).toBe("nothing");
    expect(await changes.applyChange(env, id, [])).toBe("nothing");
    expect(await changes.applyChange(env, id, [], TWIN)).toBe("applied");
    expect(await shops()).toEqual([{ id: SHOP, verified: 1 }, { id: TWIN, verified: 0 }]);
  });
});
