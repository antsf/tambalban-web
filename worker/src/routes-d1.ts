import { Hono } from "hono";
import type { Context } from "hono";
import type { Env } from "./lib/env";
import * as d1 from "./lib/d1";
import { verifyAgainstSupabaseAuth } from "./lib/legacy-auth";
import { getAdminActor, getUserAccess, markAdminLoginVerified, setUserStatus, fetchAdminUsersAccess } from "./lib/access";
import { decideWorkshop, fetchPendingWorkshops } from "./lib/moderation";
import {
  loginSchema,
  bboxSchema,
  submissionSchema,
  reviewSchema,
  profileUpdateSchema,
  adminUserStatusSchema,
  adminUsersQuerySchema,
  rejectSubmissionSchema,
  adminDataQuerySchema,
} from "./lib/validation";
import { rateLimit, clientIp } from "./lib/rate-limit";
import { resizeUploadImage } from "./lib/image";
import { uploadWorkshopImage, uploadAvatarImage } from "./lib/r2";

/**
 * Bearer-token JSON API for the Android app — Phase 2+4a of the Supabase -> D1 migration
 * (specs/d1-migration-plan.md). Deliberately isolated from routes.ts: nothing here is wired
 * into the live cookie/HTML surface, and none of it is called by production clients yet.
 *
 * Covers: register/login/logout/profile, read+write workshops/reviews, and the admin queue —
 * mirrors routes.ts's Supabase-backed equivalents route-for-route, but returns JSON everywhere
 * (routes.ts mixes in HTML/HTMX responses for the browser; this API never does).
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const appD1 = new Hono<{ Bindings: Env }>();

appD1.use("/api/v2/admin/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  // Header presence is not authentication: ambient cookies keep their CSRF boundary.
  if (c.req.header("Cookie") && !["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
    const origin = c.req.header("Origin");
    const referer = c.req.header("Referer");
    let allowed = c.req.header("Sec-Fetch-Site") !== "cross-site";
    try {
      if (origin !== undefined) allowed &&= origin === new URL(c.req.url).origin;
      else if (referer) allowed &&= new URL(referer).origin === new URL(c.req.url).origin;
    } catch { allowed = false; }
    if (!allowed) return c.json({ error: "Forbidden origin" }, 403);
  }
  await next();
});

// Private access metadata/password hashes are never part of the ordinary API DTO.
function publicUser(user: d1.UserRow): d1.UserRow {
  const { id, email, username, full_name, phone, avatar_url, created_at, updated_at } = user;
  return { id, email, username, full_name, phone, avatar_url, created_at, updated_at };
}

async function bearerUser(c: Context<{ Bindings: Env }>) {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const token = header.slice("Bearer ".length).trim();
  if (!token) return null;
  try { return await d1.getSessionUser(c.env, token); }
  catch { return null; }
}

appD1.post("/api/v2/auth/register", async (c) => {
  const ip = clientIp(c.req.raw);
  if (!rateLimit(`v2reg:${ip}`, 5)) return c.json({ error: "Terlalu banyak percobaan." }, 429);

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Permintaan tidak valid" }, 400);
  }
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Input tidak valid" }, 400);

  const existing = await d1.findUserByEmail(c.env, parsed.data.email);
  if (existing) return c.json({ error: "Email sudah terdaftar" }, 400);

  const passwordHash = await d1.hashPassword(parsed.data.password);
  const user = await d1.createUser(c.env, parsed.data.email, passwordHash);
  const session = await d1.createSession(c.env, user.id);
  return c.json({ token: session.token, expires_at: session.expiresAt, user: publicUser(user) });
});

appD1.post("/api/v2/auth/login", async (c) => {
  const ip = clientIp(c.req.raw);
  if (!rateLimit(`v2login:${ip}`, 5)) return c.json({ error: "Terlalu banyak percobaan." }, 429);

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Permintaan tidak valid" }, 400);
  }
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Input tidak valid" }, 400);

  try {
  const found = await d1.findUserByEmail(c.env, parsed.data.email);
  if (!found) return c.json({ error: "Email/password salah" }, 400);
  const access = await getUserAccess(c.env, found.id);
  if (!access || access.status !== "active") return c.json({ error: "Email/password salah" }, 400);

  if (found.password_hash === null) {
    // Migrated user, no D1 password yet — verify against the still-live Supabase Auth,
    // and only on success adopt a fresh D1 password hash (see lib/legacy-auth.ts).
    const legacyOk = await verifyAgainstSupabaseAuth(c.env, parsed.data.email, parsed.data.password);
    if (!legacyOk) return c.json({ error: "Email/password salah" }, 400);
    const newHash = await d1.hashPassword(parsed.data.password);
    await d1.setPasswordHash(c.env, found.id, newHash);
  } else if (!(await d1.verifyPassword(parsed.data.password, found.password_hash))) {
    return c.json({ error: "Email/password salah" }, 400);
  }

  const { password_hash: _unused, ...user } = found;
  if (access.role === "admin") await markAdminLoginVerified(c.env, found.id);
  const session = await d1.createSession(c.env, user.id);
  return c.json({ token: session.token, expires_at: session.expiresAt, user: publicUser(user) });
  } catch { return c.json({ error: "Gagal masuk. Coba lagi nanti." }, 502); }
});

appD1.post("/api/v2/auth/logout", async (c) => {
  const header = c.req.header("Authorization");
  if (header?.startsWith("Bearer ")) {
    await d1.deleteSession(c.env, header.slice("Bearer ".length).trim());
  }
  return c.body(null, 204);
});

appD1.get("/api/v2/profile", async (c) => {
  const user = await bearerUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  return c.json(publicUser(user));
});

appD1.get("/api/v2/workshops", async (c) => {
  const parsed = bboxSchema.safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: "Parameter tidak valid" }, 400);
  const { search, minLat, maxLat, minLng, maxLng } = parsed.data;
  const hasBbox = [minLat, maxLat, minLng, maxLng].every((v) => v !== undefined);
  try {
    const rows = await d1.fetchVerifiedWorkshopsD1(c.env, {
      search,
      bbox: hasBbox ? { minLat: minLat!, maxLat: maxLat!, minLng: minLng!, maxLng: maxLng! } : undefined,
    });
    return c.json(rows.map(d1.toWorkshop));
  } catch {
    return c.json({ error: "Gagal memuat data" }, 502);
  }
});

appD1.get("/api/v2/workshops/:id", async (c) => {
  const id = c.req.param("id");
  if (!UUID_RE.test(id)) return c.json({ error: "Invalid ID" }, 400);
  try {
    const row = await d1.fetchWorkshopByIdD1(c.env, id);
    if (!row) return c.json({ error: "Tidak ditemukan" }, 404);
    return c.json(d1.toWorkshop(row));
  } catch {
    return c.json({ error: "Gagal memuat data" }, 502);
  }
});

appD1.get("/api/v2/workshops/:id/reviews", async (c) => {
  const id = c.req.param("id");
  if (!UUID_RE.test(id)) return c.json({ error: "Invalid ID" }, 400);
  try {
    const rows = await d1.fetchReviewsD1(c.env, id);
    return c.json(rows);
  } catch {
    return c.json({ error: "Gagal memuat data" }, 502);
  }
});

/** Shared body/validation for the two upload routes below — mirrors routes.ts's POST /api/upload. */
async function handleImageUpload(
  c: Context<{ Bindings: Env }>,
  upload: (env: Env, file: ArrayBuffer, contentType: string, ext: string) => Promise<string>,
) {
  const user = await bearerUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  const ct = c.req.header("Content-Type") ?? "";
  if (!ct.includes("multipart/form-data")) return c.json({ error: "Invalid content type" }, 400);
  const formData = await c.req.formData();
  const raw = formData.get("file");
  if (!raw || typeof raw === "string") return c.json({ error: "No file" }, 400);
  const file = raw as { type: string; size: number; arrayBuffer(): Promise<ArrayBuffer> };
  const allowed = ["image/jpeg", "image/png", "image/webp"];
  if (!allowed.includes(file.type)) return c.json({ error: "Format tidak didukung. Gunakan JPG, PNG, atau WebP." }, 400);
  if (file.size > 5 * 1024 * 1024) return c.json({ error: "Ukuran maksimal 5MB." }, 400);
  try {
    const buf = new Uint8Array(await file.arrayBuffer());
    let resized: ArrayBuffer;
    try {
      resized = resizeUploadImage(buf);
    } catch {
      return c.json({ error: "Gambar tidak valid atau rusak. Gunakan JPG, PNG, atau WebP." }, 400);
    }
    const url = await upload(c.env, resized, "image/webp", "webp");
    return c.json({ url });
  } catch {
    return c.json({ error: "Gagal mengunggah foto. Coba lagi nanti." }, 500);
  }
}

