import { describe, expect, it, vi, beforeEach } from "vitest";
import { appD1 } from "./routes-d1";
import * as d1 from "./lib/d1";
import * as r2 from "./lib/r2";
import { resizeUploadImage } from "./lib/image";
import * as legacyAuth from "./lib/legacy-auth";
import { setSessionCookie } from "./lib/admin-auth";
import type { Env } from "./lib/env";
import * as access from "./lib/access";
import * as moderation from "./lib/moderation";
import { rateLimit } from "./lib/rate-limit";

vi.mock("./lib/rate-limit", async (importOriginal) => ({
  ...await importOriginal<typeof import("./lib/rate-limit")>(), rateLimit: vi.fn(() => true),
}));

vi.mock("./lib/access", async (importOriginal) => ({
  ...await importOriginal<typeof import("./lib/access")>(),
  markAdminLoginVerified: vi.fn(), setUserStatus: vi.fn(), fetchAdminUsersAccess: vi.fn(),
}));
vi.mock("./lib/moderation", () => ({
  decideWorkshop: vi.fn(), fetchPendingWorkshops: vi.fn(),
}));

vi.mock("./lib/r2", () => ({
  uploadWorkshopImage: vi.fn(),
  uploadAvatarImage: vi.fn(),
}));

vi.mock("./lib/image", () => ({
  resizeUploadImage: vi.fn(() => new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer as ArrayBuffer),
}));

vi.mock("./lib/d1", () => ({
  hashPassword: vi.fn(async (p: string) => `hashed:${p}`),
  verifyPassword: vi.fn(async (p: string, h: string) => h === `hashed:${p}`),
  createUser: vi.fn(),
  findUserByEmail: vi.fn(),
  findUserById: vi.fn(),
  setPasswordHash: vi.fn(),
  createSession: vi.fn(),
  getSessionUser: vi.fn(),
  deleteSession: vi.fn(),
  fetchVerifiedWorkshopsD1: vi.fn(),
  fetchWorkshopByIdD1: vi.fn(),
  fetchReviewsD1: vi.fn(),
  insertWorkshopD1: vi.fn(),
  insertReviewD1: vi.fn(),
  updateProfileD1: vi.fn(),
  fetchUnverifiedD1: vi.fn(),
  fetchAllWorkshopsD1: vi.fn(),
  publishWorkshopD1: vi.fn(),
  removeWorkshopD1: vi.fn(),
  bulkPublishD1: vi.fn(),
  bulkRemoveD1: vi.fn(),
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

vi.mock("./lib/legacy-auth", () => ({
  verifyAgainstSupabaseAuth: vi.fn(),
}));

const env: Env = {
  NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
  SUPABASE_SERVICE_ROLE_KEY: "service-role",
  ADMIN_PASSWORD: "hunter2",
  ADMIN_SESSION_SECRET: "test-secret",
  DB: { prepare: vi.fn(() => ({ bind: vi.fn().mockReturnThis(), first: vi.fn(async () => currentAccess) })) } as unknown as D1Database,
  WORKSHOPS_BUCKET: {} as unknown as R2Bucket,
  AVATARS_BUCKET: {} as unknown as R2Bucket,
};

const UUID = "50493a0c-45be-480e-84f0-67814df98f29";
const OTHER_UUID = "50493a0c-45be-480e-84f0-67814df98f30";
let currentAccess: access.UserAccess | null;

const testUser = {
  id: UUID,
  email: "budi@example.com",
  username: null,
  full_name: null,
  phone: null,
  avatar_url: null,
  created_at: "",
  updated_at: "",
};

async function adminCookie(): Promise<string> {
  const cookie = await setSessionCookie(env.ADMIN_SESSION_SECRET, false);
  return cookie.split(";")[0];
}

function validSubmissionBody() {
  return {
    name: "Tambal Ban Jaya",
    lat: -6.2,
    lon: 106.8,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(rateLimit).mockReturnValue(true);
  vi.mocked(d1.getSessionUser).mockReset();
  currentAccess = { user_id: UUID, role: "user", status: "active", admin_login_verified_at: null };
  vi.mocked(moderation.decideWorkshop).mockReset().mockImplementation(async (_env, _actor, _id, status) => ({ ok: true, status }));
  vi.mocked(moderation.fetchPendingWorkshops).mockResolvedValue([]);
  vi.mocked(access.setUserStatus).mockReset().mockResolvedValue({ ok: true });
});

describe("POST /api/v2/auth/register", () => {
  it("creates a user and returns a session token", async () => {
    vi.mocked(d1.findUserByEmail).mockResolvedValue(null);
    vi.mocked(d1.createUser).mockResolvedValue({
      id: UUID,
      email: "budi@example.com",
      username: null,
      full_name: null,
      phone: null,
      avatar_url: null,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    });
    vi.mocked(d1.createSession).mockResolvedValue({ token: "tok123", expiresAt: "2026-02-01T00:00:00.000Z" });

    const res = await appD1.request(
      "/api/v2/auth/register",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "budi@example.com", password: "sandiaman123" }) },
      env,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.token).toBe("tok123");
    expect(body.user.email).toBe("budi@example.com");
    expect(d1.hashPassword).toHaveBeenCalledWith("sandiaman123");
  });

  it("rejects an already-registered email without creating a user", async () => {
    vi.mocked(d1.findUserByEmail).mockResolvedValue({
      id: UUID,
      email: "budi@example.com",
      password_hash: "hashed:x",
      username: null,
      full_name: null,
      phone: null,
      avatar_url: null,
      created_at: "",
      updated_at: "",
    });
    const res = await appD1.request(
      "/api/v2/auth/register",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "budi@example.com", password: "sandiaman123" }) },
      env,
    );
    expect(res.status).toBe(400);
    expect(d1.createUser).not.toHaveBeenCalled();
  });

  it("rejects invalid input before touching the DB", async () => {
    const res = await appD1.request(
      "/api/v2/auth/register",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "not-an-email", password: "short" }) },
      env,
    );
    expect(res.status).toBe(400);
    expect(d1.findUserByEmail).not.toHaveBeenCalled();
  });
});

