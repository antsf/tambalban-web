import { describe, expect, it, vi, beforeEach } from "vitest";
import { app } from "./routes";
import * as d1 from "./lib/d1";
import * as r2 from "./lib/r2";
import * as legacyAuth from "./lib/legacy-auth";
import * as access from "./lib/access";
import * as moderation from "./lib/moderation";
import type { Env } from "./lib/env";
import { setSessionCookie } from "./lib/admin-auth";
import { resizeUploadImage } from "./lib/image";
import { rateLimit } from "./lib/rate-limit";

vi.mock("./lib/rate-limit", async (importOriginal) => ({
  ...await importOriginal<typeof import("./lib/rate-limit")>(), rateLimit: vi.fn(() => true),
}));

vi.mock("./lib/access", async (importOriginal) => ({
  ...await importOriginal<typeof import("./lib/access")>(),
  markAdminLoginVerified: vi.fn(), setUserStatus: vi.fn(), fetchAdminUsersAccess: vi.fn(),
}));
vi.mock("./lib/moderation", () => ({
  decideWorkshop: vi.fn(), fetchPendingWorkshops: vi.fn(), fetchOwnModeratedWorkshops: vi.fn(),
}));

vi.mock("./lib/d1", () => ({
  fetchUnverifiedD1: vi.fn(),
  fetchAllWorkshopsD1: vi.fn(),
  fetchVerifiedWorkshopsD1: vi.fn(),
  fetchWorkshopByIdD1: vi.fn(),
  publishWorkshopD1: vi.fn(),
  removeWorkshopD1: vi.fn(),
  bulkPublishD1: vi.fn(),
  bulkRemoveD1: vi.fn(),
  fetchUsersD1: vi.fn(),
  fetchAllReviewsD1: vi.fn(),
  getSessionUser: vi.fn(),
  findUserByEmail: vi.fn(),
  hashPassword: vi.fn(async (p: string) => `hashed:${p}`),
  verifyPassword: vi.fn(async (p: string, h: string) => h === `hashed:${p}`),
  createUser: vi.fn(),
  createSession: vi.fn(),
  setPasswordHash: vi.fn(),
  deleteSession: vi.fn(),
  insertWorkshopD1: vi.fn(),

  toWorkshop: vi.fn((r: any) => ({
    ...r,
    verified: !!r.verified,
    motorcycle_tyres: !!r.motorcycle_tyres,
    car_tyres: !!r.car_tyres,
    truck_tyres: !!r.truck_tyres,
    tubeless_repair: !!r.tubeless_repair,
    vulcanizer: !!r.vulcanizer,
    balancing: !!r.balancing,
    spooring: !!r.spooring,
    roadside_service: !!r.roadside_service,
  })),
}));

vi.mock("./lib/r2", () => ({
  uploadWorkshopImage: vi.fn(),
}));

vi.mock("./lib/legacy-auth", () => ({
  verifyAgainstSupabaseAuth: vi.fn(),
}));

vi.mock("./lib/image", () => ({
  resizeUploadImage: vi.fn(() => new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer as ArrayBuffer),
}));

const env: Env = {
  NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
  SUPABASE_SERVICE_ROLE_KEY: "service-role",
  ADMIN_PASSWORD: "hunter2",
  ADMIN_SESSION_SECRET: "test-secret",
  // Not exercised by any route under test here — see routes-d1.test.ts for the D1 surface.
  DB: { prepare: vi.fn(() => ({ bind: vi.fn().mockReturnThis(), first: vi.fn(async () => currentAccess), all: vi.fn(async () => ({ results: privateModerationRows })) })) } as unknown as D1Database,
  WORKSHOPS_BUCKET: { get: vi.fn(), put: vi.fn() } as unknown as R2Bucket,
  AVATARS_BUCKET: { get: vi.fn(), put: vi.fn() } as unknown as R2Bucket,
};

const UUID = "50493a0c-45be-480e-84f0-67814df98f29";
const OTHER_UUID = "50493a0c-45be-480e-84f0-67814df98f30";
let currentAccess: access.UserAccess | null;
let privateModerationRows: Record<string, unknown>[] = [];

/** D1 session tokens are opaque — a test "logs in" by mocking getSessionUser to resolve
 * this token to a user, then sending it as the tb_access_token cookie. */