/**
 * POST /api/v2/upload/workshop
 *
 * Bearer-only, rate-limited. Same contract as routes.ts's POST /api/upload (resize to WebP,
 * store in the `tambalban-workshops` R2 bucket) — the cookie-based route can't be reused
 * as-is since the Android app has no cookie jar, only a bearer token.
 */
appD1.post("/api/v2/upload/workshop", async (c) => {
  const ip = clientIp(c.req.raw);
  if (!rateLimit(`v2upl:${ip}`, 10)) return c.json({ error: "Terlalu banyak permintaan" }, 429);
  return handleImageUpload(c, uploadWorkshopImage);
});

/**
 * POST /api/v2/upload/avatar
 *
 * Bearer-only, rate-limited. Stores in the `tambalban-avatars` R2 bucket. No cookie-based
 * equivalent exists yet — the web app doesn't have an avatar-upload UI, only Android does.
 */
appD1.post("/api/v2/upload/avatar", async (c) => {
  const ip = clientIp(c.req.raw);
  if (!rateLimit(`v2upl:${ip}`, 10)) return c.json({ error: "Terlalu banyak permintaan" }, 429);
  return handleImageUpload(c, uploadAvatarImage);
});

appD1.post("/api/v2/workshops", async (c) => {
  const user = await bearerUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  const ip = clientIp(c.req.raw);
  if (!rateLimit(`v2sub:${ip}`, 5)) return c.json({ error: "Terlalu banyak kiriman. Coba lagi nanti." }, 429);

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Permintaan tidak valid" }, 400);
  }
  const parsed = submissionSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Input tidak valid" }, 400);

  try {
    const row = await d1.insertWorkshopD1(c.env, user.id, parsed.data);
    return c.json(d1.toWorkshop(row), 201);
  } catch {
    return c.json({ error: "Gagal menyimpan kiriman. Coba lagi nanti." }, 502);
  }
});

