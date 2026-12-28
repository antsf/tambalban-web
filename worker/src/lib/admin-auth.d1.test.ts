// The admin gate against a real local D1: role accounts, and the shared password behind its flag.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../routes";
import { setSessionCookie } from "./admin-auth";
import * as d1 from "./d1";
import type { Env } from "./env";
import { localD1 } from "./test-d1";

let env: Env;
let dispose: () => Promise<void>;
let admin: string;
let user: string;

const signIn = async (email: string, role: string) => {
  const made = await d1.createUser(env, email, null);
  await env.DB.prepare("UPDATE users SET role = ? WHERE id = ?").bind(role, made.id).run();
  return `tb_access_token=${(await d1.createSession(env, made.id)).token}`;
};
const open = async (path: string, Cookie: string, more: Partial<Env> = {}) => (await app.request(path, { headers: { Cookie } }, { ...env, ...more })).status;

beforeAll(async () => {
  ({ env, dispose } = await localD1());
  env.ADMIN_SESSION_SECRET = "test-secret";
  admin = await signIn("admin@example.com", "admin");
  user = await signIn("user@example.com", "user");
}, 60_000);
afterAll(async () => { await dispose?.(); });

describe("admin gate", () => {
  it("lets an admin account in and keeps other accounts out", async () => {
    expect(await open("/admin", admin)).toBe(200);
    expect(await open("/admin", user)).toBe(302);
    expect(await open("/api/admin/submissions", user)).toBe(401);
  });
  it("accepts the shared password until the flag turns it off", async () => {
    const shared = (await setSessionCookie("test-secret", false)).split(";")[0]!;
    expect(await open("/admin", shared, { ADMIN_SHARED_PASSWORD: "1" })).toBe(200);
    expect(await open("/admin", shared, { ADMIN_SHARED_PASSWORD: "0" })).toBe(302);
    expect(await open("/admin", admin, { ADMIN_SHARED_PASSWORD: "0" })).toBe(200);
  });
  it("logging out of the admin area ends an admin account's session", async () => {
    const gone = await signIn("admin2@example.com", "admin");
    await app.request("/api/admin/logout", { headers: { Cookie: gone } }, env);
    expect(await open("/admin", gone)).toBe(302);
  });
});