const FAKE_SESSION_TOKEN = "fake-session-token";
const FAKE_USER: d1.UserRow = {
  id: UUID,
  email: "user@example.com",
  username: null,
  full_name: null,
  phone: null,
  avatar_url: null,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

function loggedInCookie(): string {
  vi.mocked(d1.getSessionUser).mockResolvedValue(FAKE_USER);
  return `tb_access_token=${FAKE_SESSION_TOKEN}`;
}

async function adminCookie(): Promise<string> {
  const cookie = await setSessionCookie(env.ADMIN_SESSION_SECRET, false);
  return cookie.split(";")[0];
}

function validSubmissionBody() {
  return {
    name: "Tambal Ban Jaya",
    lat: -6.2,
    lon: 106.8,
    city: "Jakarta",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(rateLimit).mockReturnValue(true);
  vi.mocked(d1.getSessionUser).mockReset();
  currentAccess = { user_id: UUID, role: "user", status: "active", admin_login_verified_at: null };
  privateModerationRows = [];
  vi.mocked(moderation.decideWorkshop).mockReset().mockImplementation(async (_env, _actor, _id, status) => ({ ok: true, status }));
  vi.mocked(moderation.fetchPendingWorkshops).mockResolvedValue([]);
  vi.mocked(moderation.fetchOwnModeratedWorkshops).mockResolvedValue([]);
  vi.mocked(access.setUserStatus).mockReset().mockResolvedValue({ ok: true });
});

describe("account login and privilege input boundaries", () => {
  function loginRequest(path = "/api/auth/login", payload: Record<string, unknown> = {}) {
    return app.request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "admin@example.invalid", password: "password123", ...payload }) }, { ...env, ADMIN_AUTH_MODE: "roles" });
  }
  function credentials(legacy = false) {
    currentAccess = { user_id: UUID, role: "admin", status: "active", admin_login_verified_at: null };
    vi.mocked(d1.findUserByEmail).mockResolvedValue({ ...FAKE_USER, password_hash: legacy ? null : "hashed:password123" });
    vi.mocked(d1.createSession).mockResolvedValue({ token: "new-admin-token", expiresAt: "2099-01-01T00:00:00Z" });
  }

  it.each([false, true])("marks verified admin login only after password proof (legacy=%s)", async (legacy) => {
    credentials(legacy);
    vi.mocked(legacyAuth.verifyAgainstSupabaseAuth).mockResolvedValue(true);
    const res = await loginRequest();
    expect(res.status).toBe(200);
    expect(res.headers.get("HX-Redirect")).toBe("/admin");
    expect(res.headers.get("Set-Cookie")).toContain("tb_access_token=new-admin-token");
    expect(res.headers.get("Set-Cookie")).not.toContain("tb_admin_session");
    expect(access.markAdminLoginVerified).toHaveBeenCalledExactlyOnceWith(expect.anything(), UUID);
    const proof = legacy ? vi.mocked(legacyAuth.verifyAgainstSupabaseAuth) : vi.mocked(d1.verifyPassword);
    expect(proof.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(access.markAdminLoginVerified).mock.invocationCallOrder[0]);
  });

  it("delegates roles-mode admin login to normal account authentication", async () => {
    credentials();
    const res = await loginRequest("/api/admin/login");
    expect(res.status).toBe(200);
    expect(res.headers.get("HX-Redirect")).toBe("/admin");
    expect(access.markAdminLoginVerified).toHaveBeenCalledTimes(1);
  });

  it("does not accept the recovery password alone in roles mode", async () => {
    const res = await app.request("/api/admin/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: env.ADMIN_PASSWORD }) }, { ...env, ADMIN_AUTH_MODE: "roles" });
    expect(res.status).toBe(400);
    expect(res.headers.get("Set-Cookie")).toBeNull();
    expect(access.markAdminLoginVerified).not.toHaveBeenCalled();
  });

  it("never marks failed or suspended admin logins verified", async () => {
    credentials();
    const wrong = await loginRequest("/api/auth/login", { password: "incorrect123" });
    expect(wrong.status).toBe(400);
    currentAccess!.status = "suspended";
    const suspended = await loginRequest();
    expect(suspended.status).toBe(400);
    expect(access.markAdminLoginVerified).not.toHaveBeenCalled();
    expect(d1.createSession).not.toHaveBeenCalled();
  });

  it("does not turn forged account inputs into role writes or admin sessions", async () => {
    credentials();
    currentAccess!.role = "user";
    const res = await loginRequest("/api/auth/login", { role: "admin", status: "active", admin_login_verified_at: "forged" });
    expect(res.status).toBe(200);
    expect(res.headers.get("HX-Redirect")).toBe("/submit");
    expect(access.markAdminLoginVerified).not.toHaveBeenCalled();
    expect(access.setUserStatus).not.toHaveBeenCalled();
  });

  it("strips reserved registration fields before writes", async () => {
    vi.mocked(d1.findUserByEmail).mockResolvedValue(null);
    vi.mocked(d1.createUser).mockResolvedValue(FAKE_USER);
    vi.mocked(d1.createSession).mockResolvedValue({ token: "normal-token", expiresAt: "2099-01-01T00:00:00Z" });
    const res = await app.request("/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "normal@example.invalid", password: "password123", role: "admin", status: "active", admin_login_verified_at: "forged" }) }, env);
    expect(res.status).toBe(200);
    expect(d1.createUser).toHaveBeenCalledExactlyOnceWith(env, "normal@example.invalid", "hashed:password123");
    expect(access.markAdminLoginVerified).not.toHaveBeenCalled();
    expect(access.setUserStatus).not.toHaveBeenCalled();
  });

  it("rate limits password proof attempts", async () => {
    vi.mocked(rateLimit).mockReturnValue(false);
    const res = await loginRequest();
    expect(res.status).toBe(429);
    expect(d1.findUserByEmail).not.toHaveBeenCalled();
  });
});