describe("POST /api/v2/auth/login", () => {
  it("logs in with correct credentials", async () => {
    vi.mocked(d1.findUserByEmail).mockResolvedValue({
      id: UUID,
      email: "budi@example.com",
      password_hash: "hashed:sandiaman123",
      username: null,
      full_name: null,
      phone: null,
      avatar_url: null,
      created_at: "",
      updated_at: "",
    });
    vi.mocked(d1.createSession).mockResolvedValue({ token: "tok456", expiresAt: "2026-02-01T00:00:00.000Z" });

    const res = await appD1.request(
      "/api/v2/auth/login",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "budi@example.com", password: "sandiaman123" }) },
      env,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.token).toBe("tok456");
    expect(body.user.password_hash).toBeUndefined();
  });

  it("rejects a wrong password", async () => {
    vi.mocked(d1.findUserByEmail).mockResolvedValue({
      id: UUID,
      email: "budi@example.com",
      password_hash: "hashed:sandiaman123",
      username: null,
      full_name: null,
      phone: null,
      avatar_url: null,
      created_at: "",
      updated_at: "",
    });
    const res = await appD1.request(
      "/api/v2/auth/login",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "budi@example.com", password: "salahsandi" }) },
      env,
    );
    expect(res.status).toBe(400);
    expect(d1.createSession).not.toHaveBeenCalled();
  });

  it("rejects an unknown email without leaking whether it exists", async () => {
    vi.mocked(d1.findUserByEmail).mockResolvedValue(null);
    const res = await appD1.request(
      "/api/v2/auth/login",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "nobody@example.com", password: "sandiaman123" }) },
      env,
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as any;
    expect(body.error).toBe("Email/password salah");
  });

  it("migrate-on-first-login: adopts a D1 password when the legacy Supabase check succeeds", async () => {
    vi.mocked(d1.findUserByEmail).mockResolvedValue({
      id: UUID,
      email: "migrated@example.com",
      password_hash: null,
      username: null,
      full_name: null,
      phone: null,
      avatar_url: null,
      created_at: "",
      updated_at: "",
    });
    vi.mocked(legacyAuth.verifyAgainstSupabaseAuth).mockResolvedValue(true);
    vi.mocked(d1.createSession).mockResolvedValue({ token: "tok789", expiresAt: "2026-02-01T00:00:00.000Z" });

    const res = await appD1.request(
      "/api/v2/auth/login",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "migrated@example.com", password: "oldpassword1" }) },
      env,
    );
    expect(res.status).toBe(200);
    expect(legacyAuth.verifyAgainstSupabaseAuth).toHaveBeenCalledWith(env, "migrated@example.com", "oldpassword1");
    expect(d1.setPasswordHash).toHaveBeenCalledWith(env, UUID, "hashed:oldpassword1");
    expect(d1.createSession).toHaveBeenCalledWith(env, UUID);
  });

  it("migrate-on-first-login: rejects without adopting a password when the legacy check fails", async () => {
    vi.mocked(d1.findUserByEmail).mockResolvedValue({
      id: UUID,
      email: "migrated@example.com",
      password_hash: null,
      username: null,
      full_name: null,
      phone: null,
      avatar_url: null,
      created_at: "",
      updated_at: "",
    });
    vi.mocked(legacyAuth.verifyAgainstSupabaseAuth).mockResolvedValue(false);

    const res = await appD1.request(
      "/api/v2/auth/login",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "migrated@example.com", password: "wrongpassword" }) },
      env,
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as any;
    expect(body.error).toBe("Email/password salah");
    expect(d1.setPasswordHash).not.toHaveBeenCalled();
    expect(d1.createSession).not.toHaveBeenCalled();
  });
});

