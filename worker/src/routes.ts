import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import type { Env } from "./lib/env";
import * as d1 from "./lib/d1";
import { verifyAgainstSupabaseAuth } from "./lib/legacy-auth";
import { uploadWorkshopImage } from "./lib/r2";
import { getUserToken, userTokenCookie, clearUserTokenCookie } from "./lib/user-auth";
import { setSessionCookie, clearSessionCookie, validateAdminPassword } from "./lib/admin-auth";
import { getAdminActor, getUserAccess, markAdminLoginVerified, fetchAdminUsersAccess, setUserStatus, type AdminActor } from "./lib/access";
import type { Workshop } from "./lib/supabase";
import { decideWorkshop, fetchPendingWorkshops, fetchOwnModeratedWorkshops } from "./lib/moderation";
import { rateLimit, clientIp } from "./lib/rate-limit";
import { securityHeaders } from "./lib/security";
import {
  submissionSchema,
  loginSchema,
  geocodeSchema,
  adminLoginSchema,
  bboxSchema,
  adminDataQuerySchema,
  adminUsersQuerySchema,
  adminReviewsQuerySchema,
  adminUserStatusSchema,
  rejectSubmissionSchema,
} from "./lib/validation";
import {
  homePage,
  workshopDetailPage,
  workshopDetailUnavailablePage,
  loginPage,
  registerPage,
  submitPage,
  adminLoginPage,
  adminQueuePage,
  adminAllDataPage,
  adminDataList,
  adminUsersPage,
  adminReviewsPage,
  ownSubmissionsPage,
} from "./views/pages";
import { errorToast, successToast } from "./views/layout";
import { resizeUploadImage } from "./lib/image";
import { SITE_URL } from "./lib/site";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const app = new Hono<{ Bindings: Env }>();

app.use("*", securityHeaders);

const isSecure = (url: string): boolean => url.startsWith("https://");

// Authorization headers never exempt ambient cookie authority from origin checks.
// Missing browser headers are retained for existing non-browser/legacy clients.
app.use("/api/*", async (c, next) => {
  const bearerOnlyV2 = c.req.path.startsWith("/api/v2/") && !c.req.header("Cookie");
  if (!bearerOnlyV2 && (!["GET", "HEAD", "OPTIONS"].includes(c.req.method) || c.req.path.endsWith("/logout"))) {
    const origin = c.req.header("Origin");
    const referer = c.req.header("Referer");
    let allowed = c.req.header("Sec-Fetch-Site") !== "cross-site";
    try {
      if (origin !== undefined) allowed &&= origin === new URL(c.req.url).origin;
      else if (referer) allowed &&= new URL(referer).origin === new URL(c.req.url).origin;
    } catch { allowed = false; }
    if (!allowed) return c.json({ error: "Forbidden origin" }, 403);
  }
  if (c.req.path.startsWith("/api/admin/")) c.header("Cache-Control", "no-store");
  await next();
});

async function adminActor(c: Context<{ Bindings: Env }>) {
  try { return await getAdminActor(c.env, c.req.header("Cookie")); }
  catch { return null; } // Missing schema/outage never falls back to admin access.
}

type PrivateModeration = {
  workshop_id: string; moderation_status: "pending" | "approved" | "rejected";
  rejection_reason: string | null; decided_by: string | null; decided_at: string | null;
};