describe("role rollout security", () => {
  it("rejects a legacy-only cookie in roles mode", async () => {
    vi.mocked(d1.fetchUnverifiedD1).mockResolvedValue([]);
    const res = await app.request("/api/admin/submissions", { headers: { Cookie: await adminCookie() } }, { ...env, ADMIN_AUTH_MODE: "roles" });
    expect(res.status).toBe(401);
    expect(d1.fetchUnverifiedD1).not.toHaveBeenCalled();
  });

  it("rejects cross-origin cookie mutations even with an arbitrary bearer header", async () => {
    const res = await app.request(`/api/admin/submissions/${UUID}/publish`, {
      method: "POST", headers: { Cookie: await adminCookie(), Origin: "https://attacker.example", Authorization: "Bearer invalid" },
    }, env);
    expect(res.status).toBe(403);
    expect(d1.publishWorkshopD1).not.toHaveBeenCalled();
  });
});

describe("account admins and auditable mutations", () => {
  function accountAdmin() {
    currentAccess = { user_id: UUID, role: "admin", status: "active", admin_login_verified_at: null };
    return loggedInCookie();
  }

  it("uses live account roles in HTML session context and /admin guards", async () => {
    const cookie = accountAdmin();
    const page = await app.request("/admin", { headers: { Cookie: cookie } }, { ...env, ADMIN_AUTH_MODE: "roles" });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("/admin/users");
    const login = await app.request("/login", { headers: { Cookie: cookie } }, env);
    expect(login.headers.get("Location")).toBe("/admin");
    expect(access.markAdminLoginVerified).not.toHaveBeenCalled();
  });

  it.each(["normal", "suspended", "revoked", "expired"])("denies %s accounts on HTML and mutation routes", async (state) => {
    const cookie = accountAdmin();
    if (state === "normal" || state === "revoked") currentAccess!.role = "user";
    if (state === "suspended") currentAccess!.status = "suspended";
    if (state === "expired") vi.mocked(d1.getSessionUser).mockResolvedValue(null);
    const page = await app.request("/admin", { headers: { Cookie: cookie } }, { ...env, ADMIN_AUTH_MODE: "roles" });
    expect(page.status).toBe(302);
    expect(page.headers.get("Location")).toBe("/admin/login");
    const res = await app.request(`/api/admin/submissions/${OTHER_UUID}/publish`, { method: "POST", headers: { Cookie: cookie } }, { ...env, ADMIN_AUTH_MODE: "roles" });
    expect(res.status).toBe(401);
    expect(moderation.decideWorkshop).not.toHaveBeenCalled();
  });

  it("fails closed on access DB errors without exposing them", async () => {
    const cookie = accountAdmin();
    vi.mocked(env.DB.prepare).mockImplementationOnce(() => { throw new Error("private DB credentials"); });
    const res = await app.request("/api/admin/submissions", { headers: { Cookie: cookie } }, env);
    expect(res.status).toBe(401);
    expect(await res.text()).not.toContain("private DB credentials");
    expect(moderation.fetchPendingWorkshops).not.toHaveBeenCalled();
  });

  it("requires a real account identity for reject/status even during legacy rollback", async () => {
    for (const path of [`/api/admin/submissions/${OTHER_UUID}/reject`, `/api/admin/users/${OTHER_UUID}/status`]) {
      const res = await app.request(path, { method: "POST", headers: { Cookie: await adminCookie(), "Content-Type": "application/json" }, body: JSON.stringify({ reason: "duplicate", status: "suspended" }) }, env);
      expect(res.status).toBe(403);
    }
    expect(moderation.decideWorkshop).not.toHaveBeenCalled();
    expect(access.setUserStatus).not.toHaveBeenCalled();
  });

  it("rejects with a trimmed reason using the authenticated actor, not a supplied actor", async () => {
    const cookie = accountAdmin();
    const res = await app.request(`/api/admin/submissions/${OTHER_UUID}/reject`, { method: "POST", headers: { Cookie: cookie, Origin: "http://localhost", "Content-Type": "application/json" }, body: JSON.stringify({ reason: "  duplicate  ", userId: OTHER_UUID }) }, env);
    expect(res.status).toBe(200);
    expect(moderation.decideWorkshop).toHaveBeenCalledExactlyOnceWith(env, { kind: "user", userId: UUID }, OTHER_UUID, "rejected", "duplicate");
    expect(await res.text()).toContain("hx-swap-oob");
  });

  it("changes status with the real actor and strips role promotion", async () => {
    const cookie = accountAdmin();
    const res = await app.request(`/api/admin/users/${OTHER_UUID}/status`, { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify({ status: "suspended", role: "admin", userId: OTHER_UUID }) }, env);
    expect(res.status).toBe(200);
    expect(access.setUserStatus).toHaveBeenCalledExactlyOnceWith(env, UUID, OTHER_UUID, "suspended");
    expect(res.headers.get("HX-Refresh")).toBe("true");
  });

  it.each([404, 409] as const)("preserves controlled moderation failures (%s)", async (status) => {
    const cookie = accountAdmin();
    vi.mocked(moderation.decideWorkshop).mockResolvedValue({ ok: false, status, error: "Tidak tersedia" });
    const res = await app.request(`/api/admin/submissions/${OTHER_UUID}/publish`, { method: "POST", headers: { Cookie: cookie } }, env);
    expect(res.status).toBe(status);
  });

  it("reports actual bulk successes, deduplicates IDs, and does not bypass rejected state", async () => {
    const cookie = accountAdmin();
    vi.mocked(moderation.decideWorkshop).mockResolvedValueOnce({ ok: true, status: "approved" }).mockResolvedValueOnce({ ok: false, status: 409, error: "Already rejected" });
    const res = await app.request("/api/admin/bulk/publish", { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify({ ids: [UUID, UUID, OTHER_UUID] }) }, env);
    expect(res.status).toBe(409);
    expect(await res.text()).toContain("1 kiriman diterbitkan; 1 gagal");
    expect(moderation.decideWorkshop).toHaveBeenCalledTimes(2);
    expect(d1.bulkPublishD1).not.toHaveBeenCalled();
  });

  it("reads only the signed-in owner's submissions, never query-string identity", async () => {
    const cookie = loggedInCookie();
    const res = await app.request(`/my-submissions?user_id=${OTHER_UUID}`, { headers: { Cookie: cookie } }, env);
    expect(res.status).toBe(200);
    expect(moderation.fetchOwnModeratedWorkshops).toHaveBeenCalledExactlyOnceWith(env, FAKE_USER.id);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("redirects anonymous owners to login", async () => {
    const res = await app.request("/my-submissions", {}, env);
    expect(res.headers.get("Location")).toBe("/login");
    expect(moderation.fetchOwnModeratedWorkshops).not.toHaveBeenCalled();
  });

  it("uses the safe enriched admin-user query", async () => {
    const cookie = accountAdmin();
    vi.mocked(access.fetchAdminUsersAccess).mockResolvedValue({ users: [], total: 0 });
    const res = await app.request("/admin/users?search=alice", { headers: { Cookie: cookie } }, env);
    expect(res.status).toBe(200);
    expect(access.fetchAdminUsersAccess).toHaveBeenCalledExactlyOnceWith(env, "alice");
    expect(d1.fetchUsersD1).not.toHaveBeenCalled();
  });

  it("enriches admin all-data fragments with terminal state and escaped feedback", async () => {
    const cookie = accountAdmin();
    vi.mocked(d1.fetchAllWorkshopsD1).mockResolvedValue([{ id: OTHER_UUID, name: "Fixture workshop", lat: -6.2, lon: 106.8, verified: 0, source: "user", created_at: "2026-01-01T00:00:00Z" } as d1.WorkshopRowD1]);
    privateModerationRows = [{ workshop_id: OTHER_UUID, moderation_status: "rejected", rejection_reason: "<script>not suitable</script>", decided_by: UUID, decided_at: "2026-01-02T00:00:00Z" }];
    const res = await app.request("/api/admin/workshops", { headers: { Cookie: cookie, "HX-Request": "true" } }, env);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('data-status="rejected"');
    expect(html).toContain("&lt;script&gt;not suitable&lt;/script&gt;");
    expect(html).not.toContain(`<script>not suitable</script>`);
    expect(html).not.toContain(`/api/admin/submissions/${OTHER_UUID}/publish`);
    // Permanent deletion is a separately labelled UI action; the server explicitly
    // refuses it (covered above) rather than using it as a moderation decision.
    expect(html).toContain("Hapus permanen");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it.each([404, 409] as const)("preserves controlled status errors (%s)", async (status) => {
    const cookie = accountAdmin();
    vi.mocked(access.setUserStatus).mockResolvedValue({ ok: false, status, error: "Tidak tersedia" });
    const res = await app.request(`/api/admin/users/${OTHER_UUID}/status`, { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify({ status: "suspended" }) }, env);
    expect(res.status).toBe(status);
    expect(res.headers.get("HX-Refresh")).toBeNull();
  });

  it("rejects foreign Fetch Metadata, null origins, and referers on cookie mutations", async () => {
    const cookie = accountAdmin();
    const foreignHeaders: Record<string, string>[] = [{ "Sec-Fetch-Site": "cross-site" }, { Origin: "null" }, { Referer: "https://attacker.example/page" }];
    for (const extra of foreignHeaders) {
      const res = await app.request(`/api/admin/submissions/${OTHER_UUID}/publish`, { method: "POST", headers: { Cookie: cookie, ...extra } }, env);
      expect(res.status).toBe(403);
    }
    expect(moderation.decideWorkshop).not.toHaveBeenCalled();
  });
});

describe("admin gate (publish/remove state machine)", () => {
  it("rejects publish without an admin session", async () => {
    const res = await app.request(`/api/admin/submissions/${UUID}/publish`, { method: "POST" }, env);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
    expect(d1.publishWorkshopD1).not.toHaveBeenCalled();
  });

  it("rejects remove without an admin session", async () => {
    const res = await app.request(`/api/admin/submissions/${UUID}/remove`, { method: "POST" }, env);
    expect(res.status).toBe(401);
    expect(d1.removeWorkshopD1).not.toHaveBeenCalled();
  });

  it("publishes a submission with a valid admin session", async () => {
    const cookie = await adminCookie();
    const res = await app.request(
      `/api/admin/submissions/${UUID}/publish`,
      { method: "POST", headers: { Cookie: cookie } },
      env,
    );
    expect(res.status).toBe(200);
    expect(moderation.decideWorkshop).toHaveBeenCalledWith(env, { kind: "legacy", userId: null }, UUID, "approved");
    expect((await res.text()).toLowerCase()).toContain("diterbitkan");
  });

  it("disables the unaudited permanent-delete route even for admins", async () => {
    const cookie = await adminCookie();
    const res = await app.request(
      `/api/admin/submissions/${UUID}/remove`,
      { method: "POST", headers: { Cookie: cookie } },
      env,
    );
    expect(res.status).toBe(409);
    expect(d1.removeWorkshopD1).not.toHaveBeenCalled();
  });

  it("rejects publish with a malformed ID without touching the DB", async () => {
    const cookie = await adminCookie();
    const res = await app.request(
      "/api/admin/submissions/not-a-uuid/publish",
      { method: "POST", headers: { Cookie: cookie } },
      env,
    );
    expect(res.status).toBe(400);
    expect(d1.publishWorkshopD1).not.toHaveBeenCalled();
  });

  it("rejects remove with a malformed ID without touching the DB", async () => {
    const cookie = await adminCookie();
    const res = await app.request(
      "/api/admin/submissions/not-a-uuid/remove",
      { method: "POST", headers: { Cookie: cookie } },
      env,
    );
    expect(res.status).toBe(400);
    expect(d1.removeWorkshopD1).not.toHaveBeenCalled();
  });

  it("forwards DB failures as a 502 without leaking error text", async () => {
    vi.mocked(moderation.decideWorkshop).mockRejectedValue(new Error("service_role leaked detail"));
    const cookie = await adminCookie();
    const res = await app.request(
      `/api/admin/submissions/${UUID}/publish`,
      { method: "POST", headers: { Cookie: cookie } },
      env,
    );
    expect(res.status).toBe(502);
    const body = await res.text();
    expect(body).not.toContain("service_role leaked detail");
    expect(body.toLowerCase()).toContain("gagal menerbitkan");
  });
});

describe("bulk publish/remove", () => {
  it("accepts a valid UUID list", async () => {
    const cookie = await adminCookie();
    const res = await app.request(
      "/api/admin/bulk/publish",
      { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify({ ids: [UUID, OTHER_UUID] }) },
      env,
    );
    expect(res.status).toBe(200);
    expect(moderation.decideWorkshop).toHaveBeenCalledTimes(2);
    expect(moderation.decideWorkshop).toHaveBeenNthCalledWith(2, env, { kind: "legacy", userId: null }, OTHER_UUID, "approved");
  });

  it("drops malformed UUIDs before calling the DB", async () => {
    const cookie = await adminCookie();
    const res = await app.request(
      "/api/admin/bulk/publish",
      { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify({ ids: [UUID, "not-a-uuid", "123"] }) },
      env,
    );
    expect(res.status).toBe(200);
    expect(moderation.decideWorkshop).toHaveBeenCalledExactlyOnceWith(env, { kind: "legacy", userId: null }, UUID, "approved");
  });

  it("rejects an empty ID list without touching the DB", async () => {
    const cookie = await adminCookie();
    const res = await app.request(
      "/api/admin/bulk/remove",
      { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify({ ids: [] }) },
      env,
    );
    expect(res.status).toBe(400);
    expect(d1.bulkRemoveD1).not.toHaveBeenCalled();
  });

  it("rejects bulk publish without admin", async () => {
    const res = await app.request(
      "/api/admin/bulk/publish",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: [UUID] }) },
      env,
    );
    expect(res.status).toBe(401);
    expect(d1.bulkPublishD1).not.toHaveBeenCalled();
  });
});

describe("public workshop API", () => {
  it("returns verified rows from the DB layer", async () => {
    vi.mocked(d1.fetchVerifiedWorkshopsD1).mockResolvedValue([]);
    const res = await app.request("/api/workshops?minLat=-11&maxLat=6&minLng=95&maxLng=141", {}, env);
    expect(res.status).toBe(200);
    expect(d1.fetchVerifiedWorkshopsD1).toHaveBeenCalled();
    expect(d1.fetchUnverifiedD1).not.toHaveBeenCalled();
  });

  it("rejects invalid bbox", async () => {
    const res = await app.request("/api/workshops?minLat=6&maxLat=-11", {}, env);
    expect(res.status).toBe(400);
  });
});

describe("submissions", () => {
  it("rejects unauthenticated submissions", async () => {
    const res = await app.request(
      "/api/submissions",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(validSubmissionBody()) },
      env,
    );
    expect(res.status).toBe(401);
    expect(d1.insertWorkshopD1).not.toHaveBeenCalled();
  });

  it("rejects an out-of-Indonesia submission without inserting", async () => {
    const cookie = loggedInCookie();
    const res = await app.request(
      "/api/submissions",
      { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify({ ...validSubmissionBody(), lat: 7 }) },
      env,
    );
    expect(res.status).toBe(400);
    expect(d1.insertWorkshopD1).not.toHaveBeenCalled();
  });

  it("inserts as the logged-in user, never trusting a client-supplied user_id", async () => {
    vi.mocked(d1.insertWorkshopD1).mockResolvedValue({} as never);
    const cookie = loggedInCookie();
    const res = await app.request(
      "/api/submissions",
      {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ ...validSubmissionBody(), user_id: "someone-else" }),
      },
      env,
    );
    expect(res.status).toBe(200);
    expect(d1.insertWorkshopD1).toHaveBeenCalledWith(env, FAKE_USER.id, expect.objectContaining({ name: "Tambal Ban Jaya" }));
  });

  it("forwards DB failures as 502 without leaking error text", async () => {
    vi.mocked(d1.insertWorkshopD1).mockRejectedValue(new Error("insert detail"));
    const cookie = loggedInCookie();
    const res = await app.request(
      "/api/submissions",
      { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify(validSubmissionBody()) },
      env,
    );
    expect(res.status).toBe(502);
    const body = await res.text();
    expect(body).not.toContain("insert detail");
    expect(body.toLowerCase()).toContain("gagal menyimpan");
  });
});