describe("GET /api/v2/profile", () => {
  it("rejects a missing bearer token", async () => {
    const res = await appD1.request("/api/v2/profile", {}, env);
    expect(res.status).toBe(401);
    expect(d1.getSessionUser).not.toHaveBeenCalled();
  });

  it("returns the session's user with a valid token", async () => {
    vi.mocked(d1.getSessionUser).mockResolvedValue({
      id: UUID,
      email: "budi@example.com",
      username: "budi",
      full_name: "Budi",
      phone: null,
      avatar_url: null,
      created_at: "",
      updated_at: "",
    });
    const res = await appD1.request("/api/v2/profile", { headers: { Authorization: "Bearer tok123" } }, env);
    expect(res.status).toBe(200);
    expect(d1.getSessionUser).toHaveBeenCalledWith(env, "tok123");
  });

  it("rejects an expired/invalid token", async () => {
    vi.mocked(d1.getSessionUser).mockResolvedValue(null);
    const res = await appD1.request("/api/v2/profile", { headers: { Authorization: "Bearer bad" } }, env);
    expect(res.status).toBe(401);
  });
});

describe("GET /api/v2/workshops", () => {
  it("returns rows from the D1 layer", async () => {
    vi.mocked(d1.fetchVerifiedWorkshopsD1).mockResolvedValue([]);
    const res = await appD1.request("/api/v2/workshops?minLat=-11&maxLat=6&minLng=95&maxLng=141", {}, env);
    expect(res.status).toBe(200);
    expect(d1.fetchVerifiedWorkshopsD1).toHaveBeenCalled();
  });

  it("rejects an invalid bbox", async () => {
    const res = await appD1.request("/api/v2/workshops?minLat=6&maxLat=-11", {}, env);
    expect(res.status).toBe(400);
    expect(d1.fetchVerifiedWorkshopsD1).not.toHaveBeenCalled();
  });
});

describe("GET /api/v2/workshops/:id", () => {
  it("rejects a malformed id without querying D1", async () => {
    const res = await appD1.request("/api/v2/workshops/not-a-uuid", {}, env);
    expect(res.status).toBe(400);
    expect(d1.fetchWorkshopByIdD1).not.toHaveBeenCalled();
  });

  it("returns 404 when the row doesn't exist (or isn't verified)", async () => {
    vi.mocked(d1.fetchWorkshopByIdD1).mockResolvedValue(null);
    const res = await appD1.request(`/api/v2/workshops/${UUID}`, {}, env);
    expect(res.status).toBe(404);
  });
});

describe("POST /api/v2/workshops", () => {
  it("rejects without a bearer token, never inserting", async () => {
    const res = await appD1.request(
      "/api/v2/workshops",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(validSubmissionBody()) },
      env,
    );
    expect(res.status).toBe(401);
    expect(d1.insertWorkshopD1).not.toHaveBeenCalled();
  });

  it("rejects an out-of-Indonesia-bounds submission", async () => {
    vi.mocked(d1.getSessionUser).mockResolvedValue(testUser);
    const res = await appD1.request(
      "/api/v2/workshops",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer tok123" },
        body: JSON.stringify({ name: "Jakarta Shop", lat: 50, lon: 50 }),
      },
      env,
    );
    expect(res.status).toBe(400);
    expect(d1.insertWorkshopD1).not.toHaveBeenCalled();
  });

  it("inserts as the logged-in user and returns the created row", async () => {
    vi.mocked(d1.getSessionUser).mockResolvedValue(testUser);
    vi.mocked(d1.insertWorkshopD1).mockResolvedValue({
      id: UUID, name: "Tambal Ban Jaya", lat: -6.2, lon: 106.8, address: null, city: null,
      province: null, district: null, phone: null, whatsapp: null, website: null, instagram: null,
      opening_hours: null, image_url: null, source: "user", verified: 0, verified_at: null,
      motorcycle_tyres: 0, car_tyres: 0, truck_tyres: 0, tubeless_repair: 0, vulcanizer: 0,
      balancing: 0, spooring: 0, roadside_service: 0, created_at: "", updated_at: "",
    });
    const res = await appD1.request(
      "/api/v2/workshops",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer tok123" },
        body: JSON.stringify(validSubmissionBody()),
      },
      env,
    );
    expect(res.status).toBe(201);
    expect(d1.insertWorkshopD1).toHaveBeenCalledWith(env, UUID, expect.objectContaining({ name: "Tambal Ban Jaya" }));
    const bodyOut = (await res.json()) as any;
    expect(bodyOut.verified).toBe(false);
  });
});

