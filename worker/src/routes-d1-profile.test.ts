// Editing the app's profile on a real local D1.
import { afterAll, beforeAll, expect, it } from "vitest";
import * as d1 from "./lib/d1";
import type { Env } from "./lib/env";
import { localD1 } from "./lib/test-d1";
import { appD1 } from "./routes-d1";

let env: Env;
let dispose: () => Promise<void>;
let token: string;
const ANA = "11111111-1111-4111-8111-000000000001";
const PHOTO = "https://example.com/ana.webp";

beforeAll(async () => {
  ({ env, dispose } = await localD1());
  await env.DB.prepare("INSERT INTO users (id, email, username, full_name, phone, avatar_url) VALUES (?, 'ana@example.com', 'ana', 'Ana', '0812', ?)").bind(ANA, PHOTO).run();
  token = (await d1.createSession(env, ANA)).token;
}, 60_000);
afterAll(async () => { await dispose?.(); });

const patch = async (body: unknown) => {
  const res = await appD1.request("/api/v2/profile", {
    method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body),
  }, env);
  expect(res.status).toBe(200);
  return res.json();
};

it("changes only the fields that are sent, and empties the ones sent empty", async () => {
  expect(await patch({ full_name: "Ana Baru", phone: "0813" })).toMatchObject({ username: "ana", full_name: "Ana Baru", phone: "0813", avatar_url: PHOTO });
  expect(await patch({ avatar_url: `${PHOTO}?2` })).toMatchObject({ username: "ana", full_name: "Ana Baru", phone: "0813", avatar_url: `${PHOTO}?2` });
  expect(await patch({ phone: " " })).toMatchObject({ full_name: "Ana Baru", phone: null, avatar_url: `${PHOTO}?2` });
  expect(await patch({})).toMatchObject({ username: "ana", full_name: "Ana Baru", phone: null });
});