describe("image upload", () => {
  it("resizes to webp before uploading to R2", async () => {
    vi.mocked(r2.uploadWorkshopImage).mockResolvedValue("https://tambalban-web.antsf.workers.dev/images/workshops/x.webp");
    const cookie = loggedInCookie();
    const form = new FormData();
    form.append("file", new File([new Uint8Array(8)], "photo.png", { type: "image/png" }));
    const res = await app.request(
      "/api/upload",
      { method: "POST", headers: { Cookie: cookie }, body: form },
      env,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://tambalban-web.antsf.workers.dev/images/workshops/x.webp" });
    expect(resizeUploadImage).toHaveBeenCalledTimes(1);
    const uploaded = vi.mocked(r2.uploadWorkshopImage).mock.calls[0];
    expect(uploaded[1]).toBeInstanceOf(ArrayBuffer);
    expect(uploaded[2]).toBe("image/webp");
    expect(uploaded[3]).toBe("webp");
  });

  it("rejects an undecodable image as a 400 client error", async () => {
    vi.mocked(resizeUploadImage).mockImplementation(() => {
      throw new Error("bad image");
    });
    const cookie = loggedInCookie();
    const form = new FormData();
    form.append("file", new File([new Uint8Array(8)], "x.jpg", { type: "image/jpeg" }));
    const res = await app.request(
      "/api/upload",
      { method: "POST", headers: { Cookie: cookie }, body: form },
      env,
    );
    expect(res.status).toBe(400);
    expect(r2.uploadWorkshopImage).not.toHaveBeenCalled();
  });

  it("does not leak the underlying upload error to the client", async () => {
    vi.mocked(resizeUploadImage).mockReturnValue(new Uint8Array([9]).buffer as ArrayBuffer);
    vi.mocked(r2.uploadWorkshopImage).mockRejectedValue(new Error("r2 token leak"));
    const cookie = loggedInCookie();
    const form = new FormData();
    form.append("file", new File([new Uint8Array(8)], "x.jpg", { type: "image/jpeg" }));
    const res = await app.request(
      "/api/upload",
      { method: "POST", headers: { Cookie: cookie }, body: form },
      env,
    );
    expect(res.status).toBe(500);
    const body = await res.text();
    expect(body).not.toContain("r2 token leak");
    expect(body).toContain("Gagal mengunggah foto");
  });
});

describe("POST /api/auth/register", () => {
  it("rejects invalid input before touching D1", async () => {
    const res = await app.request(
      "/api/auth/register",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "not-an-email", password: "short" }) },
      env,
    );
    expect(res.status).toBe(400);
    expect(d1.findUserByEmail).not.toHaveBeenCalled();
  });

  it("rejects an already-registered email without creating a user", async () => {
    vi.mocked(d1.findUserByEmail).mockResolvedValue({ ...FAKE_USER, password_hash: "hashed:x" });
    const res = await app.request(
      "/api/auth/register",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "user@example.com", password: "sandiaman123" }) },
      env,
    );
    expect(res.status).toBe(400);
    expect(d1.createUser).not.toHaveBeenCalled();
  });

  it("creates a user, starts a session, and sets the cookie", async () => {
    vi.mocked(d1.findUserByEmail).mockResolvedValue(null);
    vi.mocked(d1.createUser).mockResolvedValue(FAKE_USER);
    vi.mocked(d1.createSession).mockResolvedValue({ token: "tok123", expiresAt: "2026-02-01T00:00:00.000Z" });
    const res = await app.request(
      "/api/auth/register",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "user@example.com", password: "sandiaman123" }) },
      env,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Set-Cookie")).toContain("tb_access_token=tok123");
    expect(res.headers.get("HX-Redirect")).toBe("/submit");
  });
});