/** Private admin enrichment only: do not extend public Workshop/toWorkshop DTOs. */
async function enrichAdminWorkshops(env: Env, rows: Workshop[]) {
  const states = new Map<string, PrivateModeration>();
  for (let offset = 0; offset < rows.length; offset += 80) {
    const ids = rows.slice(offset, offset + 80).map((row) => row.id);
    const { results } = await env.DB.prepare(`SELECT workshop_id, status AS moderation_status,
      reason AS rejection_reason, actor_user_id AS decided_by, decided_at FROM workshop_moderation
      WHERE workshop_id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all<PrivateModeration>();
    for (const state of results) states.set(state.workshop_id, state);
  }
  return rows.map((row) => ({ ...row, moderation_status: row.verified ? "approved" as const : "pending" as const, ...states.get(row.id) }));
}

// ---------- images (R2) ----------

const IMAGE_KEY_RE = /^[a-zA-Z0-9-]+\.(webp|jpg|jpeg|png)$/;

/**
 * Serves R2 objects through this Worker's own domain rather than R2's `pub-*.r2.dev` domain
 * — see lib/r2.ts for why (that domain got MITM'd by a carrier's content filter in testing).
 * Keys are `<uuid>.<ext>`, immutable once uploaded (a new upload always gets a fresh UUID),
 * so a long-lived cache header is safe.
 */
app.get("/images/:bucket/:key", async (c) => {
  const key = c.req.param("key");
  if (!IMAGE_KEY_RE.test(key)) return c.notFound();
  const bucketParam = c.req.param("bucket");
  const bucket = bucketParam === "workshops" ? c.env.WORKSHOPS_BUCKET : bucketParam === "avatars" ? c.env.AVATARS_BUCKET : null;
  if (!bucket) return c.notFound();
  const object = await bucket.get(key);
  if (!object) return c.notFound();
  c.header("Cache-Control", "public, max-age=31536000, immutable");
  c.header("Content-Type", object.httpMetadata?.contentType ?? "application/octet-stream");
  return c.body(object.body);
});

// ---------- pages ----------

interface SessionState {
  email: string | null;
  admin: boolean;
  adminActor?: AdminActor;
}

/** D1 session tokens are opaque — resolving one to a user always means a DB lookup, unlike
 * the Supabase JWT this replaced (which decoded client-side with no DB round trip). */
async function getD1SessionUser(c: Context<{ Bindings: Env }>): Promise<d1.UserRow | null> {
  const token = getUserToken(c.req.header("Cookie"));
  if (!token) return null;
  try { return await d1.getSessionUser(c.env, token); }
  catch { return null; }
}

/** Read both cookies once so every page can render a consistent header. */
async function getSession(c: Context<{ Bindings: Env }>): Promise<SessionState> {
  const [user, admin] = await Promise.all([
    getD1SessionUser(c),
    adminActor(c),
  ]);
  return { email: user?.email ?? null, admin: admin !== null, adminActor: admin ?? undefined };
}

app.get("/", async (c) => {
  const s = await getSession(c);
  const flash = c.req.query("submitted") === "1" ? successToast("Kiriman diterima. Menunggu peninjauan admin.") : "";
  return c.html(homePage(s, flash));
});

app.get("/workshops/:id", async (c) => {
  const s = await getSession(c);
  const id = c.req.param("id");
  if (!UUID_RE.test(id)) return c.html(workshopDetailPage(null, s));
  try {
    const w = await d1.fetchWorkshopByIdD1(c.env, id);
    return c.html(workshopDetailPage(w ? d1.toWorkshop(w) : null, s));
  } catch {
    return c.html(workshopDetailUnavailablePage(s, `/workshops/${id}`), 502);
  }
});

app.get("/login", async (c) => {
  const s = await getSession(c);
  if (s.email) return c.redirect(s.admin ? "/admin" : "/submit");
  const flash = c.req.query("registered") === "1" ? successToast("Akun dibuat. Cek email untuk konfirmasi, lalu masuk.") : "";
  return c.html(loginPage(flash, { email: null, admin: s.admin }));
});

app.get("/register", async (c) => {
  const s = await getSession(c);
  if (s.email) return c.redirect("/submit");
  return c.html(registerPage(undefined, { email: null, admin: s.admin }));
});

app.get("/submit", async (c) => {
  const s = await getSession(c);
  return c.html(submitPage(s.email, s.admin));
});

app.get("/admin/login", async (c) => {
  const s = await getSession(c);
  if (s.admin) return c.redirect("/admin");
  return c.html(adminLoginPage(c.env.ADMIN_AUTH_MODE ?? "legacy"));
});

app.get("/admin", async (c) => {
  c.header("Cache-Control", "no-store");
  const actor = await adminActor(c);
  if (!actor) return c.redirect("/admin/login");
  try {
    const rows = await fetchPendingWorkshops(c.env);
    return c.html(adminQueuePage(rows, actor));
  } catch {
    return c.html(errorToast("Gagal memuat antrian."), 500);
  }
});

app.get("/admin/data", async (c) => {
  c.header("Cache-Control", "no-store");
  const actor = await adminActor(c);
  if (!actor) return c.redirect("/admin/login");
  const parsed = adminDataQuerySchema.safeParse(c.req.query());
  const q: z.infer<typeof adminDataQuerySchema> = parsed.success ? parsed.data : { limit: 100, offset: 0 };
  try {
    const rows = await d1.fetchAllWorkshopsD1(c.env, {
      search: q.search,
      verified: q.verified === "true" ? true : q.verified === "false" ? false : undefined,
      source: q.source,
      limit: q.limit,
      offset: q.offset,
    });
    return c.html(adminAllDataPage(await enrichAdminWorkshops(c.env, rows.map(d1.toWorkshop)), q, actor));
  } catch {
    return c.html(errorToast("Gagal memuat data."), 500);
  }
});

app.get("/admin/users", async (c) => {
  c.header("Cache-Control", "no-store");
  const actor = await adminActor(c);
  if (!actor) return c.redirect("/admin/login");
  const parsed = adminUsersQuerySchema.safeParse(c.req.query());
  const q = parsed.success ? parsed.data : {};
  try {
    const { users, total } = await fetchAdminUsersAccess(c.env, q.search);
    return c.html(adminUsersPage(users, total, q, actor));
  } catch {
    return c.html(errorToast("Gagal memuat pengguna."), 500);
  }
});

app.get("/admin/reviews", async (c) => {
  c.header("Cache-Control", "no-store");
  const actor = await adminActor(c);
  if (!actor) return c.redirect("/admin/login");
  const parsed = adminReviewsQuerySchema.safeParse(c.req.query());
  const q = parsed.success ? parsed.data : { limit: 200 };
  try {
    const reviews = await d1.fetchAllReviewsD1(c.env, { rating: q.rating, limit: q.limit });
    const { users } = await fetchAdminUsersAccess(c.env);
    const emails = new Map(users.map((u) => [u.id, u.email ?? ""]));
    return c.html(adminReviewsPage(reviews, emails, q, actor));
  } catch {
    return c.html(errorToast("Gagal memuat ulasan."), 500);
  }
});

// ---------- sitemap ----------
app.get("/my-submissions", async (c) => {
  c.header("Cache-Control", "no-store");
  const user = await getD1SessionUser(c);
  if (!user) return c.redirect("/login");
  try {
    const rows = await fetchOwnModeratedWorkshops(c.env, user.id);
    const actor = await adminActor(c);
    return c.html(ownSubmissionsPage(rows, { email: user.email, admin: !!actor, adminActor: actor ?? undefined }));
  } catch { return c.html(errorToast("Gagal memuat kiriman."), 502); }
});

app.get("/sitemap.xml", async (c) => {
  const urls = [
    { path: "/", priority: "1.0", changefreq: "daily" },
    { path: "/submit", priority: "0.8", changefreq: "monthly" },
    { path: "/login", priority: "0.3", changefreq: "monthly" },
    { path: "/register", priority: "0.3", changefreq: "monthly" },
  ];
  try {
    const rows = await d1.fetchVerifiedWorkshopsD1(c.env, {});
    for (const w of rows) urls.push({ path: `/workshops/${w.id}`, priority: "0.6", changefreq: "weekly" });
  } catch {
    // sitemap still works with static URLs if the DB read fails
  }
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map(
      (u) =>
        `  <url><loc>${SITE_URL}${u.path}</loc><changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`,
    ),
    "</urlset>",
  ].join("\n");
  c.header("Cache-Control", "public, max-age=3600, s-maxage=86400");
  return c.body(xml, 200, { "Content-Type": "application/xml" });
});

// ---------- public API ----------

/**
 * GET /api/workshops
 *
 * Public. Returns verified workshops within a bbox and/or matching a name/city search.
 * Reads tambal_ban with verified=eq.true only — never unverified rows.
 *
 * @query search - Optional name/city search (ilike).
 * @query minLat,maxLat,minLng,maxLng - Optional viewport bounds; all four required together.
 * @returns 200 - Workshop[] (bare array)
 * @returns 400 - { error } - Invalid bbox params
 * @returns 502 - { error } - Supabase failure
 * @sideeffect None (read-only)
 */
app.get("/api/workshops", async (c) => {
  const parsed = bboxSchema.safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: "Parameter tidak valid" }, 400);
  const { search, minLat, maxLat, minLng, maxLng } = parsed.data;
  const hasBbox = [minLat, maxLat, minLng, maxLng].every((v) => v !== undefined);
  try {
    const rows = await d1.fetchVerifiedWorkshopsD1(c.env, {
      search,
      bbox: hasBbox ? { minLat: minLat!, maxLat: maxLat!, minLng: minLng!, maxLng: maxLng! } : undefined,
    });
    c.header("Cache-Control", "public, max-age=60, s-maxage=300");
    return c.json(rows.map(d1.toWorkshop));
  } catch (e) {
    return c.json({ error: "Gagal memuat data" }, 502);
  }
});

/**
 * GET /api/geocode
 *
 * Public, rate-limited proxy to OpenStreetMap Nominatim (Indonesia-scoped, max 5 results).
 * Never call Nominatim directly from the client — this proxy sets the required User-Agent
 * and enforces the per-IP rate limit.
 *
 * @query q - Required, 3-200 chars.
 * @returns 200 - { lat, lon, display_name }[] (bare array)
 * @returns 400 - { error } - q missing/too short
 * @returns 429 - { error } - rate limit exceeded (10/60s/IP)
 * @returns 502 - { error } - Nominatim unreachable/erroring
 * @sideeffect None
 */
app.get("/api/geocode", async (c) => {
  const ip = clientIp(c.req.raw);
  if (!rateLimit(`geo:${ip}`, 10)) return c.json({ error: "Terlalu banyak permintaan" }, 429);
  const parsed = geocodeSchema.safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: "Parameter tidak valid" }, 400);
  const { q } = parsed.data;
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("countrycodes", "id");
  url.searchParams.set("limit", "5");
  url.searchParams.set("q", q);
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": c.env.NOMINATIM_USER_AGENT ?? "tambalban-web/0.1",
        Accept: "application/json",
      },
    });
    if (!res.ok) return c.json({ error: "Gagal geocode" }, 502);
    const data = (await res.json()) as Array<{ lat: string; lon: string; display_name?: string }>;
    c.header("Cache-Control", "public, max-age=300, s-maxage=600");
    return c.json(data.map((r) => ({ lat: Number(r.lat), lon: Number(r.lon), display_name: r.display_name ?? null })));
  } catch {
    return c.json({ error: "Gagal geocode" }, 502);
  }
});

// ---------- user auth ----------

/**
 * POST /api/auth/register
 *
 * Public. Creates a contributor account in D1 — same user store as the Android app's
 * bearer API (/api/v2/auth/register). Returns an HTML toast fragment, not JSON. No email
 * confirmation step (D1 has no email-sending infra, and the v2 API never had one either) —
 * always logs the new account in immediately, unlike the old Supabase Auth flow.
 *
 * @body { email, password } - loginSchema
 * @returns 200 - HTML toast; sets tb_access_token cookie + HX-Redirect: /submit
 * @returns 400 - HTML error toast - validation failure or email already registered
 * @sideeffect Inserts a row into D1 `users` (shared with the Android app)
 */
app.post("/api/auth/register", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.html(errorToast("Permintaan tidak valid"), 400);
  }
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return c.html(errorToast(parsed.error.issues[0]?.message ?? "Input tidak valid"), 400);
  const existing = await d1.findUserByEmail(c.env, parsed.data.email);
  if (existing) return c.html(errorToast("Email sudah terdaftar"), 400);
  const passwordHash = await d1.hashPassword(parsed.data.password);
  const user = await d1.createUser(c.env, parsed.data.email, passwordHash);
  const session = await d1.createSession(c.env, user.id);
  c.header("Set-Cookie", userTokenCookie(session.token, session.expiresAt, isSecure(c.req.url)));
  c.header("HX-Redirect", "/submit");
  return c.html(successToast("Akun dibuat. Selamat datang!"));
});

/**
 * POST /api/auth/login
 *
 * Public. Logs in an existing contributor against D1. HTML toast fragment. Historical
 * (Supabase-era) users have `password_hash IS NULL` — see lib/legacy-auth.ts for the
 * migrate-on-first-login fallback, same logic as /api/v2/auth/login.
 *
 * @body { email, password } - loginSchema
 * @returns 200 - HTML toast; sets tb_access_token cookie + HX-Redirect: /submit
 * @returns 400 - HTML error toast - bad credentials or validation failure
 * @sideeffect None beyond the cookie (may lazily backfill password_hash for a migrated user)
 */
app.post("/api/auth/login", async (c) => {
  if (!rateLimit(`login:${clientIp(c.req.raw)}`, 5)) return c.html(errorToast("Terlalu banyak percobaan."), 429);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.html(errorToast("Permintaan tidak valid"), 400);
  }
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return c.html(errorToast(parsed.error.issues[0]?.message ?? "Input tidak valid"), 400);
  try {
  const found = await d1.findUserByEmail(c.env, parsed.data.email);
  if (!found) return c.html(errorToast("Email/password salah"), 400);
  const access = await getUserAccess(c.env, found.id);
  if (!access || access.status !== "active") return c.html(errorToast("Email/password salah"), 400);

  if (found.password_hash === null) {
    const legacyOk = await verifyAgainstSupabaseAuth(c.env, parsed.data.email, parsed.data.password);
    if (!legacyOk) return c.html(errorToast("Email/password salah"), 400);
    const newHash = await d1.hashPassword(parsed.data.password);
    await d1.setPasswordHash(c.env, found.id, newHash);
  } else if (!(await d1.verifyPassword(parsed.data.password, found.password_hash))) {
    return c.html(errorToast("Email/password salah"), 400);
  }

  if (access.role === "admin") await markAdminLoginVerified(c.env, found.id);
  const session = await d1.createSession(c.env, found.id);
  c.header("Set-Cookie", userTokenCookie(session.token, session.expiresAt, isSecure(c.req.url)));
  c.header("HX-Redirect", access.role === "admin" ? "/admin" : "/submit");
  return c.html(successToast("Masuk berhasil."));
  } catch { return c.html(errorToast("Gagal masuk. Coba lagi nanti."), 502); }
});

/**
 * POST /api/auth/logout (and GET variant below for plain-link logout)
 *
 * Clears the contributor session, deleting it from D1's `sessions` table.
 *
 * @returns 200 - empty body, clears tb_access_token, HX-Redirect: /
 * @sideeffect DELETEs one row from D1 `sessions`
 */
app.post("/api/auth/logout", async (c) => {
  const token = getUserToken(c.req.header("Cookie"));
  if (token) await d1.deleteSession(c.env, token);
  c.header("Set-Cookie", clearUserTokenCookie());
  c.header("HX-Redirect", "/");
  return c.body(null);
});

app.get("/api/auth/logout", async (c) => {
  const token = getUserToken(c.req.header("Cookie"));
  if (token) await d1.deleteSession(c.env, token);
  c.header("Set-Cookie", clearUserTokenCookie());
  return c.redirect("/");
});

// ---------- image upload ----------

/**
 * POST /api/upload
 *
 * Contributor-only, rate-limited. Resizes an uploaded image (longest edge <=1600px, WebP)
 * and stores it in the `tambalban-workshops` R2 bucket. Returns the public URL for the
 * caller to attach as `image_url` on a subsequent POST /api/submissions — this route does
 * not itself associate the photo with any workshop.
 *
 * @body multipart/form-data - "file": image/jpeg|png|webp, max 5MB
 * @returns 200 - { url }
 * @returns 400 - { error } - bad content-type/format/size, or undecodable image
 * @returns 401 - { error } - no contributor session
 * @returns 429 - { error } - rate limit (10/60s/IP)
 * @returns 500 - { error } - R2 upload failed (message is opaque)
 * @sideeffect Writes a file to the `tambalban-workshops` R2 bucket
 */
app.post("/api/upload", async (c) => {
  const ip = clientIp(c.req.raw);
  if (!rateLimit(`upl:${ip}`, 10)) return c.json({ error: "Terlalu banyak permintaan" }, 429);
  const user = await getD1SessionUser(c);
  if (!user) return c.json({ error: "Harus masuk" }, 401);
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
    const url = await uploadWorkshopImage(c.env, resized, "image/webp", "webp");
    return c.json({ url });
  } catch {
    return c.json({ error: "Gagal mengunggah foto. Coba lagi nanti." }, 500);
  }
});

// ---------- submissions ----------

/**
 * POST /api/submissions
 *
 * Contributor-only, rate-limited. Inserts a workshop into tambal_ban with source='user',
 * verified=false — invisible to the public until an admin publishes it. `source`/`verified`/
 * `user_id` are always server-set from the session (lib/d1.ts's insertWorkshopD1), never
 * accepted from the client — D1 has no RLS trigger equivalent, so the Worker does this
 * directly instead of relying on a DB-side trigger like the old Postgres schema did.
 *
 * @body submissionSchema - name, lat/lon (Indonesia bounds), optional fields, 8 service booleans
 * @returns 200 - HTML toast; HX-Redirect: /?submitted=1
 * @returns 400 - HTML error toast - malformed JSON or Zod validation failure
 * @returns 401 - HTML error toast - no contributor session
 * @returns 429 - HTML error toast - rate limit (5/60s/IP)
 * @returns 502 - HTML error toast - insert failed (message is opaque)
 * @sideeffect Inserts one row into tambal_ban
 */
app.post("/api/submissions", async (c) => {
  const ip = clientIp(c.req.raw);
  if (!rateLimit(`sub:${ip}`, 5)) return c.html(errorToast("Terlalu banyak kiriman. Coba lagi nanti."), 429);
  const user = await getD1SessionUser(c);
  if (!user) return c.html(errorToast("Harus masuk dulu untuk menambah."), 401);

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.html(errorToast("Permintaan tidak valid"), 400);
  }
  const hp = body && typeof body === "object" ? (body as Record<string, unknown>).hp_company : "";
  if (typeof hp === "string" && hp.trim().length > 0) return c.html(errorToast("Permintaan tidak valid"), 400);
  const parsed = submissionSchema.safeParse(body);
  if (!parsed.success) return c.html(errorToast(parsed.error.issues[0]?.message ?? "Input tidak valid"), 400);

  try {
    await d1.insertWorkshopD1(c.env, user.id, parsed.data);
  } catch {
    return c.html(errorToast("Gagal menyimpan kiriman. Coba lagi nanti."), 502);
  }
  c.header("HX-Redirect", "/?submitted=1");
  return c.html(successToast("Kiriman diterima. Menunggu peninjauan admin."));
});

// ---------- admin auth + queue ----------

/**
 * POST /api/admin/login
 *
 * Public, rate-limited (brute-force guard checked before the password comparison).
 * Authenticates the shared ADMIN_PASSWORD and issues a signed HMAC session cookie.
 *
 * @body { password } - adminLoginSchema
 * @returns 200 - HTML toast; sets tb_admin_session cookie + HX-Redirect: /admin
 * @returns 400 - HTML error toast - validation failure
 * @returns 401 - HTML error toast "Password salah." - wrong password
 * @returns 429 - HTML error toast - rate limit (5/60s/IP)
 * @sideeffect None beyond the cookie
 */
app.post("/api/admin/login", async (c) => {
  if (c.env.ADMIN_AUTH_MODE === "roles") {
    const url = new URL(c.req.url);
    url.pathname = "/api/auth/login";
    return app.fetch(new Request(url, c.req.raw), c.env);
  }
  const ip = clientIp(c.req.raw);
  if (!rateLimit(`adm:${ip}`, 5)) return c.html(errorToast("Terlalu banyak percobaan."), 429);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.html(errorToast("Permintaan tidak valid"), 400);
  }
  const parsed = adminLoginSchema.safeParse(body);
  if (!parsed.success) return c.html(errorToast("Input tidak valid"), 400);
  const ok = await validateAdminPassword(parsed.data.password, c.env.ADMIN_PASSWORD);
  if (!ok) return c.html(errorToast("Password salah."), 401);
  const cookie = await setSessionCookie(c.env.ADMIN_SESSION_SECRET, isSecure(c.req.url));
  c.header("Set-Cookie", cookie);
  c.header("HX-Redirect", "/admin");
  return c.html(successToast("Masuk sebagai admin."));
});

/**
 * GET /api/admin/logout
 *
 * Clears the admin session cookie. No active session required to call.
 *
 * @returns 302 - redirect to /admin/login
 * @sideeffect None
 */
app.get("/api/admin/logout", async (c) => {
  const token = getUserToken(c.req.header("Cookie"));
  if (token) await d1.deleteSession(c.env, token);
  c.header("Set-Cookie", clearSessionCookie());
  c.header("Set-Cookie", clearUserTokenCookie(), { append: true });
  return c.redirect("/admin/login");
});

const adminGate = async (c: Context<{ Bindings: Env }>): Promise<boolean> =>
  !!(await adminActor(c));

/**
 * GET /api/admin/submissions
 *
 * Admin-only (isAdmin() is the real security boundary — the /admin page's redirect is
 * UX only). Lists unverified user submissions (source='user', verified=false) for the
 * review queue, oldest first. Uses the service-role key — the only role that can read
 * unverified rows.
 *
 * @returns 200 - UnverifiedSubmission[] (bare array)
 * @returns 401 - { error: "Unauthorized" }
 * @returns 502 - { error } - Supabase read failed
 * @sideeffect None
 */
app.get("/api/admin/submissions", async (c) => {
  if (!(await adminGate(c))) return c.json({ error: "Unauthorized" }, 401);
  try {
    return c.json(await fetchPendingWorkshops(c.env));
  } catch {
    return c.json({ error: "Gagal memuat" }, 502);
  }
});

/**
 * GET /api/admin/workshops
 *
 * Admin-only. Filtered/paginated list of ALL tambal_ban rows (verified and unverified) —
 * the only route that can list unverified rows outside the queue endpoint above.
 *
 * @query search,verified,source,limit,offset - adminDataQuerySchema
 * @returns 200 - HTML list fragment (#data-list HTMX swap target), not JSON
 * @returns 400 - { error } - invalid query params
 * @returns 401 - { error: "Unauthorized" }
 * @returns 502 - { error } - Supabase read failed
 * @sideeffect None
 */
app.get("/api/admin/workshops", async (c) => {
  const actor = await adminActor(c);
  if (!actor) return c.json({ error: "Unauthorized" }, 401);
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
    return c.html(adminDataList(await enrichAdminWorkshops(c.env, rows.map(d1.toWorkshop)), actor));
  } catch {
    return c.json({ error: "Gagal memuat" }, 502);
  }
});

/**
 * POST /api/admin/submissions/:id/publish
 *
 * Admin-only audited approval. The moderation helper atomically enforces the terminal
 * decision, stamps public visibility, and attributes the actual admin actor. Repeated
 * approval is idempotent; a rejected workshop returns a controlled conflict.
 *
 * @param id - path param, must be a UUID (rejected with 400 before any DB call otherwise)
 * @returns 200 - HTML toast (delivered out-of-band to #toast)
 * @returns 400 - { error: "Invalid ID" }
 * @returns 401 - { error: "Unauthorized" }
 * @returns 502 - HTML error toast - update failed
 * @sideeffect Audited moderation decision and conditional public visibility update
 */
app.post("/api/admin/submissions/:id/publish", async (c) => {
  const actor = await adminActor(c);
  if (!actor) return c.json({ error: "Unauthorized" }, 401);
  const id = c.req.param("id");
  if (!UUID_RE.test(id)) return c.json({ error: "Invalid ID" }, 400);
  try {
    const result = await decideWorkshop(c.env, actor, id, "approved");
    if (!result.ok) return c.html(errorToast(result.error), result.status);
    // Button uses hx-swap="none" — both the row's removal and the toast ride
    // out-of-band, so a failed request below never touches the row at all.
    return c.html(
      `<div id="wksp-${id}" hx-swap-oob="delete"></div>` +
      `<div id="toast" hx-swap-oob="innerHTML">${successToast("Diterbitkan.")}</div>`,
    );
  } catch {
    return c.html(`<div id="toast" hx-swap-oob="innerHTML">${errorToast("Gagal menerbitkan.")}</div>`, 502);
  }
});

/**
 * POST /api/admin/submissions/:id/remove
 *
 * Admin-only compatibility endpoint. Permanent deletion is deliberately disabled;
 * rejection must preserve the row, reason, decision guard, and audit history.
 *
 * @param id - path param, must be a UUID (rejected with 400 before any DB call otherwise)
 * @returns 200 - empty body
 * @returns 400 - { error: "Invalid ID" }
 * @returns 401 - { error: "Unauthorized" }
 * @returns 502 - HTML error toast - delete failed
 * @returns 409 - deletion disabled; use account-admin rejection instead
 * @sideeffect None
 */
app.post("/api/admin/submissions/:id/remove", async (c) => {
  if (!(await adminGate(c))) return c.json({ error: "Unauthorized" }, 401);
  const id = c.req.param("id");
  if (!UUID_RE.test(id)) return c.json({ error: "Invalid ID" }, 400);
  return c.json({ error: "Penghapusan dinonaktifkan. Gunakan penolakan dengan alasan." }, 409);
});

// ---------- bulk admin ----------

/**
 * POST /api/admin/bulk/publish
 *
 * Admin-only. Publishes multiple rows in one call (the queue's "select all" action).
 * Non-UUID entries in `ids` are silently dropped, not rejected as a whole-request error.
 *
 * @body { ids: string[] }
 * @returns 200 - HTML toast, e.g. "3 kiriman diterbitkan."
 * @returns 400 - { error: "No IDs" } - list empty or every entry invalid
 * @returns 401 - { error: "Unauthorized" }
 * @returns 502 - HTML error toast - update failed
 * @sideeffect PATCHes tambal_ban.verified=true, verified_at=now() on the given rows
 */
app.post("/api/admin/bulk/publish", async (c) => {
  const actor = await adminActor(c);
  if (!actor) return c.json({ error: "Unauthorized" }, 401);
  let body: unknown;
  try { body = await c.req.json(); } catch { return c.json({ error: "Invalid" }, 400); }
  const rawIds = body && typeof body === "object" ? (body as Record<string, unknown>).ids : undefined;
  const ids = [...new Set(Array.isArray(rawIds) ? rawIds.filter((x): x is string => typeof x === "string" && UUID_RE.test(x)) : [])];
  if (!ids.length) return c.json({ error: "No IDs" }, 400);
  let published = 0;
  for (const id of ids) {
    try {
      if ((await decideWorkshop(c.env, actor, id, "approved")).ok) published++;
    } catch { /* Count only acknowledged decisions, never attempted IDs. */ }
  }
  const failed = ids.length - published;
  return c.html(failed ? errorToast(`${published} kiriman diterbitkan; ${failed} gagal.`) : successToast(`${published} kiriman diterbitkan.`), failed ? 409 : 200);
});

/**
 * POST /api/admin/bulk/remove
 *
 * Admin-only. Same contract as bulk publish, but deletes the given rows.
 *
 * @body { ids: string[] }
 * @returns 200 - HTML toast, e.g. "3 kiriman dihapus."
 * @returns 400 - { error: "No IDs" }
 * @returns 401 - { error: "Unauthorized" }
 * @returns 502 - HTML error toast - delete failed
 * @sideeffect DELETEs the given rows from tambal_ban
 */
app.post("/api/admin/bulk/remove", async (c) => {
  if (!(await adminGate(c))) return c.json({ error: "Unauthorized" }, 401);
  let body: unknown;
  try { body = await c.req.json(); } catch { return c.json({ error: "Invalid" }, 400); }
  const rawIds = body && typeof body === "object" ? (body as Record<string, unknown>).ids : undefined;
  const ids = Array.isArray(rawIds) ? rawIds.filter((x): x is string => typeof x === "string" && UUID_RE.test(x)) : [];
  if (!ids.length) return c.json({ error: "No IDs" }, 400);
  return c.json({ error: "Penghapusan dinonaktifkan. Gunakan penolakan dengan alasan." }, 409);
});

app.post("/api/admin/submissions/:id/reject", async (c) => {
  const actor = await adminActor(c);
  if (!actor) return c.json({ error: "Unauthorized" }, 401);
  if (actor.kind !== "user") return c.json({ error: "Masuk dengan akun admin diperlukan." }, 403);
  const id = c.req.param("id");
  if (!UUID_RE.test(id)) return c.json({ error: "Invalid ID" }, 400);
  let body: unknown;
  try { body = await c.req.json(); } catch { return c.json({ error: "Invalid" }, 400); }
  const parsed = rejectSubmissionSchema.safeParse(body);
  if (!parsed.success) return c.html(errorToast("Alasan wajib diisi (maksimal 500 karakter)."), 400);
  try {
    const result = await decideWorkshop(c.env, actor, id, "rejected", parsed.data.reason);
    if (!result.ok) return c.html(errorToast(result.error), result.status);
    return c.html(`<div id="wksp-${id}" hx-swap-oob="delete"></div><div id="toast" hx-swap-oob="innerHTML">${successToast("Kiriman ditolak.")}</div>`);
  } catch { return c.html(errorToast("Gagal menolak kiriman."), 502); }
});

app.post("/api/admin/users/:id/status", async (c) => {
  const actor = await adminActor(c);
  if (!actor) return c.json({ error: "Unauthorized" }, 401);
  if (actor.kind !== "user") return c.json({ error: "Masuk dengan akun admin diperlukan." }, 403);
  const id = c.req.param("id");
  if (!UUID_RE.test(id)) return c.json({ error: "Invalid ID" }, 400);
  let body: unknown;
  try { body = await c.req.json(); } catch { return c.json({ error: "Invalid" }, 400); }
  const parsed = adminUserStatusSchema.safeParse(body);
  if (!parsed.success) return c.html(errorToast("Status tidak valid."), 400);
  try {
    const result = await setUserStatus(c.env, actor.userId, id, parsed.data.status);
    if (!result.ok) return c.html(errorToast(result.error), result.status);
    c.header("HX-Refresh", "true");
    return c.html(successToast("Status pengguna diperbarui."));
  } catch { return c.html(errorToast("Gagal memperbarui status."), 502); }
});
