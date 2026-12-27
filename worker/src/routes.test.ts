import { describe, expect, it, vi, beforeEach, afterEach, type MockInstance } from "vitest";
import { app } from "./routes";
import * as d1 from "./lib/d1";
import * as changes from "./lib/changes";
import * as r2 from "./lib/r2";
import * as legacyAuth from "./lib/legacy-auth";
import * as mailer from "./lib/mail";
import type { Env } from "./lib/env";
import { setSessionCookie } from "./lib/admin-auth";
import { resizeUploadImage } from "./lib/image";

// The log is tested on a real D1 (lib/audit.test.ts); here only the write it wraps matters.
vi.mock("./lib/audit", () => ({
  audited: (_env: unknown, _actor: unknown, _action: string, ids: string[], write: (group: string[]) => Promise<unknown>) => write(ids),
  history: vi.fn(async () => []),
  revert: vi.fn(async () => "reverted"),
}));
vi.mock("./lib/d1", () => ({
  WORKSHOP_ROW_CAP: 1000,
  fetchUnverifiedD1: vi.fn(),
  fetchAllWorkshopsD1: vi.fn(),
  fetchQueueD1: vi.fn(),
  fetchAdminWorkshopD1: vi.fn(),
  fetchNearbyPublishedD1: vi.fn(),
  fetchOwnSubmissionsD1: vi.fn(async () => []),
  updateWorkshopD1: vi.fn(),
  unpublishWorkshopD1: vi.fn(),
  fetchVerifiedWorkshopsD1: vi.fn(),
  listPublishedD1: vi.fn(),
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
  findPasswordHash: vi.fn(),
  deleteUserSessions: vi.fn(),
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

vi.mock("./lib/changes", async (original) => ({
  ...(await original<typeof import("./lib/changes")>()),
  saveChange: vi.fn(),
  pendingChange: vi.fn(async () => null),
  saveLocation: vi.fn(),
  saveReport: vi.fn(),
  pendingReport: vi.fn(async () => null),
  pendingLocation: vi.fn(async () => null),
  pendingChanges: vi.fn(async () => []),
  applyChange: vi.fn(),
  rejectChange: vi.fn(),
  ownChanges: vi.fn(async () => []),
}));

vi.mock("./lib/r2", () => ({
  uploadWorkshopImage: vi.fn(),
}));

vi.mock("./lib/legacy-auth", () => ({
  verifyAgainstSupabaseAuth: vi.fn(),
}));

vi.mock("./lib/mail", () => ({
  sendMail: vi.fn(),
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
  DB: {} as unknown as D1Database,
  WORKSHOPS_BUCKET: { get: vi.fn(), put: vi.fn() } as unknown as R2Bucket,
  AVATARS_BUCKET: { get: vi.fn(), put: vi.fn() } as unknown as R2Bucket,
};

const UUID = "50493a0c-45be-480e-84f0-67814df98f29";
const OTHER_UUID = "50493a0c-45be-480e-84f0-67814df98f30";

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

/** A Nominatim gate whose queue is too long. */
const busyGate = { idFromName: () => "gate", get: () => ({ fetch: async () => new Response(null, { status: 429 }) }) } as unknown as DurableObjectNamespace;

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
    expect(d1.publishWorkshopD1).toHaveBeenCalledWith(env, UUID);
    expect(res.headers.get("HX-Location")).toContain(`/admin/data?id=${UUID}&done=published`);
  });

  it("removes a submission with a valid admin session", async () => {
    const cookie = await adminCookie();
    const res = await app.request(
      `/api/admin/submissions/${UUID}/remove`,
      { method: "POST", headers: { Cookie: cookie } },
      env,
    );
    expect(res.status).toBe(200);
    expect(d1.removeWorkshopD1).toHaveBeenCalledWith(env, UUID);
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
    vi.mocked(d1.publishWorkshopD1).mockRejectedValue(new Error("service_role leaked detail"));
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
    expect(d1.bulkPublishD1).toHaveBeenCalledWith(env, [UUID, OTHER_UUID]);
  });

  it("drops malformed UUIDs before calling the DB", async () => {
    const cookie = await adminCookie();
    const res = await app.request(
      "/api/admin/bulk/publish",
      { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify({ ids: [UUID, "not-a-uuid", "123"] }) },
      env,
    );
    expect(res.status).toBe(200);
    expect(d1.bulkPublishD1).toHaveBeenCalledWith(env, [UUID]);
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

describe("admin review screens", () => {
  const row = {
    id: UUID, name: "Tambal Ban Jaya", lat: -6.25, lon: 106.79, address: null, city: null, province: null, district: null,
    phone: null, whatsapp: null, website: null, instagram: null, opening_hours: null, image_url: null, source: "user",
    verified: 0, verified_at: null, motorcycle_tyres: 1, car_tyres: 0, truck_tyres: 0, tubeless_repair: 0, vulcanizer: 0,
    balancing: 0, spooring: 0, roadside_service: 0, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z",
    user_id: OTHER_UUID, sender_email: "pengirim@example.com",
  };
  const admin = async (path: string, body?: unknown) =>
    app.request(path, {
      method: body === undefined ? "GET" : "POST",
      headers: { Cookie: await adminCookie(), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }, env);
  const location = (res: Response) => JSON.parse(res.headers.get("HX-Location") ?? "{}").path;
  const form = { name: "Nama baru", lat: "-6.251", lon: "106.791", phone: "0811", motorcycle_tyres: "true" };
  beforeEach(() => {
    // clearAllMocks keeps implementations: undo the rejections set by earlier tests.
    vi.mocked(d1.publishWorkshopD1).mockResolvedValue(undefined);
    vi.mocked(d1.removeWorkshopD1).mockResolvedValue(undefined);
    vi.mocked(d1.fetchQueueD1).mockResolvedValue([row]);
    vi.mocked(d1.fetchAdminWorkshopD1).mockResolvedValue(row);
    vi.mocked(d1.fetchNearbyPublishedD1).mockResolvedValue([{ for_id: UUID, id: OTHER_UUID, name: "JK Wheel", lat: -6.2504, lon: 106.79 }]);
  });

  it("keeps the edit screen and its writes behind the admin session", async () => {
    expect((await app.request(`/admin/workshops/${UUID}/edit`, {}, env)).status).toBe(302);
    for (const path of [`/api/admin/workshops/${UUID}`, `/api/admin/workshops/${UUID}/unpublish`]) {
      expect((await app.request(path, { method: "POST", body: JSON.stringify(form) }, env)).status).toBe(401);
    }
    expect(d1.updateWorkshopD1).not.toHaveBeenCalled();
    expect(d1.unpublishWorkshopD1).not.toHaveBeenCalled();
  });

  it("renders the queue and the edit form with the duplicate distance", async () => {
    expect(await (await admin("/admin")).text()).toContain("JK Wheel sudah tayang 44 m dari sini.");
    const edit = await (await admin(`/admin/workshops/${UUID}/edit`)).text();
    expect(edit).toContain(`hx-post="/api/admin/workshops/${UUID}?next="`);
    vi.mocked(d1.fetchAdminWorkshopD1).mockResolvedValue(null);
    expect((await admin(`/admin/workshops/${UUID}/edit`)).status).toBe(404);
  });

  it("saves only validated fields, ignoring source, user_id and image_url", async () => {
    const res = await admin(`/api/admin/workshops/${UUID}?next=${OTHER_UUID}`, { ...form, publish: "1", source: "osm", user_id: "x", image_url: "https://evil.example/x.jpg", verified: true });
    expect(res.status).toBe(200);
    const saved = vi.mocked(d1.updateWorkshopD1).mock.calls[0][2];
    expect(saved).toMatchObject({ name: "Nama baru", lat: -6.251, motorcycle_tyres: true, car_tyres: false, remove_image: false, publish: true });
    for (const key of ["source", "user_id", "image_url", "verified"]) expect(saved).not.toHaveProperty(key);
    expect(location(res)).toBe(`/admin?id=${OTHER_UUID}&done=published`);
  });

  it("returns to the same submission after saving without publishing, and to Data for a published one", async () => {
    expect(location(await admin(`/api/admin/workshops/${UUID}`, { ...form, publish: "0" }))).toBe(`/admin?id=${UUID}&done=saved`);
    vi.mocked(d1.fetchAdminWorkshopD1).mockResolvedValue({ ...row, verified: 1 });
    expect(location(await admin(`/api/admin/workshops/${UUID}`, { ...form, publish: "0" }))).toBe("/admin/data?done=saved");
  });

  it("applies the submission rules and names the bad field", async () => {
    const bad = async (patch: object) => {
      const res = await admin(`/api/admin/workshops/${UUID}`, { ...form, ...patch });
      expect(res.status).toBe(400);
      return res.text();
    };
    expect(await bad({ name: "x" })).toContain("Nama bengkel: Nama minimal 2 karakter");
    expect(await bad({ lat: "40" })).toContain("di luar batas wilayah Indonesia");
    expect(await bad({ phone: "0".repeat(31) })).toContain("Telepon: terlalu panjang");
    expect(await bad({ website: "javascript:alert(1)" })).toContain("Website: URL harus dimulai");
    expect(d1.updateWorkshopD1).not.toHaveBeenCalled();
  });

  it("moves to the next submission after publishing or deleting from the queue", async () => {
    expect(location(await admin(`/api/admin/submissions/${UUID}/publish?next=${OTHER_UUID}`, {}))).toBe(`/admin?id=${OTHER_UUID}&done=published`);
    expect(location(await admin(`/api/admin/submissions/${UUID}/remove?next=`, {}))).toBe("/admin?done=deleted");
    // `next` only ever becomes a queue id, never another destination.
    expect(location(await admin(`/api/admin/submissions/${UUID}/publish?next=https://evil.example`, {}))).toBe("/admin?done=published");
  });

  it("unpublishes and goes back to the same row and filters, nothing else", async () => {
    const res = await admin(`/api/admin/workshops/${UUID}/unpublish?kembali=${encodeURIComponent("filter=tanpa-foto&next=//evil")}`, {});
    expect(d1.unpublishWorkshopD1).toHaveBeenCalledWith(env, UUID);
    expect(JSON.parse(res.headers.get("HX-Location")!).path).toBe(`/admin/data?filter=tanpa-foto&id=${UUID}&done=unpublished`);
  });

  it("filters the data page on the server", async () => {
    vi.mocked(d1.fetchAllWorkshopsD1).mockResolvedValue([]);
    await admin("/admin/data?filter=tanpa-foto&source=osm");
    expect(d1.fetchAllWorkshopsD1).toHaveBeenLastCalledWith(env, expect.objectContaining({ missing: "foto", source: "osm", verified: undefined }));
    await admin("/api/admin/workshops?filter=belum-tayang");
    expect(d1.fetchAllWorkshopsD1).toHaveBeenLastCalledWith(env, expect.objectContaining({ verified: false, missing: undefined }));
    expect((await admin("/api/admin/workshops?filter=semua")).status).toBe(400);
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
  // An empty city or province is looked up from the pin: no test here may reach the real Nominatim.
  let upstream: MockInstance<typeof fetch>;
  beforeEach(() => {
    upstream = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ address: { city: "Bandung", suburb: "Coblong", state: "Jawa Barat" } }));
  });
  afterEach(() => upstream.mockRestore());

  const send = (body: object, address: string, withEnv: Env = env) => app.request("/api/submissions", {
    method: "POST", headers: { Cookie: loggedInCookie(), "Content-Type": "application/json", "CF-Connecting-IP": address }, body: JSON.stringify(body),
  }, withEnv);
  const saved = () => vi.mocked(d1.insertWorkshopD1).mock.lastCall![2];

  it("looks up the area of the pin when the form arrives without it", async () => {
    vi.mocked(d1.insertWorkshopD1).mockResolvedValue({} as never);
    expect((await send({ name: "Tanpa Kota", lat: -6.912345, lon: 107.612345, city: "", province: "" }, "198.51.100.1")).status).toBe(200);
    expect([saved().city, saved().district, saved().province]).toEqual(["Bandung", "Coblong", "Jawa Barat"]);
    const asked = new URL(String(upstream.mock.calls[0]![0]));
    expect([asked.pathname, asked.searchParams.get("lat"), asked.searchParams.get("lon")]).toEqual(["/reverse", "-6.912", "107.612"]);
  });

  it("keeps what the form sent, and asks nothing when city and province are there", async () => {
    vi.mocked(d1.insertWorkshopD1).mockResolvedValue({} as never);
    await send({ ...validSubmissionBody(), province: "DKI Jakarta" }, "198.51.100.2");
    expect(upstream).not.toHaveBeenCalled();
    await send(validSubmissionBody(), "198.51.100.3"); // no province
    expect([saved().city, saved().province]).toEqual(["Jakarta", "Jawa Barat"]);
  });

  it.each([
    ["Nominatim is down", () => upstream.mockRejectedValue(new Error("offline")), env],
    ["Nominatim refuses", () => upstream.mockImplementation(async () => new Response(null, { status: 429 })), env],
    ["the queue for Nominatim is full", () => {}, { ...env, NOMINATIM_GATE: busyGate }],
  ])("still saves the entry, without an area, when %s", async (_, arrange, withEnv) => {
    arrange();
    vi.mocked(d1.insertWorkshopD1).mockResolvedValue({} as never);
    expect((await send({ name: "Tanpa Kota", lat: -6.2, lon: 106.8 }, `198.51.100.${_.length}`, withEnv as Env)).status).toBe(200);
    expect([saved().city, saved().province]).toEqual([undefined, undefined]);
  });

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
        body: JSON.stringify({ ...validSubmissionBody(), phone: "08123456", phone_is_whatsapp: "true", user_id: "someone-else" }),
      },
      env,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("HX-Redirect")).toBe("/profil?submitted=1");
    expect(d1.insertWorkshopD1).toHaveBeenCalledWith(env, FAKE_USER.id, expect.objectContaining({ name: "Tambal Ban Jaya", whatsapp: "08123456" }));
  });

  it.each(["false", false, undefined])("does not take the phone as WhatsApp when the box says %s", async (ticked) => {
    vi.mocked(d1.insertWorkshopD1).mockResolvedValue({} as never);
    const res = await app.request(
      "/api/submissions",
      // Its own address: submissions are limited to 5 a minute per IP.
      { method: "POST", headers: { Cookie: loggedInCookie(), "Content-Type": "application/json", "CF-Connecting-IP": `203.0.113.${["false", false, undefined].indexOf(ticked)}` }, body: JSON.stringify({ ...validSubmissionBody(), phone: "08123456", phone_is_whatsapp: ticked }) },
      env,
    );
    expect(res.status).toBe(200);
    expect(vi.mocked(d1.insertWorkshopD1).mock.lastCall![2].whatsapp).toBeUndefined();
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
    expect(res.status).toBe(404);
    const body = await res.text();
    expect(body).toContain("Bengkel tidak ditemukan");
    expect(d1.fetchWorkshopByIdD1).not.toHaveBeenCalled();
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
describe("installable web routes", () => {
  it("reads nothing until there is a word, a point or a filter, and says so when the database fails", async () => {
    vi.mocked(d1.listPublishedD1).mockResolvedValue([]);
    expect((await app.request("/daftar", {}, env)).status).toBe(200);
    expect(d1.listPublishedD1).not.toHaveBeenCalled();
    expect(await (await app.request("/daftar?q=%20Depok%20", {}, env)).text()).toContain("Belum tercatat");
    expect(d1.listPublishedD1).toHaveBeenLastCalledWith(env, { q: "Depok", phone: false, hours: false, near: undefined }, 50);
    vi.mocked(d1.listPublishedD1).mockRejectedValue(new Error("boom"));
    const failed = await app.request("/daftar?q=Depok", {}, env);
    expect(failed.status).toBe(502);
    expect(await failed.text()).not.toContain("boom");
  });
  it("sends the rows alone to the page script, with the position rounded and never cached", async () => {
    vi.mocked(d1.listPublishedD1).mockResolvedValue([]);
    const rows = await app.request("/daftar/hasil?dekat=-6.2443871,106.7993214&saring=telepon,jam", {}, env);
    expect(rows.headers.get("Cache-Control")).toBe("no-store");
    expect(await rows.text()).not.toContain("<html");
    expect(d1.listPublishedD1).toHaveBeenLastCalledWith(env, { q: "", phone: true, hours: true, near: [-6.244, 106.799] }, 50);
    // Outside Indonesia, or not two numbers: ignored, so nothing is asked of the database.
    vi.mocked(d1.listPublishedD1).mockClear();
    for (const bad of ["51.5,-0.1", "abc", "-6.2"]) await app.request(`/daftar/hasil?dekat=${bad}`, {}, env);
    expect(d1.listPublishedD1).not.toHaveBeenCalled();
  });
  it("puts ad slots on the list only while ADS_ENABLED is 1", async () => {
    const row = { id: UUID, name: "Ban Jaya", lat: -6.25, lon: 106.79, verified: 1 };
    vi.mocked(d1.listPublishedD1).mockResolvedValue(Array.from({ length: 7 }, () => row) as unknown as d1.WorkshopRowD1[]);
    for (const [ADS_ENABLED, slots] of [[undefined, 0], ["0", 0], ["1", 1]] as const) {
      const html = await (await app.request("/daftar/hasil?q=Jaya", {}, { ...env, ADS_ENABLED })).text();
      expect(html.match(/class="ad-slot"/g)?.length ?? 0, String(ADS_ENABLED)).toBe(slots);
    }
  });
  it("keeps Profil behind a sign-in that comes back to it", async () => {
    vi.mocked(d1.getSessionUser).mockResolvedValue(null);
    const anonymous = await app.request("/profil", {}, env);
    expect(anonymous.status).toBe(302);
    expect(anonymous.headers.get("Location")).toBe("/login?next=/profil");
    const signedIn = await app.request("/profil", { headers: { Cookie: loggedInCookie() } }, env);
    expect(await signedIn.text()).toContain(FAKE_USER.email);
    const fromLogin = await app.request("/login?next=/profil", { headers: { Cookie: loggedInCookie() } }, env);
    expect(fromLogin.headers.get("Location")).toBe("/profil");
  });
  it("shows Profil the session user's own workshops, never an id from the request", async () => {
    const HIDDEN = "55555555-5555-4555-8555-000000000001";
    vi.mocked(d1.fetchOwnSubmissionsD1).mockResolvedValue([
      { id: UUID, name: "Ban <Jaya>", verified: 1, verified_at: "2026-01-02T00:00:00.000Z" },
      { id: OTHER_UUID, name: "Menunggu", verified: 0, verified_at: null },
      { id: HIDDEN, name: "Diturunkan", verified: 0, verified_at: "2026-01-02T00:00:00.000Z" },
    ]);
    const page = await (await app.request("/profil?submitted=1&user_id=someone-else", { headers: { Cookie: loggedInCookie() } }, env)).text();
    expect(d1.fetchOwnSubmissionsD1).toHaveBeenLastCalledWith(env, FAKE_USER.id);
    expect(page).toContain("Terima kasih. Admin akan memeriksa sebelum tampil di peta.");
    expect(page).toContain(`href="/workshops/${UUID}"`);
    expect(page).toContain("Ban &lt;Jaya&gt;");
    expect(page).not.toContain(`href="/workshops/${OTHER_UUID}"`); // its page is not public yet
    expect(page).toMatch(/Sudah tayang[\s\S]*Sedang ditinjau[\s\S]*Diturunkan[\s\S]*Tidak tayang/); // unpublished by an admin
    expect(page).not.toContain(`href="/workshops/${HIDDEN}"`);
    vi.mocked(d1.fetchOwnSubmissionsD1).mockRejectedValue(new Error("D1 down"));
    const failed = await app.request("/profil", { headers: { Cookie: loggedInCookie() } }, env);
    expect(failed.status).toBe(200);
    expect(await failed.text()).toContain("Kiriman belum bisa dimuat");
  });
  it.each(["/api/geocode?q=jalan+sudirman", "/api/geocode/reverse?lat=-6.912&lon=107.612"])("answers 429 without asking Nominatim when its queue is full (%s)", async (path) => {
    const upstream = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("must not be called"));
    const res = await app.request(path, { headers: { Cookie: loggedInCookie(), "CF-Connecting-IP": "198.51.100.99" } }, { ...env, NOMINATIM_GATE: busyGate });
    expect(res.status).toBe(429);
    expect(upstream).not.toHaveBeenCalled();
    upstream.mockRestore();
  });
  it("keeps an address search at the edge, as a pin lookup is", async () => {
    const upstream = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json([]));
    await app.request("/api/geocode?q=jalan+melati", { headers: { "CF-Connecting-IP": "198.51.100.98" } }, env);
    expect((upstream.mock.calls[0]![1] as { cf?: unknown }).cf).toEqual({ cacheEverything: true, cacheTtlByStatus: { "200-299": 86400, "300-599": 0 } });
    upstream.mockRestore();
  });
  it("reverse geocodes a pin only for a contributor, rounded to about 100 m", async () => {
    const upstream = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ address: { road: "Jalan Contoh", city: "Bandung", state: "Jawa Barat" } }));
    vi.mocked(d1.getSessionUser).mockResolvedValue(null);
    expect((await app.request("/api/geocode/reverse?lat=-6.91234&lon=107.61234", {}, env)).status).toBe(401);
    const headers = { Cookie: loggedInCookie() };
    expect((await app.request("/api/geocode/reverse?lat=51.5&lon=0", { headers }, env)).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
    const res = await app.request("/api/geocode/reverse?lat=-6.912345&lon=107.612345", { headers }, env);
    expect(await res.json()).toEqual({ label: "Jalan Contoh, Bandung", city: "Bandung", district: null, province: "Jawa Barat" });
    const asked = new URL(String(upstream.mock.calls[0]![0]));
    // Cached at the edge for a day when Nominatim answers, never when it refuses.
    expect((upstream.mock.calls[0]![1] as { cf?: unknown }).cf).toEqual({ cacheEverything: true, cacheTtlByStatus: { "200-299": 86400, "300-599": 0 } });
    expect([asked.searchParams.get("lat"), asked.searchParams.get("lon")]).toEqual(["-6.912", "107.612"]);
    upstream.mockRejectedValue(new Error("offline"));
    expect((await app.request("/api/geocode/reverse?lat=-6.912&lon=107.612", { headers }, env)).status).toBe(502);
    upstream.mockRestore();
  });
  it.each(["/api/auth/login", "/api/auth/register"])("allows 5 tries a minute from one address on %s, then says to wait", async (path) => {
    // Login: a wrong password. Register: an email that is taken. Both answer 400 after reading the account.
    vi.mocked(d1.findUserByEmail).mockResolvedValue({ ...FAKE_USER, password_hash: "hashed:rahasia123" } as never);
    const from = (address: string) => app.request(path, {
      method: "POST", headers: { "Content-Type": "application/json", "CF-Connecting-IP": address },
      body: JSON.stringify({ email: FAKE_USER.email, password: "salah-sandi-1" }),
    }, env);
    const answers = [];
    for (let i = 0; i < 6; i++) answers.push(await from("192.0.2.50"));
    expect(answers.map((res) => res.status)).toEqual([400, 400, 400, 400, 400, 429]);
    expect(await answers[5]!.text()).toContain("Terlalu banyak percobaan");
    expect(d1.findUserByEmail).toHaveBeenCalledTimes(5); // the sixth never reaches the accounts
    expect((await from("192.0.2.51")).status).toBe(400);
  });

  it("redirects after sign-in to Profil or the add form, never to a client-chosen address", async () => {
    vi.mocked(d1.findUserByEmail).mockResolvedValue({ ...FAKE_USER, password_hash: "hashed:rahasia123" } as never);
    vi.mocked(d1.createSession).mockResolvedValue({ token: "t", expiresAt: "2099-01-01T00:00:00.000Z" });
    const login = async (next?: string) => (await app.request("/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json", "CF-Connecting-IP": "192.0.2.77" }, // its own tries
      body: JSON.stringify({ email: FAKE_USER.email, password: "rahasia123", next }),
    }, env)).headers.get("HX-Redirect");
    expect(await login("/profil")).toBe("/profil");
    expect(await login("https://evil.example")).toBe("/submit");
    expect(await login()).toBe("/submit");
  });
  it("serves the service worker and offline page without a session", async () => {
    const sw = await app.request("/sw.js", {}, env);
    expect(sw.headers.get("Content-Type")).toContain("text/javascript");
    expect(sw.headers.get("Cache-Control")).toBe("no-cache");
    expect(await sw.text()).toContain('const CACHE = "tambalban-dev"');
    const offline = await app.request("/offline", {}, env);
    expect(await offline.text()).toContain("Tidak ada koneksi");
    expect(d1.getSessionUser).not.toHaveBeenCalled();
  });
});