describe("POST /api/auth/login", () => {
  it("rejects an unknown email without leaking whether it exists", async () => {
    vi.mocked(d1.findUserByEmail).mockResolvedValue(null);
    const res = await app.request(
      "/api/auth/login",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "nobody@example.com", password: "sandiaman123" }) },
      env,
    );
    expect(res.status).toBe(400);
    const body = await res.text();
    expect(body.toLowerCase()).toContain("email/password salah");
  });

  it("logs in with correct credentials", async () => {
    vi.mocked(d1.findUserByEmail).mockResolvedValue({ ...FAKE_USER, password_hash: "hashed:sandiaman123" });
    vi.mocked(d1.createSession).mockResolvedValue({ token: "tok456", expiresAt: "2026-02-01T00:00:00.000Z" });
    const res = await app.request(
      "/api/auth/login",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "user@example.com", password: "sandiaman123" }) },
      env,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Set-Cookie")).toContain("tb_access_token=tok456");
  });

  it("migrate-on-first-login: adopts a D1 password when the legacy Supabase check succeeds", async () => {
    vi.mocked(d1.findUserByEmail).mockResolvedValue({ ...FAKE_USER, password_hash: null });
    vi.mocked(legacyAuth.verifyAgainstSupabaseAuth).mockResolvedValue(true);
    vi.mocked(d1.createSession).mockResolvedValue({ token: "tok789", expiresAt: "2026-02-01T00:00:00.000Z" });
    const res = await app.request(
      "/api/auth/login",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "user@example.com", password: "oldpassword1" }) },
      env,
    );
    expect(res.status).toBe(200);
    expect(d1.setPasswordHash).toHaveBeenCalledWith(env, FAKE_USER.id, "hashed:oldpassword1");
  });
});

