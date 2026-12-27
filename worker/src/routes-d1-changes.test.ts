// The app's suggestion API (F5) on a real local D1.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as d1 from "./lib/d1";
import type { Env } from "./lib/env";
import { localD1 } from "./lib/test-d1";
import { appD1 } from "./routes-d1";

let env: Env;
let dispose: () => Promise<void>;
let token: string;
const ANA = "11111111-1111-4111-8111-000000000001";
const SHOP = "33333333-3333-4333-8333-000000000001";
const TWIN = "33333333-3333-4333-8333-000000000002";

beforeAll(async () => {
  ({ env, dispose } = await localD1());
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id, email) VALUES (?, 'ana@example.com')").bind(ANA),
    env.DB.prepare("INSERT INTO tambal_ban (id, name, lat, lon, verified) VALUES (?, 'Ban Ana', -6.25, 106.79, 1), (?, 'Ban Ana 2', -6.2501, 106.79, 1)").bind(SHOP, TWIN),
  ]);
  token = (await d1.createSession(env, ANA)).token;
}, 60_000);
afterAll(async () => { await dispose?.(); });

let address = 0;
const call = (path: string, body?: unknown, auth = token) =>
  appD1.request(path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": `198.19.0.${++address}`, ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }, env);

describe("/api/v2 suggestions", () => {
  it("needs a session to send or to read one's own", async () => {
    expect((await call(`/api/v2/workshops/${SHOP}/changes`, { name: "X" }, "")).status).toBe(401);
    expect((await call("/api/v2/me/changes", undefined, "")).status).toBe(401);
    expect((await call("/api/v2/me/changes", undefined, "nope")).status).toBe(401);
  });

  it("takes every kind under the web form's rules, and lists them back", async () => {
    const form = { name: "Ban Ana Jaya", motorcycle_tyres: false };
    expect((await call(`/api/v2/workshops/${SHOP}/changes`, form)).status).toBe(201);
    expect((await call(`/api/v2/workshops/${SHOP}/changes`, { kind: "location", lat: -6.251, lon: 106.79, note: "geser" })).status).toBe(201);
    expect((await call(`/api/v2/workshops/${SHOP}/changes`, { kind: "closed", state: "moved" })).status).toBe(201);
    expect((await call(`/api/v2/workshops/${SHOP}/changes`, { kind: "duplicate", other_id: TWIN })).status).toBe(201);
    const same = await call(`/api/v2/workshops/${SHOP}/changes`, { kind: "location", lat: -6.25, lon: 106.79 });
    expect([same.status, await same.json()]).toEqual([400, { error: "Pin belum digeser." }]);
    expect((await call("/api/v2/workshops/33333333-3333-4333-8333-00000000000f/changes", form)).status).toBe(404);

    const mine = (await (await call("/api/v2/me/changes")).json()) as Array<Record<string, unknown>>;
    expect(mine.map((one) => one.kind)).toEqual(["duplicate", "closed", "location", "update"]);
    expect(mine[2]).toMatchObject({ status: "pending", note: "geser", verified: true, payload: { lat: -6.251, lon: 106.79 } });
  });

  it("names the workshops a duplicate report may point at", async () => {
    const twins = (await (await call(`/api/v2/workshops/${SHOP}/twins`)).json()) as Array<{ id: string; meters: number }>;
    expect(twins.map((twin) => [twin.id, Math.round(twin.meters)])).toEqual([[TWIN, 11]]);
    expect((await call("/api/v2/workshops/bad/twins")).status).toBe(400);
  });
});