describe("POST /api/v2/workshops/:id/reviews", () => {
  it("rejects without a bearer token", async () => {
    const res = await appD1.request(
      `/api/v2/workshops/${UUID}/reviews`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rating: 5 }) },
      env,
    );
    expect(res.status).toBe(401);
    expect(d1.insertReviewD1).not.toHaveBeenCalled();
  });

  it("rejects a rating out of 1..5", async () => {
    vi.mocked(d1.getSessionUser).mockResolvedValue(testUser);
    const res = await appD1.request(
      `/api/v2/workshops/${UUID}/reviews`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer tok123" },
        body: JSON.stringify({ rating: 9 }),
      },
      env,
    );
    expect(res.status).toBe(400);
    expect(d1.insertReviewD1).not.toHaveBeenCalled();
  });

  it("stamps user_id from the session, not the request body", async () => {
    vi.mocked(d1.getSessionUser).mockResolvedValue(testUser);
    vi.mocked(d1.insertReviewD1).mockResolvedValue({
      id: "r1", workshop_id: UUID, user_id: UUID, rating: 5, comment: "Mantap", created_at: "",
    });
    const res = await appD1.request(
      `/api/v2/workshops/${UUID}/reviews`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer tok123" },
        body: JSON.stringify({ rating: 5, comment: "Mantap", user_id: "someone-else" }),
      },
      env,
    );
    expect(res.status).toBe(201);
    expect(d1.insertReviewD1).toHaveBeenCalledWith(env, UUID, UUID, 5, "Mantap");
  });
});

describe("PATCH /api/v2/profile", () => {
  it("rejects without a bearer token", async () => {
    const res = await appD1.request(
      "/api/v2/profile",
      { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "budi" }) },
      env,
    );
    expect(res.status).toBe(401);
    expect(d1.updateProfileD1).not.toHaveBeenCalled();
  });

  it("updates profile fields for the session's own user", async () => {
    vi.mocked(d1.getSessionUser).mockResolvedValue(testUser);
    vi.mocked(d1.updateProfileD1).mockResolvedValue({ ...testUser, username: "budi" });
    const res = await appD1.request(
      "/api/v2/profile",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: "Bearer tok123" },
        body: JSON.stringify({ username: "budi" }),
      },
      env,
    );
    expect(res.status).toBe(200);
    expect(d1.updateProfileD1).toHaveBeenCalledWith(env, UUID, expect.objectContaining({ username: "budi" }));
  });
});