describe("logout", () => {
  it("POST clears the cookie and deletes the D1 session", async () => {
    const cookie = loggedInCookie();
    const res = await app.request("/api/auth/logout", { method: "POST", headers: { Cookie: cookie } }, env);
    expect(res.status).toBe(200);
    expect(d1.deleteSession).toHaveBeenCalledWith(env, FAKE_SESSION_TOKEN);
    expect(res.headers.get("Set-Cookie")).toContain("Max-Age=0");
  });

  it("GET variant redirects and deletes the D1 session too", async () => {
    const cookie = loggedInCookie();
    const res = await app.request("/api/auth/logout", { headers: { Cookie: cookie } }, env);
    expect(res.status).toBe(302);
    expect(d1.deleteSession).toHaveBeenCalledWith(env, FAKE_SESSION_TOKEN);
  });
});

describe("workshop detail page", () => {
  it("returns not-found page for a malformed id", async () => {
    const res = await app.request("/workshops/not-a-uuid", {}, env);
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("Bengkel tidak ditemukan");
    expect(d1.fetchWorkshopByIdD1).not.toHaveBeenCalled();
  });

  it("keeps the not-found markup and status for a valid id that does not exist", async () => {
    vi.mocked(d1.fetchWorkshopByIdD1).mockResolvedValue(null);
    const res = await app.request("/workshops/11111111-1111-1111-1111-111111111111", {}, env);
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("Bengkel tidak ditemukan");
    expect(body).toContain("Data tidak tersedia atau belum terverifikasi.");
  });

  it("marks a backend fetch failure as a service error that never claims nonexistence", async () => {
    vi.mocked(d1.fetchWorkshopByIdD1).mockRejectedValue(new Error("d1 unreachable"));
    const res = await app.request("/workshops/11111111-1111-1111-1111-111111111111", {}, env);
    expect(res.status).toBe(502);
    const body = await res.text();
    expect(body).not.toContain("Bengkel tidak ditemukan");
    expect(body).not.toContain("Data tidak tersedia atau belum terverifikasi.");
    expect(body).not.toContain("d1 unreachable");
    expect(body).toContain("Kembali ke peta");
    expect(body).toContain("Coba lagi");
  });

  it("renders a sparse detail with explicit missing photo and contact notes and no invented actions", async () => {
    vi.mocked(d1.fetchWorkshopByIdD1).mockResolvedValue({
      id: UUID, name: "<Bengkel &A>", lat: -6.2, lon: 106.8, address: null, city: null, province: null, district: null,
      phone: null, whatsapp: null, website: null, instagram: null, opening_hours: null, image_url: null,
      source: "user", verified: true, verified_at: "2026-01-01", motorcycle_tyres: 0, car_tyres: 0, truck_tyres: 0,
      tubeless_repair: 0, vulcanizer: 0, balancing: 0, spooring: 0, roadside_service: 0,
      created_at: "2026-01-01", updated_at: "2026-01-01",
    } as unknown as d1.WorkshopRowD1);
    const res = await app.request(`/workshops/${UUID}`, {}, env);
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("Foto belum tersedia");
    expect(body).toContain("Kontak belum dicatat");
    expect(body).toContain("Terverifikasi");
    expect(body).not.toContain("wa.me");
    expect(body).not.toContain('href="tel:');
    expect(body).toContain("Buka lokasi");
    expect(body).toContain("Kembali ke peta");
  });
});