appD1.post("/api/v2/workshops/:id/reviews", async (c) => {
  const user = await bearerUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);
  const workshopId = c.req.param("id");
  if (!UUID_RE.test(workshopId)) return c.json({ error: "Invalid ID" }, 400);
  const ip = clientIp(c.req.raw);
  if (!rateLimit(`v2rev:${ip}`, 10)) return c.json({ error: "Terlalu banyak ulasan. Coba lagi nanti." }, 429);

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Permintaan tidak valid" }, 400);
  }
  const parsed = reviewSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Input tidak valid" }, 400);

  try {
    const row = await d1.insertReviewD1(c.env, user.id, workshopId, parsed.data.rating, parsed.data.comment);
    return c.json(row, 201);
  } catch {
    return c.json({ error: "Gagal menyimpan ulasan. Coba lagi nanti." }, 502);
  }
});

appD1.patch("/api/v2/profile", async (c) => {
  const user = await bearerUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Permintaan tidak valid" }, 400);
  }
  const parsed = profileUpdateSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? "Input tidak valid" }, 400);

  try {
    const row = await d1.updateProfileD1(c.env, user.id, parsed.data);
    return c.json(publicUser(row));
  } catch {
    return c.json({ error: "Gagal memperbarui profil." }, 502);
  }
});

// ---------- admin (live role/status checks for both transports) ----------

async function adminActorD1(c: Context<{ Bindings: Env }>) {
  try {
    const authorization = c.req.header("Authorization");
    if (authorization !== undefined) {
      const match = /^Bearer ([A-Za-z0-9_-]+)$/i.exec(authorization);
      if (!match) return null;
      // Fixed helper API reads the user cookie. Pass only the actual opaque bearer
      // token; never fall back to ambient legacy/admin cookies on bearer failure.
      return await getAdminActor(c.env, `tb_access_token=${match[1]}`);
    }
    return await getAdminActor(c.env, c.req.header("Cookie"));
  } catch { return null; }
}

const adminGateD1 = async (c: Context<{ Bindings: Env }>): Promise<boolean> => !!(await adminActorD1(c));

appD1.get("/api/v2/admin/submissions", async (c) => {
  if (!(await adminGateD1(c))) return c.json({ error: "Unauthorized" }, 401);
  try {
    return c.json(await fetchPendingWorkshops(c.env));
  } catch {
    return c.json({ error: "Gagal memuat" }, 502);
  }
});

appD1.get("/api/v2/admin/workshops", async (c) => {
  if (!(await adminGateD1(c))) return c.json({ error: "Unauthorized" }, 401);
  const parsed = adminDataQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: "Parameter tidak valid" }, 400);
  try {
    const rows = await d1.fetchAllWorkshopsD1(c.env, {
      search: parsed.data.search,
      verified: parsed.data.verified === "true" ? true : parsed.data.verified === "false" ? false : undefined,
      source: parsed.data.source,
      limit: parsed.data.limit,
      offset: parsed.data.offset,
    });
    return c.json(rows.map(d1.toWorkshop));
  } catch {
    return c.json({ error: "Gagal memuat" }, 502);
  }
});