describe("v2 account login and privilege inputs", () => {
  function credentials(legacy = false) {
    currentAccess = { user_id: UUID, role: "admin", status: "active", admin_login_verified_at: null };
    vi.mocked(d1.findUserByEmail).mockResolvedValue({ ...testUser, password_hash: legacy ? null : "hashed:password123" });
    vi.mocked(d1.createSession).mockResolvedValue({ token: "new-admin-token", expiresAt: "2099-01-01T00:00:00Z" });
  }
  function login(payload: Record<string, unknown> = {}) {
    return appD1.request("/api/v2/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "admin@example.invalid", password: "password123", ...payload }) }, env);
  }

  it.each([false, true])("marks verified admin credential proof and preserves the ordinary DTO (legacy=%s)", async (legacy) => {
    credentials(legacy);
    vi.mocked(legacyAuth.verifyAgainstSupabaseAuth).mockResolvedValue(true);
    const res = await login();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ token: "new-admin-token", expires_at: "2099-01-01T00:00:00Z", user: testUser });
    expect(access.markAdminLoginVerified).toHaveBeenCalledExactlyOnceWith(env, UUID);
    const proof = legacy ? vi.mocked(legacyAuth.verifyAgainstSupabaseAuth) : vi.mocked(d1.verifyPassword);
    expect(proof.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(access.markAdminLoginVerified).mock.invocationCallOrder[0]);
  });

  it("never marks invalid or suspended credentials verified", async () => {
    credentials();
    expect((await login({ password: "incorrect123" })).status).toBe(400);
    currentAccess!.status = "suspended";
    expect((await login()).status).toBe(400);
    expect(access.markAdminLoginVerified).not.toHaveBeenCalled();
    expect(d1.createSession).not.toHaveBeenCalled();
  });

  it("does not promote users from a forged login body", async () => {
    credentials();
    currentAccess!.role = "user";
    const res = await login({ role: "admin", status: "active", admin_login_verified_at: "forged" });
    expect(res.status).toBe(200);
    expect(access.markAdminLoginVerified).not.toHaveBeenCalled();
    expect(access.setUserStatus).not.toHaveBeenCalled();
  });

  it("strips reserved registration fields and never marks registration as admin proof", async () => {
    vi.mocked(d1.findUserByEmail).mockResolvedValue(null);
    vi.mocked(d1.createUser).mockResolvedValue(testUser);
    vi.mocked(d1.createSession).mockResolvedValue({ token: "normal-token", expiresAt: "2099-01-01T00:00:00Z" });
    const res = await appD1.request("/api/v2/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "normal@example.invalid", password: "password123", role: "admin", status: "active" }) }, env);
    expect(res.status).toBe(200);
    expect(d1.createUser).toHaveBeenCalledExactlyOnceWith(env, "normal@example.invalid", "hashed:password123");
    expect(access.markAdminLoginVerified).not.toHaveBeenCalled();
    expect(access.setUserStatus).not.toHaveBeenCalled();
  });

  it("strips reserved profile writes and private access metadata from responses", async () => {
    vi.mocked(d1.getSessionUser).mockResolvedValue(testUser);
    vi.mocked(d1.updateProfileD1).mockResolvedValue({ ...testUser, role: "admin", status: "suspended", password_hash: "private-hash" } as typeof testUser);
    const res = await appD1.request("/api/v2/profile", { method: "PATCH", headers: { Authorization: "Bearer user-token", "Content-Type": "application/json" }, body: JSON.stringify({ full_name: "Updated", role: "admin", status: "active" }) }, env);
    expect(res.status).toBe(200);
    expect(d1.updateProfileD1).toHaveBeenCalledExactlyOnceWith(env, UUID, { full_name: "Updated" });
    expect(await res.json()).toEqual(testUser);
    expect(access.setUserStatus).not.toHaveBeenCalled();
  });

  it("fails closed without leaking credential-lookup failures", async () => {
    vi.mocked(d1.findUserByEmail).mockRejectedValue(new Error("secret database details"));
    const res = await login();
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("secret database details");
    expect(access.markAdminLoginVerified).not.toHaveBeenCalled();
  });
});

describe("v2 role rollout security", () => {
  it("rejects legacy-only cookies in roles mode", async () => {
    vi.mocked(d1.fetchUnverifiedD1).mockResolvedValue([]);
    const res = await appD1.request("/api/v2/admin/submissions", { headers: { Cookie: await adminCookie() } }, { ...env, ADMIN_AUTH_MODE: "roles" });
    expect(res.status).toBe(401);
    expect(d1.fetchUnverifiedD1).not.toHaveBeenCalled();
  });
  it("does not exempt cookie auth from origin checks just because a bearer header exists", async () => {
    const res = await appD1.request(`/api/v2/admin/submissions/${UUID}/publish`, {
      method: "POST", headers: { Cookie: await adminCookie(), Origin: "https://attacker.example", Authorization: "Bearer invalid" },
    }, env);
    expect(res.status).toBe(403);
    expect(d1.publishWorkshopD1).not.toHaveBeenCalled();
  });
});