describe("GET /images/:bucket/:key", () => {
  it("404s on a malformed key without touching R2", async () => {
    const res = await app.request("/images/workshops/../../secret", {}, env);
    expect(res.status).toBe(404);
    expect(env.WORKSHOPS_BUCKET.get).not.toHaveBeenCalled();
  });

  it("404s on an unknown bucket name", async () => {
    const res = await app.request("/images/nope/abc123.webp", {}, env);
    expect(res.status).toBe(404);
  });

  it("404s when the object doesn't exist in R2", async () => {
    vi.mocked(env.WORKSHOPS_BUCKET.get).mockResolvedValue(null);
    const res = await app.request("/images/workshops/abc123.webp", {}, env);
    expect(res.status).toBe(404);
  });

  it("serves the object with its content type and a long-lived cache header", async () => {
    const body = new ReadableStream();
    vi.mocked(env.WORKSHOPS_BUCKET.get).mockResolvedValue({
      body,
      httpMetadata: { contentType: "image/webp" },
    } as unknown as R2ObjectBody);
    const res = await app.request("/images/workshops/abc123.webp", {}, env);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/webp");
    expect(res.headers.get("Cache-Control")).toContain("immutable");
  });

  it("routes avatars to the avatars bucket, not workshops", async () => {
    vi.mocked(env.AVATARS_BUCKET.get).mockResolvedValue({
      body: new ReadableStream(),
      httpMetadata: { contentType: "image/webp" },
    } as unknown as R2ObjectBody);
    const res = await app.request("/images/avatars/abc123.webp", {}, env);
    expect(res.status).toBe(200);
    expect(env.AVATARS_BUCKET.get).toHaveBeenCalledWith("abc123.webp");
    expect(env.WORKSHOPS_BUCKET.get).not.toHaveBeenCalled();
  });
});