/** Admin-only, one-way — no un-publish route, matching routes.ts's contract exactly. */
appD1.post("/api/v2/admin/submissions/:id/publish", async (c) => {
  const actor = await adminActorD1(c);
  if (!actor) return c.json({ error: "Unauthorized" }, 401);
  const id = c.req.param("id");
  if (!UUID_RE.test(id)) return c.json({ error: "Invalid ID" }, 400);
  try {
    const result = await decideWorkshop(c.env, actor, id, "approved");
    if (!result.ok) return c.json({ error: result.error }, result.status);
    return c.body(null, 200);
  } catch {
    return c.json({ error: "Gagal menerbitkan." }, 502);
  }
});

appD1.post("/api/v2/admin/submissions/:id/remove", async (c) => {
  if (!(await adminGateD1(c))) return c.json({ error: "Unauthorized" }, 401);
  const id = c.req.param("id");
  if (!UUID_RE.test(id)) return c.json({ error: "Invalid ID" }, 400);
  return c.json({ error: "Penghapusan dinonaktifkan. Gunakan penolakan dengan alasan." }, 409);
});

function validUuids(body: unknown): string[] {
  const ids = body && typeof body === "object" ? (body as Record<string, unknown>).ids : undefined;
  return [...new Set(Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string" && UUID_RE.test(x)) : [])];
}

appD1.post("/api/v2/admin/bulk/publish", async (c) => {
  const actor = await adminActorD1(c);
  if (!actor) return c.json({ error: "Unauthorized" }, 401);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid" }, 400);
  }
  const ids = validUuids(body);
  if (!ids.length) return c.json({ error: "No IDs" }, 400);
  let published = 0;
  const failures: { id: string; status: number }[] = [];
  for (const id of ids) {
    try {
      const result = await decideWorkshop(c.env, actor, id, "approved");
      if (result.ok) published++;
      else failures.push({ id, status: result.status });
    } catch { failures.push({ id, status: 502 }); }
  }
  return failures.length ? c.json({ published, failed: failures.length, failures }, 409) : c.json({ published });
});

appD1.post("/api/v2/admin/bulk/remove", async (c) => {
  if (!(await adminGateD1(c))) return c.json({ error: "Unauthorized" }, 401);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid" }, 400);
  }
  const ids = validUuids(body);
  if (!ids.length) return c.json({ error: "No IDs" }, 400);
  return c.json({ error: "Penghapusan dinonaktifkan. Gunakan penolakan dengan alasan." }, 409);
});

appD1.get("/api/v2/admin/users", async (c) => {
  if (!(await adminGateD1(c))) return c.json({ error: "Unauthorized" }, 401);
  const parsed = adminUsersQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: "Parameter tidak valid" }, 400);
  try { return c.json(await fetchAdminUsersAccess(c.env, parsed.data.search)); }
  catch { return c.json({ error: "Gagal memuat pengguna." }, 502); }
});

appD1.post("/api/v2/admin/users/:id/status", async (c) => {
  const actor = await adminActorD1(c);
  if (!actor) return c.json({ error: "Unauthorized" }, 401);
  if (actor.kind !== "user") return c.json({ error: "Masuk dengan akun admin diperlukan." }, 403);
  const id = c.req.param("id");
  if (!UUID_RE.test(id)) return c.json({ error: "Invalid ID" }, 400);
  let body: unknown;
  try { body = await c.req.json(); } catch { return c.json({ error: "Invalid" }, 400); }
  const parsed = adminUserStatusSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Status tidak valid" }, 400);
  try {
    const result = await setUserStatus(c.env, actor.userId, id, parsed.data.status);
    if (!result.ok) return c.json({ error: result.error }, result.status);
    return c.json({ ok: true });
  } catch { return c.json({ error: "Gagal memperbarui status." }, 502); }
});

appD1.post("/api/v2/admin/submissions/:id/reject", async (c) => {
  const actor = await adminActorD1(c);
  if (!actor) return c.json({ error: "Unauthorized" }, 401);
  if (actor.kind !== "user") return c.json({ error: "Masuk dengan akun admin diperlukan." }, 403);
  const id = c.req.param("id");
  if (!UUID_RE.test(id)) return c.json({ error: "Invalid ID" }, 400);
  let body: unknown;
  try { body = await c.req.json(); } catch { return c.json({ error: "Invalid" }, 400); }
  const parsed = rejectSubmissionSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "Alasan wajib diisi (maksimal 500 karakter)." }, 400);
  try {
    const result = await decideWorkshop(c.env, actor, id, "rejected", parsed.data.reason);
    if (!result.ok) return c.json({ error: result.error }, result.status);
    return c.json({ ok: true });
  } catch { return c.json({ error: "Gagal menolak kiriman." }, 502); }
});