describe("account-admin bearer API", () => {
  function accountAdmin() {
    currentAccess = { user_id: UUID, role: "admin", status: "active", admin_login_verified_at: null };
    vi.mocked(d1.getSessionUser).mockResolvedValue(testUser);
    return { Authorization: "Bearer admin-token", "Content-Type": "application/json" };
  }

  it("authenticates actual bearer sessions without cookies and allows native-client origins", async () => {
    const headers = { ...accountAdmin(), Origin: "https://native.example.invalid" };
    const res = await appD1.request(`/api/v2/admin/submissions/${OTHER_UUID}/publish`, { method: "POST", headers }, { ...env, ADMIN_AUTH_MODE: "roles" });
    expect(res.status).toBe(200);
    expect(d1.getSessionUser).toHaveBeenCalledWith(expect.anything(), "admin-token");
    expect(moderation.decideWorkshop).toHaveBeenCalledExactlyOnceWith(expect.anything(), { kind: "user", userId: UUID }, OTHER_UUID, "approved");
    expect(access.markAdminLoginVerified).not.toHaveBeenCalled();
  });

  it.each(["normal", "suspended", "revoked", "expired"])("denies %s bearer sessions", async (state) => {
    const headers = accountAdmin();
    if (state === "normal" || state === "revoked") currentAccess!.role = "user";
    if (state === "suspended") currentAccess!.status = "suspended";
    if (state === "expired") vi.mocked(d1.getSessionUser).mockResolvedValue(null);
    const res = await appD1.request(`/api/v2/admin/users/${OTHER_UUID}/status`, { method: "POST", headers, body: JSON.stringify({ status: "suspended" }) }, { ...env, ADMIN_AUTH_MODE: "roles" });
    expect(res.status).toBe(401);
    expect(access.setUserStatus).not.toHaveBeenCalled();
  });

  it("does not fall back to a legacy cookie after invalid bearer authentication", async () => {
    vi.mocked(d1.getSessionUser).mockResolvedValue(null);
    const res = await appD1.request("/api/v2/admin/submissions", { headers: { Cookie: await adminCookie(), Authorization: "Bearer invalid" } }, env);
    expect(res.status).toBe(401);
    expect(moderation.fetchPendingWorkshops).not.toHaveBeenCalled();
  });

  it("fails closed on access DB failures without exposing details", async () => {
    const headers = accountAdmin();
    vi.mocked(env.DB.prepare).mockImplementationOnce(() => { throw new Error("private role DB details"); });
    const res = await appD1.request("/api/v2/admin/submissions", { headers }, env);
    expect(res.status).toBe(401);
    expect(await res.text()).not.toContain("private role DB details");
  });

  it("requires a real actor for both new APIs in legacy mode", async () => {
    for (const path of [`/api/v2/admin/submissions/${OTHER_UUID}/reject`, `/api/v2/admin/users/${OTHER_UUID}/status`]) {
      const res = await appD1.request(path, { method: "POST", headers: { Cookie: await adminCookie(), "Content-Type": "application/json" }, body: JSON.stringify({ status: "suspended", reason: "duplicate" }) }, env);
      expect(res.status).toBe(403);
    }
    expect(access.setUserStatus).not.toHaveBeenCalled();
    expect(moderation.decideWorkshop).not.toHaveBeenCalled();
  });

  it("passes real actor identity and trims rejection reason", async () => {
    const headers = accountAdmin();
    const res = await appD1.request(`/api/v2/admin/submissions/${OTHER_UUID}/reject`, { method: "POST", headers, body: JSON.stringify({ reason: "  duplicate  ", userId: OTHER_UUID }) }, env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(moderation.decideWorkshop).toHaveBeenCalledExactlyOnceWith(env, { kind: "user", userId: UUID }, OTHER_UUID, "rejected", "duplicate");
  });

  it.each(["", "  ", "x".repeat(501)])("rejects invalid reasons without a write", async (reason) => {
    const headers = accountAdmin();
    const res = await appD1.request(`/api/v2/admin/submissions/${OTHER_UUID}/reject`, { method: "POST", headers, body: JSON.stringify({ reason }) }, env);
    expect(res.status).toBe(400);
    expect(moderation.decideWorkshop).not.toHaveBeenCalled();
  });

  it.each([404, 409] as const)("preserves controlled reject errors (%s)", async (status) => {
    const headers = accountAdmin();
    vi.mocked(moderation.decideWorkshop).mockResolvedValue({ ok: false, status, error: "Tidak tersedia" });
    const res = await appD1.request(`/api/v2/admin/submissions/${OTHER_UUID}/reject`, { method: "POST", headers, body: JSON.stringify({ reason: "duplicate" }) }, env);
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error: "Tidak tersedia" });
  });

  it("passes actor identity and ignores client role promotion on status updates", async () => {
    const headers = accountAdmin();
    const res = await appD1.request(`/api/v2/admin/users/${OTHER_UUID}/status`, { method: "POST", headers, body: JSON.stringify({ status: "suspended", role: "admin", userId: OTHER_UUID }) }, env);
    expect(res.status).toBe(200);
    expect(access.setUserStatus).toHaveBeenCalledExactlyOnceWith(env, UUID, OTHER_UUID, "suspended");
  });

  it.each([404, 409] as const)("preserves controlled status errors (%s)", async (status) => {
    const headers = accountAdmin();
    vi.mocked(access.setUserStatus).mockResolvedValue({ ok: false, status, error: "Tidak tersedia" });
    const res = await appD1.request(`/api/v2/admin/users/${OTHER_UUID}/status`, { method: "POST", headers, body: JSON.stringify({ status: "suspended" }) }, env);
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error: "Tidak tersedia" });
  });

  it("keeps status DB failures private", async () => {
    const headers = accountAdmin();
    vi.mocked(access.setUserStatus).mockRejectedValue(new Error("private database details"));
    const res = await appD1.request(`/api/v2/admin/users/${OTHER_UUID}/status`, { method: "POST", headers, body: JSON.stringify({ status: "suspended" }) }, env);
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("private database details");
  });

  it("never bypasses cookie-origin checks, even with a fully valid bearer", async () => {
    const headers = { ...accountAdmin(), Cookie: "tb_access_token=admin-token", Origin: "https://attacker.example" };
    const res = await appD1.request(`/api/v2/admin/submissions/${OTHER_UUID}/publish`, { method: "POST", headers }, env);
    expect(res.status).toBe(403);
    expect(moderation.decideWorkshop).not.toHaveBeenCalled();
  });

  it("reports partial failures and counts unique successful decisions only", async () => {
    const headers = accountAdmin();
    vi.mocked(moderation.decideWorkshop).mockResolvedValueOnce({ ok: true, status: "approved" }).mockResolvedValueOnce({ ok: false, status: 409, error: "Rejected" });
    const res = await appD1.request("/api/v2/admin/bulk/publish", { method: "POST", headers, body: JSON.stringify({ ids: [UUID, OTHER_UUID, UUID] }) }, env);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ published: 1, failed: 1, failures: [{ id: OTHER_UUID, status: 409 }] });
    expect(moderation.decideWorkshop).toHaveBeenCalledTimes(2);
    expect(d1.bulkPublishD1).not.toHaveBeenCalled();
  });

  it("keeps unexpected bulk DB failures private and honest", async () => {
    const headers = accountAdmin();
    vi.mocked(moderation.decideWorkshop).mockRejectedValue(new Error("secret database path"));
    const res = await appD1.request("/api/v2/admin/bulk/publish", { method: "POST", headers, body: JSON.stringify({ ids: [UUID] }) }, env);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ published: 0, failed: 1, failures: [{ id: UUID, status: 502 }] });
  });
});