describe("lupa password", () => {
  const mailEnv: Env = { ...env, GMAIL_USER: "tambalban@example.com", GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop" };
  const account = { id: UUID, email: "", password_hash: null as string | null };
  let run = 0;
  let pending: Promise<unknown>[] = [];
  const mail = vi.mocked(mailer.sendMail);
  const ctx = { waitUntil: (p: Promise<unknown>) => void pending.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
  // a fresh address and IP per test, so the limiter of one test never reaches the next
  const post = (path: string, body: object, e: Env = mailEnv) =>
    app.request(path, { method: "POST", headers: { "Content-Type": "application/json", "CF-Connecting-IP": `203.0.113.${run}` }, body: JSON.stringify(body) }, e, ctx);
  const askLink = async (email = account.email) => {
    const res = await post("/api/auth/forgot", { email });
    await Promise.all(pending);
    return res;
  };
  const sentMail = () => {
    const [, to, , text] = mail.mock.calls[0]!;
    return { to, text };
  };
  const sentLink = () => new URL(/https:\S+/.exec(sentMail().text)![0]);
  const resetPage = async (token: string) => (await app.request(`/reset-password?token=${encodeURIComponent(token)}`, {}, mailEnv)).text();

  beforeEach(() => {
    vi.clearAllMocks();
    pending = [];
    account.email = `lupa${++run}@example.com`;
    account.password_hash = null;
    vi.mocked(d1.findUserByEmail).mockImplementation(async (_env, email) => (email === account.email ? (account as never) : null));
    vi.mocked(d1.findPasswordHash).mockImplementation(async () => ({ password_hash: account.password_hash }));
  });
  afterEach(() => { vi.useRealTimers(); });

  it("is offered on Masuk only when mail is set up", async () => {
    expect((await app.request("/lupa-password", {}, { ...env, GMAIL_USER: "tambalban@example.com" })).status).toBe(404);
    expect(await (await app.request("/login", {}, env)).text()).not.toContain("/lupa-password");
    expect(await (await app.request("/login", {}, mailEnv)).text()).toContain('href="/lupa-password"');
    expect((await app.request("/lupa-password", {}, env)).status).toBe(404);
    expect((await post("/api/auth/forgot", { email: account.email }, env)).status).toBe(404);
    expect(await (await app.request("/lupa-password", {}, mailEnv)).text()).toContain('hx-post="/api/auth/forgot"');
  });

  it("mails a link that opens the new-password form", async () => {
    expect((await askLink()).status).toBe(200);
    expect(sentMail().to).toBe(account.email);
    expect(sentLink().origin + sentLink().pathname).toBe("https://tambalban.dpdns.org/reset-password");
    expect(await resetPage(sentLink().searchParams.get("token")!)).toContain('hx-post="/api/auth/reset"');
  });

  it("answers an unknown email the same way and mails nothing", async () => {
    const res = await askLink();
    expect(res.status).toBe(200);
    expect(mail).toHaveBeenCalledTimes(1);
    const known = await res.text();
    mail.mockClear();
    expect(await (await askLink("tidak-ada@example.com")).text()).toBe(known);
    expect(mail).not.toHaveBeenCalled();
  });

  it("mails an address once a minute", async () => {
    await askLink();
    expect((await askLink()).status).toBe(200);
    expect(mail).toHaveBeenCalledTimes(1);
  });

  it("refuses a changed link and one older than 30 minutes", async () => {
    await askLink();
    const token = sentLink().searchParams.get("token")!;
    expect(await resetPage(`${token.slice(0, -1)}${token.endsWith("0") ? "1" : "0"}`)).toContain("tidak berlaku");
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 31 * 60_000 });
    expect(await resetPage(token)).toContain("tidak berlaku");
  });

  it("sets the new password, signs every session out and returns to Masuk", async () => {
    await askLink();
    const res = await post("/api/auth/reset", { token: sentLink().searchParams.get("token"), password: "password-baru" });
    expect(res.headers.get("HX-Redirect")).toBe("/login?reset=1");
    expect(d1.setPasswordHash).toHaveBeenCalledWith(mailEnv, UUID, "hashed:password-baru");
    expect(d1.deleteUserSessions).toHaveBeenCalledWith(mailEnv, UUID);
    const login = await (await app.request("/login?reset=1", {}, mailEnv)).text();
    expect(login).toContain('<div class="alert notice-success" role="status"><p>Password diganti'); // not wrapped in an error
    expect(login).not.toContain("notice-error");
  });

  it("takes a link once: the new password ends it", async () => {
    await askLink();
    const token = sentLink().searchParams.get("token");
    account.password_hash = "hashed:password-baru";
    const res = await post("/api/auth/reset", { token, password: "password-lain" });
    expect(res.status).toBe(400);
    expect(d1.setPasswordHash).not.toHaveBeenCalled();
  });

  it("refuses a password under 8 characters and leaves the account alone", async () => {
    await askLink();
    const res = await post("/api/auth/reset", { token: sentLink().searchParams.get("token"), password: "pendek" });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("minimal 8");
    expect(d1.setPasswordHash).not.toHaveBeenCalled();
  });
});