describe("admin routes", () => {
  it("GET /api/v2/admin/submissions rejects without an admin cookie", async () => {
    const res = await appD1.request("/api/v2/admin/submissions", {}, env);
    expect(res.status).toBe(401);
    expect(d1.fetchUnverifiedD1).not.toHaveBeenCalled();
  });

  it("GET /api/v2/admin/submissions returns the queue with a valid admin cookie", async () => {
    vi.mocked(d1.fetchUnverifiedD1).mockResolvedValue([]);
    const res = await appD1.request("/api/v2/admin/submissions", { headers: { Cookie: await adminCookie() } }, env);
    expect(res.status).toBe(200);
    expect(moderation.fetchPendingWorkshops).toHaveBeenCalledWith(env);
  });

  it("POST .../publish rejects without an admin cookie, never touching the row", async () => {
    const res = await appD1.request(`/api/v2/admin/submissions/${UUID}/publish`, { method: "POST" }, env);
    expect(res.status).toBe(401);
    expect(d1.publishWorkshopD1).not.toHaveBeenCalled();
  });

  it("POST .../publish flips verified=1 with a valid admin cookie", async () => {
    const res = await appD1.request(
      `/api/v2/admin/submissions/${UUID}/publish`,
      { method: "POST", headers: { Cookie: await adminCookie() } },
      env,
    );
    expect(res.status).toBe(200);
    expect(moderation.decideWorkshop).toHaveBeenCalledWith(env, { kind: "legacy", userId: null }, UUID, "approved");
  });

  it("POST .../publish rejects a non-UUID id before touching D1", async () => {
    const res = await appD1.request(
      "/api/v2/admin/submissions/not-a-uuid/publish",
      { method: "POST", headers: { Cookie: await adminCookie() } },
      env,
    );
    expect(res.status).toBe(400);
    expect(d1.publishWorkshopD1).not.toHaveBeenCalled();
  });

  it("POST .../remove disables unaudited deletion even for admins", async () => {
    const res = await appD1.request(
      `/api/v2/admin/submissions/${UUID}/remove`,
      { method: "POST", headers: { Cookie: await adminCookie() } },
      env,
    );
    expect(res.status).toBe(409);
    expect(d1.removeWorkshopD1).not.toHaveBeenCalled();
  });

  it("bulk publish drops non-UUID entries and rejects an empty result", async () => {
    const res = await appD1.request(
      "/api/v2/admin/bulk/publish",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: await adminCookie() },
        body: JSON.stringify({ ids: ["not-a-uuid", 42, null] }),
      },
      env,
    );
    expect(res.status).toBe(400);
    expect(d1.bulkPublishD1).not.toHaveBeenCalled();
  });

  it("bulk publish accepts valid UUIDs and filters out invalid ones", async () => {
    const res = await appD1.request(
      "/api/v2/admin/bulk/publish",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: await adminCookie() },
        body: JSON.stringify({ ids: [UUID, "not-a-uuid"] }),
      },
      env,
    );
    expect(res.status).toBe(200);
    expect(moderation.decideWorkshop).toHaveBeenCalledExactlyOnceWith(env, { kind: "legacy", userId: null }, UUID, "approved");
  });

  it("bulk remove requires an admin cookie", async () => {
    const res = await appD1.request(
      "/api/v2/admin/bulk/remove",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: [UUID] }) },
      env,
    );
    expect(res.status).toBe(401);
    expect(d1.bulkRemoveD1).not.toHaveBeenCalled();
  });
});

function uploadForm(): FormData {
  const form = new FormData();
  form.append("file", new File([new Uint8Array(8)], "photo.png", { type: "image/png" }));
  return form;
}

describe("POST /api/v2/upload/workshop", () => {
  it("rejects without a bearer token", async () => {
    const res = await appD1.request("/api/v2/upload/workshop", { method: "POST", body: uploadForm() }, env);
    expect(res.status).toBe(401);
    expect(r2.uploadWorkshopImage).not.toHaveBeenCalled();
  });

  it("resizes to webp and uploads to the workshops bucket", async () => {
    vi.mocked(d1.getSessionUser).mockResolvedValue(testUser);
    vi.mocked(r2.uploadWorkshopImage).mockResolvedValue("https://tambalban-web.antsf.workers.dev/images/workshops/x.webp");
    const res = await appD1.request(
      "/api/v2/upload/workshop",
      { method: "POST", headers: { Authorization: "Bearer tok123" }, body: uploadForm() },
      env,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://tambalban-web.antsf.workers.dev/images/workshops/x.webp" });
    expect(resizeUploadImage).toHaveBeenCalledTimes(1);
    expect(r2.uploadAvatarImage).not.toHaveBeenCalled();
  });

  it("rejects an undecodable image as a 400 client error", async () => {
    vi.mocked(d1.getSessionUser).mockResolvedValue(testUser);
    vi.mocked(resizeUploadImage).mockImplementationOnce(() => {
      throw new Error("bad image");
    });
    const res = await appD1.request(
      "/api/v2/upload/workshop",
      { method: "POST", headers: { Authorization: "Bearer tok123" }, body: uploadForm() },
      env,
    );
    expect(res.status).toBe(400);
    expect(r2.uploadWorkshopImage).not.toHaveBeenCalled();
  });
});

describe("POST /api/v2/upload/avatar", () => {
  it("rejects without a bearer token", async () => {
    const res = await appD1.request("/api/v2/upload/avatar", { method: "POST", body: uploadForm() }, env);
    expect(res.status).toBe(401);
    expect(r2.uploadAvatarImage).not.toHaveBeenCalled();
  });

  it("resizes to webp and uploads to the avatars bucket, not workshops", async () => {
    vi.mocked(d1.getSessionUser).mockResolvedValue(testUser);
    vi.mocked(r2.uploadAvatarImage).mockResolvedValue("https://tambalban-web.antsf.workers.dev/images/avatars/x.webp");
    const res = await appD1.request(
      "/api/v2/upload/avatar",
      { method: "POST", headers: { Authorization: "Bearer tok123" }, body: uploadForm() },
      env,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://tambalban-web.antsf.workers.dev/images/avatars/x.webp" });
    expect(r2.uploadWorkshopImage).not.toHaveBeenCalled();
  });
});