describe("suggesting a change (F5)", () => {
  const SHOP = "33333333-3333-4333-8333-000000000001";
  const REQUEST = "77777777-7777-4777-8777-000000000001";
  const PHOTO = "https://tambalban.dpdns.org/images/workshops/22222222-2222-4222-8222-000000000001.jpg";
  const ROW = {
    id: SHOP, name: "Ban Ana", lat: -6.25, lon: 106.79, address: "Jalan Contoh 1", city: null, province: null, district: null,
    phone: "0812-3456-7890", whatsapp: null, website: null, instagram: null, opening_hours: "08.00-17.00", image_url: null,
    source: "osm", verified: 1, verified_at: null, motorcycle_tyres: 1, car_tyres: 0, truck_tyres: 0, tubeless_repair: 0,
    vulcanizer: 0, balancing: 0, spooring: 0, roadside_service: 0, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-01-01T00:00:00.000Z",
  };
  const asSent = { name: "Ban Ana", address: "Jalan Contoh 1", phone: "0812-3456-7890", opening_hours: "08.00-17.00", motorcycle_tyres: "true" };
  const TWIN = "33333333-3333-4333-8333-000000000002";
  const NEAR = { for_id: SHOP, id: TWIN, name: "Ban <Kembar>", lat: -6.2505, lon: 106.79 };
  const FAR = { for_id: SHOP, id: "33333333-3333-4333-8333-000000000003", name: "Ban Jauh", lat: -6.253, lon: 106.79 };
  let address = 0;
  const send = (body: unknown, cookie = loggedInCookie(), from = `198.18.0.${++address}`) =>
    app.request(`/api/workshops/${SHOP}/changes`, { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json", "CF-Connecting-IP": from }, body: JSON.stringify(body) }, env);

  beforeEach(() => {
    vi.mocked(d1.fetchWorkshopByIdD1).mockReset().mockResolvedValue(ROW);
    vi.mocked(changes.saveChange).mockReset().mockResolvedValue(REQUEST);
    vi.mocked(changes.pendingChange).mockReset().mockResolvedValue(null);
    vi.mocked(changes.saveLocation).mockReset().mockResolvedValue(REQUEST);
    vi.mocked(changes.pendingLocation).mockReset().mockResolvedValue(null);
    vi.mocked(changes.saveReport).mockReset().mockResolvedValue(REQUEST);
    vi.mocked(d1.fetchNearbyPublishedD1).mockReset().mockResolvedValue([NEAR, FAR]);
    vi.mocked(changes.applyChange).mockReset().mockResolvedValue("applied");
    vi.mocked(changes.rejectChange).mockReset().mockResolvedValue(true);
  });

  it("asks for sign-in first, and comes back to the form", async () => {
    const res = await app.request(`/workshops/${SHOP}/usul`, {}, env);
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe(`/login?next=/workshops/${SHOP}/usul`);
    expect((await send({ ...asSent, phone: "0899" }, "")).status).toBe(401);
    expect(changes.saveChange).not.toHaveBeenCalled();
  });

  it("fills the form with what is published, under the sender's open request if there is one", async () => {
    vi.mocked(changes.pendingChange).mockResolvedValue({ changes: { opening_hours: "24 jam", services: ["car_tyres"], image_url: PHOTO }, note: "buka <terus>" });
    const page = await (await app.request(`/workshops/${SHOP}/usul`, { headers: { Cookie: loggedInCookie() } }, env)).text();
    expect(changes.pendingChange).toHaveBeenLastCalledWith(env, FAKE_USER.id, SHOP);
    expect(page).toContain(`hx-post="/api/workshops/${SHOP}/changes"`);
    expect(page).toContain('value="Ban Ana"');
    expect(page).toContain('value="24 jam"'); // their own waiting value, so it is not lost on the next send
    expect(page).toContain(`name="image_url" value="${PHOTO}"`);
    expect(page).toMatch(/name="car_tyres"[^>]*checked/);
    expect(page).not.toMatch(/name="motorcycle_tyres"[^>]*checked/);
    expect(page).toContain("yang baru menggantikannya");
    expect(page).toContain("buka &lt;terus&gt;</textarea>");
  });

  it("has no form for a workshop that is not on the map", async () => {
    vi.mocked(d1.fetchWorkshopByIdD1).mockResolvedValue(null);
    const page = await app.request(`/workshops/${SHOP}/usul`, { headers: { Cookie: loggedInCookie() } }, env);
    expect(page.status).toBe(404);
    expect((await send({ ...asSent, phone: "0899" })).status).toBe(404);
    expect((await app.request("/workshops/not-an-id/usul", { headers: { Cookie: loggedInCookie() } }, env)).status).toBe(404);
    expect(changes.saveChange).not.toHaveBeenCalled();
  });

  it("saves only what differs, under the session user", async () => {
    const res = await send({ ...asSent, phone: "0899 111", note: " nomor baru ", user_id: "someone-else" });
    expect(res.status).toBe(200);
    expect(res.headers.get("HX-Redirect")).toBe("/profil?usulan=1");
    expect(changes.saveChange).toHaveBeenCalledWith(env, FAKE_USER.id, SHOP, { phone: "0899 111" }, "nomor baru");
  });

  it("refuses an unchanged form, and a photo this site did not store", async () => {
    const same = await send(asSent);
    expect(same.status).toBe(400);
    expect(await same.text()).toContain("Belum ada yang diubah");
    for (const image_url of ["https://evil.example/x.jpg", "https://tambalban.dpdns.org/images/avatars/22222222-2222-4222-8222-000000000001.jpg", `${PHOTO}?track=1`]) {
      expect((await send({ ...asSent, image_url })).status).toBe(400);
    }
    expect(changes.saveChange).not.toHaveBeenCalled();
  });

  it("allows 5 requests a minute from one address", async () => {
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await send({ ...asSent, phone: `08${i}` }, loggedInCookie(), "198.18.1.1")).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });

  const pin = (over: Record<string, unknown> = {}) => ({ kind: "location", lat: "-6.251000", lon: "106.791000", ...over });

  it("asks for sign-in before the pin page, and returns to it", async () => {
    const res = await app.request(`/workshops/${SHOP}/usul/lokasi`, {}, env);
    expect(res.headers.get("Location")).toBe(`/login?next=/workshops/${SHOP}/usul/lokasi`);
    const login = await (await app.request(`/login?next=/workshops/${SHOP}/usul/lokasi`, {}, env)).text();
    expect(login).toContain(`name="next" value="/workshops/${SHOP}/usul/lokasi"`);
  });

  it("starts the pin where it is published, or where the sender's open request left it", async () => {
    const open = async () => (await app.request(`/workshops/${SHOP}/usul/lokasi`, { headers: { Cookie: loggedInCookie() } }, env)).text();
    const fresh = await open();
    expect(fresh).toContain('data-old-lat="-6.25" data-old-lon="106.79"');
    expect(fresh).toMatch(/id="lat"[^>]*value="-6.25"/);
    vi.mocked(changes.pendingLocation).mockResolvedValue({ point: { lat: -6.3, lon: 106.8 }, note: "di <seberang>" });
    const again = await open();
    expect(again).toMatch(/id="lat"[^>]*value="-6.3"/);
    expect(again).toContain('data-old-lat="-6.25"');
    expect(again).toContain("di &lt;seberang&gt;</textarea>");
  });

  it("saves a moved pin under the session user", async () => {
    const res = await send(pin({ note: " di seberang ", user_id: "someone-else" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("HX-Redirect")).toBe("/profil?usulan=1");
    expect(changes.saveLocation).toHaveBeenCalledWith(env, FAKE_USER.id, SHOP, { lat: -6.251, lon: 106.791 }, "di seberang");
    expect(changes.saveChange).not.toHaveBeenCalled();
  });

  it("refuses a pin that was not moved, is outside Indonesia or is missing", async () => {
    const same = await send(pin({ lat: "-6.25", lon: "106.79" }));
    expect(same.status).toBe(400);
    expect(await same.text()).toContain("belum digeser");
    for (const over of [{ lat: "40" }, { lat: "" }, { lon: "abc" }]) expect((await send(pin(over))).status).toBe(400);
    expect((await send(pin(), "")).status).toBe(401);
    expect(changes.saveLocation).not.toHaveBeenCalled();
  });

  const open = async (page: string, cookie = loggedInCookie()) => app.request(`/workshops/${SHOP}/usul/${page}`, { headers: { Cookie: cookie } }, env);

  it("asks for sign-in before the report pages, and returns to them", async () => {
    for (const page of ["tutup", "ganda"]) {
      expect((await open(page, "")).headers.get("Location")).toBe(`/login?next=/workshops/${SHOP}/usul/${page}`);
      const login = await (await app.request(`/login?next=/workshops/${SHOP}/usul/${page}`, {}, env)).text();
      expect(login).toContain(`name="next" value="/workshops/${SHOP}/usul/${page}"`);
    }
  });

  it("offers only workshops within 200 m as the other entry, and no button without one", async () => {
    const page = await (await open("ganda")).text();
    expect(page).toContain(`name="other_id" value="${TWIN}"`);
    expect(page).toContain("Ban &lt;Kembar&gt;");
    expect(page).not.toContain("Ban Jauh");
    vi.mocked(d1.fetchNearbyPublishedD1).mockResolvedValue([FAR]);
    const none = await (await open("ganda")).text();
    expect(none).toContain("Tidak ada bengkel lain");
    expect(none).not.toContain('type="submit"');
  });

  it("saves a closure report and a duplicate report under the session user", async () => {
    expect((await send({ kind: "closed", state: "moved", note: " pindah ", user_id: "x" })).status).toBe(200);
    expect(changes.saveReport).toHaveBeenLastCalledWith(env, FAKE_USER.id, SHOP, "closed", { state: "moved" }, "pindah");
    expect((await send({ kind: "duplicate", other_id: TWIN })).status).toBe(200);
    expect(changes.saveReport).toHaveBeenLastCalledWith(env, FAKE_USER.id, SHOP, "duplicate", { other_id: TWIN }, null);
  });

  it("refuses a report with no reason, or a twin that is not nearby", async () => {
    for (const body of [{ kind: "closed" }, { kind: "closed", state: "maybe" }, { kind: "duplicate" }, { kind: "duplicate", other_id: FAR.id }, { kind: "duplicate", other_id: SHOP }]) {
      expect((await send(body)).status).toBe(400);
    }
    expect((await send({ kind: "closed", state: "closed" }, "")).status).toBe(401);
    expect(changes.saveReport).not.toHaveBeenCalled();
    expect(changes.saveChange).not.toHaveBeenCalled();
  });

  const decide = async (action: "apply" | "reject", body: unknown, cookie?: string) =>
    app.request(`/api/admin/changes/${REQUEST}/${action}?next=${SHOP}`, {
      method: "POST", headers: { Cookie: cookie ?? (await adminCookie()), "Content-Type": "application/json" }, body: JSON.stringify(body),
    }, env);

  it("lets only an admin decide", async () => {
    expect((await decide("apply", { apply_phone: "true" }, loggedInCookie())).status).toBe(401);
    expect((await decide("reject", {}, loggedInCookie())).status).toBe(401);
    expect(changes.applyChange).not.toHaveBeenCalled();
    expect(changes.rejectChange).not.toHaveBeenCalled();
  });

  it("applies the ticked fields and opens the next item", async () => {
    const res = await decide("apply", { apply_phone: "true", apply_services: "true", apply_role: "true", reason: "" });
    expect(changes.applyChange).toHaveBeenCalledWith(env, REQUEST, ["phone", "services"], undefined, null);
    expect(res.headers.get("HX-Location")).toContain(`/admin?id=${SHOP}&done=applied`);
  });

  it.each([["nothing", 400, "Centang dulu"], ["gone", 409, "sudah diganti atau diputuskan"]] as const)("says why nothing was applied: %s", async (result, status, message) => {
    vi.mocked(changes.applyChange).mockResolvedValue(result);
    const res = await decide("apply", {});
    expect(res.status).toBe(status);
    expect(await res.text()).toContain(message);
  });

  it("rejects with the reason, or none", async () => {
    const res = await decide("reject", { reason: "  Nomor salah " });
    expect(changes.rejectChange).toHaveBeenCalledWith(env, REQUEST, "Nomor salah", null);
    expect(res.headers.get("HX-Location")).toContain("done=rejected");
    await decide("reject", { reason: "   " });
    expect(changes.rejectChange).toHaveBeenLastCalledWith(env, REQUEST, null, null);
    vi.mocked(changes.rejectChange).mockResolvedValue(false);
    expect((await decide("reject", {})).status).toBe(409);
  });

  it("returns from sign-in to the form, and nowhere else", async () => {
    vi.mocked(d1.findUserByEmail).mockResolvedValue({ ...FAKE_USER, password_hash: "hashed:rahasia123" } as never);
    vi.mocked(d1.createSession).mockResolvedValue({ token: "t", expiresAt: "2099-01-01T00:00:00.000Z" });
    const login = async (next: string) => (await app.request("/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.18.2.1" },
      body: JSON.stringify({ email: FAKE_USER.email, password: "rahasia123", next }),
    }, env)).headers.get("HX-Redirect");
    expect(await login(`/workshops/${SHOP}/usul`)).toBe(`/workshops/${SHOP}/usul`);
    expect(await login(`/workshops/${SHOP}/usul/../../admin`)).toBe("/submit");
    expect(await login("//evil.example/workshops")).toBe("/submit");
    const page = await (await app.request(`/login?next=/workshops/${SHOP}/usul`, {}, env)).text();
    expect(page).toContain(`name="next" value="/workshops/${SHOP}/usul"`);
    expect(page).toContain(`href="/register?next=/workshops/${SHOP}/usul"`);
  });
});


describe("a workshop that is not on the map", () => {
  it("answers 404, so search engines drop it", async () => {
    vi.mocked(d1.fetchWorkshopByIdD1).mockReset().mockResolvedValue(null);
    expect((await app.request("/workshops/33333333-3333-4333-8333-000000000001", {}, env)).status).toBe(404);
  });
});

describe("a closed workshop", () => {
  const SHOP = "33333333-3333-4333-8333-000000000001";
  it("answers 410 and offers the closest open ones", async () => {
    vi.mocked(d1.fetchWorkshopByIdD1).mockReset().mockResolvedValue(null);
    vi.mocked(d1.fetchVerifiedWorkshopsD1).mockReset().mockResolvedValue([]);
    const DB = { prepare: () => ({ bind: () => ({ first: async () => ({ id: SHOP, name: "Ban <Tutup>", lat: -6.25, lon: 106.79 }) }) }) };
    const res = await app.request(`/workshops/${SHOP}`, {}, { ...env, DB } as never);
    expect(res.status).toBe(410);
    const html = await res.text();
    expect(html).toContain("Bengkel ini sudah tutup");
    expect(html).toContain("Ban &lt;Tutup&gt;");
  });
});
