import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import type { Env } from "./lib/env";
import * as d1 from "./lib/d1";
import * as audit from "./lib/audit";
import * as auth from "./lib/auth";
import { hasColumn } from "./lib/columns";
import * as workshops from "./lib/workshops";
import { uploadWorkshopImage } from "./lib/r2";
import { getUserToken, userTokenCookie, clearUserTokenCookie } from "./lib/user-auth";
import { setSessionCookie, clearSessionCookie, validateAdminPassword, requireAdmin, adminAccount, sharedPasswordOn } from "./lib/admin-auth";
import * as moderation from "./lib/moderation";
import * as quality from "./lib/quality";
import * as changes from "./lib/changes";
import { submitChange, twinsOf } from "./lib/submit-change";
import { rateLimit, clientIp } from "./lib/rate-limit";
import { readResetToken, resetEnabled, sendResetMail } from "./lib/password-reset";
import { EDGE_CACHE, areaAt, nominatimHeaders, takeTurn } from "./lib/nominatim";
import { securityHeaders } from "./lib/security";
import {
  webSubmissionSchema,
  changeSchema, locationChangeSchema, reportSchema,
  loginSchema,
  geocodeSchema,
  pointSchema,
  adminLoginSchema,
  bboxSchema,
  adminDataViewSchema,
  adminEditSchema,
  adminUsersQuerySchema,
  adminReviewsQuerySchema,
  isInsideIndonesia,
} from "./lib/validation";
import {
  homePage,
  workshopDetailPage,
  closedWorkshopPage, changePage, pinChangePage, closedReportPage, duplicateReportPage,
  loginPage,
  registerPage,
  forgotPasswordPage,
  resetPasswordPage,
  submitPage,
  daftarPage,
  daftarResults,
  type ListResult,
  profilPage,
  offlinePage,
  adminLoginPage,
  adminUsersPage,
  adminReviewsPage,
} from "./views/pages";
import { serviceWorkerSource } from "./views/service-worker";
import { BUILD_ID } from "./lib/version";
import { adminQueuePage, adminHistoryPage, adminQualityPage, adminEditPage, adminAllDataPage, adminDataList, dataPager, DATA_PAGE } from "./views/admin";
import { errorToast, successToast } from "./views/layout";
import { resizeUploadImage } from "./lib/image";
import { SITE_URL } from "./lib/site";

export const app = new Hono<{ Bindings: Env }>();

app.use("*", securityHeaders);

const isSecure = (url: string): boolean => url.startsWith("https://");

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
}

/** D1 session tokens are opaque — resolving one to a user always means a DB lookup, unlike
 * the Supabase JWT this replaced (which decoded client-side with no DB round trip). */
async function getD1SessionUser(c: Context<{ Bindings: Env }>): Promise<d1.UserRow | null> {
  const token = getUserToken(c.req.header("Cookie"));
  if (!token) return null;
  return d1.getSessionUser(c.env, token);
}

/** Read both cookies once so every page can render a consistent header. */
async function getSession(c: Context<{ Bindings: Env }>): Promise<SessionState> {
  const [user, admin] = await Promise.all([
    getD1SessionUser(c),
    requireAdmin(c),
  ]);
  return { email: user?.email ?? null, admin: !!admin };
}

const adsOn = (env: Env) => env.ADS_ENABLED === "1";

app.get("/", async (c) => {
  const s = await getSession(c);
  return c.html(homePage({ email: s.email, admin: s.admin }, adsOn(c.env)));
});

app.get("/workshops/:id", async (c) => {
  const s = await getSession(c);
  const id = moderation.parseId(c.req.param("id"));
  if (!id) return c.html(workshopDetailPage(null, s), 404);
  try {
    const w = await d1.fetchWorkshopByIdD1(c.env, id);
    if (w) return c.html(workshopDetailPage(d1.toWorkshop(w), s, adsOn(c.env)));
    const closed = await workshops.closedById(c.env, id);
    if (!closed) return c.html(workshopDetailPage(null, s), 404);
    const nearby = await workshops.search(c.env, { near: [closed.lat, closed.lon], limit: 3 }).catch(() => null);
    return c.html(closedWorkshopPage(closed.name, nearby?.workshops ?? [], s), 410);
  } catch {
    return c.html(workshopDetailPage(null, s), 502);
  }
});

app.get("/workshops/:id/usul/lokasi", async (c) => {
  const id = moderation.parseId(c.req.param("id"));
  const [user, admin] = await Promise.all([getD1SessionUser(c), requireAdmin(c)]);
  const session = { email: user?.email ?? null, admin: !!admin };
  if (!id) return c.html(workshopDetailPage(null, session), 404);
  if (!user) return c.redirect(`/login?next=/workshops/${id}/usul/lokasi`);
  try {
    const row = await d1.fetchWorkshopByIdD1(c.env, id);
    if (!row) return c.html(workshopDetailPage(null, session), 404);
    return c.html(pinChangePage(d1.toWorkshop(row), await changes.pendingLocation(c.env, user.id, id), session));
  } catch {
    return c.html(workshopDetailPage(null, session), 502);
  }
});

app.get("/workshops/:id/usul/:report{tutup|ganda}", async (c) => {
  const id = moderation.parseId(c.req.param("id") ?? "");
  const [user, admin] = await Promise.all([getD1SessionUser(c), requireAdmin(c)]);
  const session = { email: user?.email ?? null, admin: !!admin };
  if (!id) return c.html(workshopDetailPage(null, session), 404);
  const report = c.req.param("report");
  if (!user) return c.redirect(`/login?next=/workshops/${id}/usul/${report}`);
  try {
    const row = await d1.fetchWorkshopByIdD1(c.env, id);
    if (!row) return c.html(workshopDetailPage(null, session), 404);
    const w = d1.toWorkshop(row);
    if (report === "tutup") return c.html(closedReportPage(w, await changes.pendingReport(c.env, user.id, id, "closed"), session));
    const [pending, twins] = await Promise.all([changes.pendingReport(c.env, user.id, id, "duplicate"), twinsOf(c.env, row)]);
    return c.html(duplicateReportPage(w, twins, pending, session));
  } catch {
    return c.html(workshopDetailPage(null, session), 502);
  }
});

app.get("/workshops/:id/usul", async (c) => {
  const id = moderation.parseId(c.req.param("id"));
  const [user, admin] = await Promise.all([getD1SessionUser(c), requireAdmin(c)]);
  const session = { email: user?.email ?? null, admin: !!admin };
  if (!id) return c.html(workshopDetailPage(null, session), 404);
  if (!user) return c.redirect(`/login?next=/workshops/${id}/usul`);
  try {
    const row = await d1.fetchWorkshopByIdD1(c.env, id);
    if (!row) return c.html(workshopDetailPage(null, session), 404);
    return c.html(changePage(d1.toWorkshop(row), await changes.pendingChange(c.env, user.id, id), session));
  } catch {
    return c.html(workshopDetailPage(null, session), 502);
  }
});

/** Sign-in can return to Profil or a suggestion form; any other value lands on the add form, so there is no open redirect. */
const NEXT_PATH = /^\/(profil|admin|workshops\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\/usul(\/(lokasi|tutup|ganda))?)$/i;
const asNext = (next: unknown) => (typeof next === "string" && NEXT_PATH.test(next) ? next : undefined);
const returnTo = (next: unknown) => asNext(next) ?? "/submit";

app.get("/login", async (c) => {
  const s = await getSession(c);
  if (s.email) return c.redirect(returnTo(c.req.query("next")));
  const flash = c.req.query("registered") === "1" ? successToast("Akun dibuat. Cek email untuk konfirmasi, lalu masuk.")
    : c.req.query("reset") === "1" ? successToast("Password diganti. Masuk dengan password barumu.") : "";
  return c.html(loginPage(flash, { email: null, admin: s.admin }, asNext(c.req.query("next")), resetEnabled(c.env)));
});

app.get("/lupa-password", async (c) => {
  if (!resetEnabled(c.env)) return c.notFound();
  const s = await getSession(c);
  return c.html(forgotPasswordPage({ email: s.email, admin: s.admin }));
});

app.get("/reset-password", async (c) => {
  const s = await getSession(c);
  const token = c.req.query("token") ?? "";
  return c.html(resetPasswordPage((await readResetToken(c.env, token)) ? token : null, { email: s.email, admin: s.admin }));
});

app.get("/register", async (c) => {
  const s = await getSession(c);
  if (s.email) return c.redirect(returnTo(c.req.query("next")));
  return c.html(registerPage(undefined, { email: null, admin: s.admin }, asNext(c.req.query("next"))));
});

/** `dekat` is "lat,lon", already rounded by ui.js to about 100 m (spec 7): round again, ignore anything else. */
function nearParam(value: string | undefined): [number, number] | undefined {
  const [lat = NaN, lon = NaN] = (value ?? "").split(",").map(Number);
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return isInsideIndonesia(lat, lon) ? [round(lat), round(lon)] : undefined;
}

function listQuery(c: Context<{ Bindings: Env }>): d1.ListFilter {
  const filters = (c.req.query("saring") ?? "").split(",");
  return {
    q: (c.req.query("q") ?? "").trim().slice(0, 100),
    phone: filters.includes("telepon"),
    hours: filters.includes("jam"),
    near: nearParam(c.req.query("dekat")),
  };
}

/** Never the whole table: nothing is read until there is a word, a point or a filter. */
async function loadList(env: Env, list: d1.ListFilter): Promise<ListResult> {
  if (!list.q && !list.near && !list.phone && !list.hours) return null;
  try {
    const rows = await d1.listPublishedD1(env, list, 50);
    return { rows: rows.slice(0, 50).map(d1.toWorkshop), more: rows.length > 50 };
  } catch {
    return "failed";
  }
}

app.get("/daftar", async (c) => {
  const s = await getSession(c);
  const list = listQuery(c);
  const result = await loadList(c.env, list);
  return c.html(daftarPage(list, result, { email: s.email, admin: s.admin }, adsOn(c.env)), result === "failed" ? 502 : 200);
});

// The rows alone, for ui.js: typing, filters and location neither reload /daftar nor change its address.
app.get("/daftar/hasil", async (c) => {
  const list = listQuery(c);
  const result = await loadList(c.env, list);
  c.header("Cache-Control", "no-store"); // the address carries the rounded position
  return c.html(daftarResults(list, result, adsOn(c.env)), result === "failed" ? 502 : 200);
});

app.get("/profil", async (c) => {
  const user = await getD1SessionUser(c);
  if (!user) return c.redirect("/login?next=/profil");
  // The id comes from the session only. A failed read shows on the page instead of taking the menu down with it.
  const [submissions, suggestions] = await Promise.all([
    d1.fetchOwnSubmissionsD1(c.env, user.id).catch(() => null),
    changes.ownChanges(c.env, user.id).catch(() => null),
  ]);
  return c.html(profilPage(user, !!(await requireAdmin(c)), submissions, c.req.query("submitted") === "1", suggestions, c.req.query("usulan") === "1"));
});

// ---------- installable web app ----------

app.get("/sw.js", (c) => c.body(serviceWorkerSource(BUILD_ID), 200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache" }));

app.get("/offline", (c) => c.html(offlinePage()));

app.get("/submit", async (c) => {
  const s = await getSession(c);
  return c.html(submitPage(s.email, s.admin, undefined, c.req.query("name")?.slice(0, 100))); // "Tambah bengkel ini" from the map search
});

app.get("/admin/login", async (c) => {
  const s = await getSession(c);
  if (s.admin) return c.redirect("/admin");
  const error = s.email ? "Akun ini bukan admin." : undefined;
  return c.html(adminLoginPage(error, sharedPasswordOn(c.env)));
});

app.get("/admin", async (c) => {
  if (!(await requireAdmin(c))) return c.redirect("/admin/login");
  try {
    // A failed read of suggestions (say, before its migration) must not take the submissions down with it.
    const [items, suggestions] = await Promise.all([moderation.reviewQueue(c.env), changes.pendingChanges(c.env).catch(() => null)]);
    const senders = [...items, ...(suggestions ?? [])].flatMap((one) => (one.sender_email ? [one.sender_email] : []));
    // The record is a help, not a condition for reviewing.
    const records = await quality.trackRecords(c.env, senders).catch(() => undefined);
    return c.html(adminQueuePage(items, { records, kind: c.req.query("jenis"), canReject: await hasColumn(c.env, "tambal_ban", "status"), id: c.req.query("id"), selecting: c.req.query("pilih") === "1", done: c.req.query("done"), suggestions }));
  } catch {
    return c.html(errorToast("Gagal memuat antrian."), 500);
  }
});

app.get("/admin/kualitas", async (c) => {
  if (!(await requireAdmin(c))) return c.redirect("/admin/login");
  try {
    return c.html(adminQualityPage(await quality.quality(c.env), c.req.query("done"), c.req.query("id")));
  } catch {
    return c.html(errorToast("Gagal memuat data."), 500);
  }
});

app.get("/admin/riwayat", async (c) => {
  if (!(await requireAdmin(c))) return c.redirect("/admin/login");
  try {
    return c.html(adminHistoryPage(await audit.history(c.env), c.req.query("done"), c.req.query("id")));
  } catch {
    return c.html(errorToast("Gagal memuat riwayat."), 500);
  }
});

app.get("/admin/workshops/:id/edit", async (c) => {
  if (!(await requireAdmin(c))) return c.redirect("/admin/login");
  const id = moderation.parseId(c.req.param("id"));
  if (!id) return c.notFound();
  try {
    const item = await moderation.reviewItem(c.env, id);
    if (!item) return c.notFound();
    const queue = item.source === "user" && !item.verified ? await moderation.reviewQueue(c.env) : [];
    return c.html(adminEditPage(item, queue, new Date(), await hasColumn(c.env, "tambal_ban", "status")));
  } catch {
    return c.html(errorToast("Gagal memuat data."), 500);
  }
});

app.get("/admin/data", async (c) => {
  if (!(await requireAdmin(c))) return c.redirect("/admin/login");
  const parsed = adminDataViewSchema.safeParse(c.req.query());
  const q: z.infer<typeof adminDataViewSchema> = parsed.success ? parsed.data : { limit: 100, offset: 0 };
  try {
    const rows = await moderation.listAllWorkshops(c.env, { ...q, limit: DATA_PAGE + 1 });
    // The counts are a help: the list opens without them.
    const counts = await quality.filterCounts(c.env).catch(() => undefined);
    const id = moderation.parseId(c.req.query("id") ?? "");
    const shown = id ?? rows[0]?.id; // the spare row is never the first
    const selected = shown ? await moderation.reviewItem(c.env, shown).catch(() => null) : null;
    return c.html(adminAllDataPage(rows, { ...q, id: id ?? undefined }, c.req.query("done"), counts, selected));
  } catch {
    return c.html(errorToast("Gagal memuat data."), 500);
  }
});

app.get("/admin/users", async (c) => {
  if (!(await requireAdmin(c))) return c.redirect("/admin/login");
  const parsed = adminUsersQuerySchema.safeParse(c.req.query());
  const q = parsed.success ? parsed.data : {};
  try {
    const { users, total } = await d1.fetchUsersD1(c.env, { search: q.search });
    return c.html(adminUsersPage(users, total, q));
  } catch {
    return c.html(errorToast("Gagal memuat pengguna."), 500);
  }
});

app.get("/admin/reviews", async (c) => {
  if (!(await requireAdmin(c))) return c.redirect("/admin/login");
  const parsed = adminReviewsQuerySchema.safeParse(c.req.query());
  const q = parsed.success ? parsed.data : { limit: 200 };
  try {
    const reviews = await d1.fetchAllReviewsD1(c.env, { rating: q.rating, limit: q.limit });
    const { users } = await d1.fetchUsersD1(c.env);
    const emails = new Map(users.map((u) => [u.id, u.email ?? ""]));
    return c.html(adminReviewsPage(reviews, emails, q));
  } catch {
    return c.html(errorToast("Gagal memuat ulasan."), 500);
  }
});

// ---------- sitemap ----------

app.get("/sitemap.xml", async (c) => {
  const urls = [
    { path: "/", priority: "1.0", changefreq: "daily" },
    { path: "/daftar", priority: "0.7", changefreq: "daily" },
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
  try {
    const found = await workshops.search(c.env, parsed.data);
    c.header("Cache-Control", "public, max-age=60, s-maxage=300");
    if (found.truncated) c.header("X-Truncated", "true");
    return c.json(found.workshops);
  } catch {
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
    if (!(await takeTurn(c.env, 4000))) return c.json({ error: "Terlalu banyak permintaan" }, 429);
    const res = await fetch(url, { headers: nominatimHeaders(c.env), cf: EDGE_CACHE });
    if (!res.ok) return c.json({ error: "Gagal geocode" }, 502);
    const data = (await res.json()) as Array<{ lat: string; lon: string; display_name?: string }>;
    c.header("Cache-Control", "public, max-age=300, s-maxage=600");
    return c.json(data.map((r) => ({ lat: Number(r.lat), lon: Number(r.lon), display_name: r.display_name ?? null })));
  } catch {
    return c.json({ error: "Gagal geocode" }, 502);
  }
});

/**
 * GET /api/geocode/reverse
 *
 * Signed-in contributors only: the area under the pin on the add form (spec F4). The point is rounded
 * to about 100 m before it leaves for Nominatim (spec 7), and the answer is cached for that spot.
 *
 * @query lat,lon - Required, inside Indonesia.
 * @returns 200 - { label, city, district, province }, each a string or null
 * @returns 400 - { error } - point missing or outside Indonesia
 * @returns 401 - { error } - no contributor session
 * @returns 429 - { error } - rate limit (20/60s/IP)
 * @returns 502 - { error } - Nominatim unreachable/erroring
 * @sideeffect None
 */
app.get("/api/geocode/reverse", async (c) => {
  if (!rateLimit(`rev:${clientIp(c.req.raw)}`, 20)) return c.json({ error: "Terlalu banyak permintaan" }, 429);
  if (!(await getD1SessionUser(c))) return c.json({ error: "Harus masuk dulu" }, 401);
  const parsed = pointSchema.safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: "Parameter tidak valid" }, 400);
  try {
    const area = await areaAt(c.env, parsed.data.lat, parsed.data.lon, 4000);
    if (!area) return c.json({ error: "Terlalu banyak permintaan" }, 429);
    c.header("Cache-Control", "private, max-age=3600");
    return c.json(area);
  } catch {
    return c.json({ error: "Gagal mencari wilayah" }, 502);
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
 * @returns 200 - HTML toast; sets tb_access_token cookie + HX-Redirect: /submit, or /profil when the body says `next: "/profil"`
 * @returns 400 - HTML error toast - validation failure or email already registered
 * @returns 429 - HTML error toast - more than 5 tries in a minute from one address
 * @sideeffect Inserts a row into D1 `users` (shared with the Android app)
 */
app.post("/api/auth/register", async (c) => {
  if (!rateLimit(`reg:${clientIp(c.req.raw)}`, 5)) return c.html(errorToast("Terlalu banyak percobaan. Coba lagi sebentar."), 429);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.html(errorToast("Permintaan tidak valid"), 400);
  }
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return c.html(errorToast(parsed.error.issues[0]?.message ?? "Input tidak valid"), 400);
  const made = await auth.register(c.env, parsed.data.email, parsed.data.password);
  if (!made) return c.html(errorToast("Email sudah terdaftar"), 400);
  const { session } = made;
  c.header("Set-Cookie", userTokenCookie(session.token, session.expiresAt, isSecure(c.req.url)));
  c.header("HX-Redirect", returnTo((body as { next?: unknown }).next));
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
 * @returns 200 - HTML toast; sets tb_access_token cookie + HX-Redirect: /submit, or /profil when the body says `next: "/profil"`
 * @returns 400 - HTML error toast - bad credentials or validation failure
 * @returns 429 - HTML error toast - more than 5 tries in a minute from one address
 * @sideeffect None beyond the cookie (may lazily backfill password_hash for a migrated user)
 */
app.post("/api/auth/login", async (c) => {
  // The same limit as the Android API, before any password is checked (here or at Supabase).
  if (!rateLimit(`login:${clientIp(c.req.raw)}`, 5)) return c.html(errorToast("Terlalu banyak percobaan. Coba lagi sebentar."), 429);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.html(errorToast("Permintaan tidak valid"), 400);
  }
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return c.html(errorToast(parsed.error.issues[0]?.message ?? "Input tidak valid"), 400);
  const found = await auth.login(c.env, parsed.data.email, parsed.data.password);
  if (!found) return c.html(errorToast("Email/password salah"), 400);
  const { session } = found;
  c.header("Set-Cookie", userTokenCookie(session.token, session.expiresAt, isSecure(c.req.url)));
  c.header("HX-Redirect", returnTo((body as { next?: unknown }).next));
  return c.html(successToast("Masuk berhasil."));
});

/**
 * POST /api/auth/forgot
 *
 * Public, 5/min per IP. Mails a password-reset link. The answer is the same, and comes as fast,
 * whether or not the address has an account; one mail a minute per address.
 *
 * @body { email }
 * @returns 200 - HTML toast
 * @returns 404 - mail is not set up (no GMAIL_USER / GMAIL_APP_PASSWORD)
 * @sideeffect Sends one mail through Gmail SMTP when the account exists
 */
app.post("/api/auth/forgot", async (c) => {
  if (!resetEnabled(c.env)) return c.notFound();
  if (!rateLimit(`forgot:${clientIp(c.req.raw)}`, 5)) return c.html(errorToast("Terlalu banyak percobaan. Coba lagi sebentar."), 429);
  const body = await c.req.json().catch(() => null);
  const parsed = loginSchema.pick({ email: true }).safeParse(body);
  if (!parsed.success) return c.html(errorToast(parsed.error.issues[0]?.message ?? "Email tidak valid"), 400);
  const { email } = parsed.data;
  if (rateLimit(`forgot-mail:${email.toLowerCase()}`, 1)) {
    c.executionCtx.waitUntil(sendResetMail(c.env, email).catch((e) => console.error("reset mail failed", e)));
  }
  return c.html(successToast("Kalau email itu terdaftar, link untuk membuat password baru sudah kami kirim. Cek juga folder spam."));
});

/**
 * POST /api/auth/reset
 *
 * Public, 10/min per IP. Sets a new password with the link's token and ends every session.
 *
 * @body { token, password }
 * @returns 200 - HTML toast + HX-Redirect: /login?reset=1
 * @returns 400 - HTML error toast - short password, or a link that is old, changed or used
 * @sideeffect UPDATEs `users.password_hash`, DELETEs the account's `sessions`
 */
app.post("/api/auth/reset", async (c) => {
  if (!rateLimit(`reset:${clientIp(c.req.raw)}`, 10)) return c.html(errorToast("Terlalu banyak percobaan. Coba lagi sebentar."), 429);
  const body = (await c.req.json().catch(() => null)) as { token?: unknown; password?: unknown } | null;
  const password = loginSchema.shape.password.safeParse(body?.password);
  if (!password.success) return c.html(errorToast(password.error.issues[0]?.message ?? "Password tidak valid"), 400);
  const userId = typeof body?.token === "string" ? await readResetToken(c.env, body.token) : null;
  if (!userId) return c.html(errorToast("Link sudah tidak berlaku. Minta link baru."), 400);
  await d1.setPasswordHash(c.env, userId, await d1.hashPassword(password.data));
  await d1.deleteUserSessions(c.env, userId);
  c.header("HX-Redirect", "/login?reset=1");
  return c.html(successToast("Password diganti."));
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
 * @body webSubmissionSchema - name, lat/lon (Indonesia bounds), optional fields, 8 service booleans, phone_is_whatsapp
 * @returns 200 - HTML toast; HX-Redirect: /profil?submitted=1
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
  const parsed = webSubmissionSchema.safeParse(body);
  if (!parsed.success) return c.html(errorToast(parsed.error.issues[0]?.message ?? "Input tidak valid"), 400);

  // Ticked: the phone is the WhatsApp number. Otherwise `whatsapp` stays as sent.
  const { phone_is_whatsapp, ...data } = parsed.data;
  // Sent before the pin's area was found, or that lookup failed: look it up here, or leave it empty (F4).
  if (!data.city || !data.province) {
    const area = await areaAt(c.env, data.lat, data.lon, 3000).catch(() => null);
    data.city ||= area?.city ?? undefined;
    data.district ||= area?.district ?? undefined;
    data.province ||= area?.province ?? undefined;
  }
  try {
    await d1.insertWorkshopD1(c.env, user.id, { ...data, whatsapp: phone_is_whatsapp ? data.phone : data.whatsapp });
  } catch {
    return c.html(errorToast("Gagal menyimpan kiriman. Coba lagi nanti."), 502);
  }
  c.header("HX-Redirect", "/profil?submitted=1");
  return c.html(successToast("Kiriman diterima. Menunggu peninjauan admin."));
});

// ---------- change requests (F5) ----------

/**
 * POST /api/workshops/:id/changes
 *
 * Signed-in contributors, 5 a minute per address. Keeps only what differs from the published workshop and
 * waits for an admin; a second request for the same workshop replaces the first.
 *
 * @body changeSchema - the add form's fields without the pin, plus note; or, with `kind: "location"`,
 *   locationChangeSchema - { lat, lon, note? }; or reportSchema - { kind: "closed", state, note? },
 *   { kind: "duplicate", other_id, note? } (other_id published and within 200 m)
 * @returns 200 - HTML toast + HX-Redirect: /profil?usulan=1
 * @returns 400 - HTML error toast - invalid input, a photo this site did not store, or nothing changed
 * @returns 401 - HTML error toast - not signed in
 * @returns 404 - HTML error toast - no such published workshop
 * @returns 429 - HTML error toast - rate limit
 * @returns 502 - HTML error toast - storage failed
 * @sideeffect Inserts one change_requests row (replacing the sender's open one of that kind)
 */
app.post("/api/workshops/:id/changes", async (c) => {
  if (!rateLimit(`chg:${clientIp(c.req.raw)}`, 5)) return c.html(errorToast("Terlalu banyak usulan. Coba lagi sebentar."), 429);
  const user = await getD1SessionUser(c);
  if (!user) return c.html(errorToast("Harus masuk dulu untuk mengusulkan perubahan."), 401);
  const id = moderation.parseId(c.req.param("id"));
  try {
    const sent = await submitChange(c.env, user.id, id, await c.req.json().catch(() => null));
    if (!sent.ok) return c.html(errorToast(sent.error), sent.status);
  } catch {
    return c.html(errorToast("Gagal menyimpan usulan. Coba lagi nanti."), 502);
  }
  c.header("HX-Redirect", "/profil?usulan=1");
  return c.html(successToast("Usulan diterima. Menunggu peninjauan admin."));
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
  if (!sharedPasswordOn(c.env)) return c.html(errorToast("Masuk dengan akun admin."), 403);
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
  c.header("Set-Cookie", clearSessionCookie());
  // Signed in as an admin account: leaving the admin area has to end that session too.
  const token = getUserToken(c.req.header("Cookie"));
  if (token && (await adminAccount(c))) {
    await d1.deleteSession(c.env, token);
    c.header("Set-Cookie", clearUserTokenCookie(), { append: true });
  }
  return c.redirect("/admin/login");
});

/**
 * GET /api/admin/submissions
 *
 * Admin-only (requireAdmin() is the real security boundary — the /admin page's redirect is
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
  if (!(await requireAdmin(c))) return c.json({ error: "Unauthorized" }, 401);
  try {
    return c.json(await moderation.listUnverified(c.env));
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
 * @query search,verified,source,filter,limit,offset - adminDataViewSchema
 * @returns 200 - HTML table rows (#data-list HTMX swap target), not JSON
 * @returns 400 - { error } - invalid query params
 * @returns 401 - { error: "Unauthorized" }
 * @returns 502 - { error } - Supabase read failed
 * @sideeffect None
 */
app.get("/api/admin/workshops", async (c) => {
  if (!(await requireAdmin(c))) return c.json({ error: "Unauthorized" }, 401);
  const parsed = adminDataViewSchema.safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: "Parameter tidak valid" }, 400);
  try {
    const rows = await moderation.listAllWorkshops(c.env, { ...parsed.data, limit: DATA_PAGE + 1 });
    return c.html(adminDataList(rows, parsed.data) + dataPager(rows.length, parsed.data, true));
  } catch {
    return c.json({ error: "Gagal memuat" }, 502);
  }
});

/** Moves the admin on after a decision, without a full reload. */
function goTo(c: Context<{ Bindings: Env }>, path: string) {
  c.header("HX-Location", JSON.stringify({ path, target: "#page-shell", select: "#page-shell", swap: "outerHTML" }));
  return c.body(null);
}

/** Back to the Data page on the same row and filters; only the filters are taken from `kembali`. */
function dataPath(kembali: string | undefined, id: string, done: "published" | "unpublished"): string {
  const from = new URLSearchParams(kembali ?? "");
  const to = new URLSearchParams();
  for (const key of ["search", "filter", "source", "offset"]) if (from.get(key)) to.set(key, from.get(key)!);
  to.set("id", id);
  to.set("done", done);
  return `/admin/data?${to}`;
}

/** `next` is the submission to open after a queue decision; anything but a UUID means the queue root. */
function queuePath(next: string, done: "published" | "deleted" | "applied" | "rejected"): string {
  const id = moderation.parseId(next);
  return id ? `/admin?id=${id}&done=${done}` : `/admin?done=${done}`;
}

/**
 * POST /api/admin/submissions/:id/publish
 *
 * Admin-only. Makes one row public: flips verified=true and stamps verified_at. Reverted by
 * /api/admin/workshops/:id/unpublish. Idempotent: publishing again just re-stamps verified_at.
 *
 * @param id - path param, must be a UUID (rejected with 400 before any DB call otherwise)
 * @query next - sent by the review queue: respond with HX-Location to that submission
 * @returns 200 - with `next`: empty body + HX-Location; without: HTML toast + the updated Data row
 * @returns 400 - { error: "Invalid ID" }
 * @returns 401 - { error: "Unauthorized" }
 * @returns 502 - HTML error toast - update failed
 * @sideeffect PATCHes tambal_ban.verified=true, verified_at=now() on one row
 */
app.post("/api/admin/submissions/:id/publish", async (c) => {
  const actor = await requireAdmin(c);
  if (!actor) return c.json({ error: "Unauthorized" }, 401);
  const id = moderation.parseId(c.req.param("id"));
  if (!id) return c.json({ error: "Invalid ID" }, 400);
  try {
    await moderation.publishWorkshop(c.env, actor, id);
    const next = c.req.query("next");
    if (next !== undefined) return goTo(c, queuePath(next, "published"));
    return goTo(c, dataPath(c.req.query("kembali"), id, "published"));
  } catch {
    return c.html(errorToast("Gagal menerbitkan."), 502);
  }
});

/**
 * POST /api/admin/submissions/:id/remove
 *
 * Admin-only. Permanently deletes one tambal_ban row — destructive and irreversible
 * through the app (the admin UI confirms before calling this). Idempotent: removing an
 * already-removed row is a no-op.
 *
 * @param id - path param, must be a UUID (rejected with 400 before any DB call otherwise)
 * @query next - sent by the review queue: respond with HX-Location to that submission
 * @returns 200 - empty body (with `next`: plus HX-Location)
 * @returns 400 - { error: "Invalid ID" }
 * @returns 401 - { error: "Unauthorized" }
 * @returns 502 - HTML error toast - delete failed
 * @sideeffect DELETEs one row from tambal_ban
 */
app.post("/api/admin/submissions/:id/remove", async (c) => {
  const actor = await requireAdmin(c);
  if (!actor) return c.json({ error: "Unauthorized" }, 401);
  const id = moderation.parseId(c.req.param("id"));
  if (!id) return c.json({ error: "Invalid ID" }, 400);
  try {
    await moderation.removeWorkshop(c.env, actor, id);
    const next = c.req.query("next");
    if (next !== undefined) return goTo(c, queuePath(next, "deleted"));
    return c.body(null);
  } catch {
    return c.html(errorToast("Gagal menghapus."), 502);
  }
});

const DECIDED = "Usulan ini sudah diganti atau diputuskan. Muat ulang antrean.";

/**
 * POST /api/admin/changes/:id/apply
 *
 * Admin-only. Writes the ticked fields to the workshop and records the old values in audit_log.
 *
 * @body { apply_<field>: "true" } - fields of the request to write
 * @query next - the queue item to open afterwards
 * @returns 200 - empty body + HX-Location
 * @returns 400 - { error: "Invalid ID" } or HTML error toast - nothing ticked
 * @returns 401 - { error: "Unauthorized" }
 * @returns 409 - HTML error toast - already decided or replaced by a newer request
 * @returns 502 - HTML error toast - update failed
 * @sideeffect Updates one tambal_ban row, inserts one audit_log row, closes the request
 */
app.post("/api/admin/changes/:id/apply", async (c) => {
  const actor = await requireAdmin(c);
  if (!actor) return c.json({ error: "Unauthorized" }, 401);
  const id = moderation.parseId(c.req.param("id"));
  if (!id) return c.json({ error: "Invalid ID" }, 400);
  const body = ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  try {
    const result = await changes.applyChange(c.env, id, changes.CHANGE_FIELDS.filter((field) => body[`apply_${field}`]), typeof body.target === "string" ? body.target : undefined, actor.id);
    if (result === "nothing") return c.html(errorToast(body.target === undefined ? "Centang dulu yang mau diterapkan." : "Pilih dulu yang dibatalkan."), 400);
    if (result === "gone") return c.html(errorToast(DECIDED), 409);
    return goTo(c, queuePath(c.req.query("next") ?? "", "applied"));
  } catch {
    return c.html(errorToast("Gagal menerapkan usulan."), 502);
  }
});

/**
 * POST /api/admin/changes/:id/reject
 *
 * Admin-only. Closes the request without touching the workshop.
 *
 * @body { reason?: string } - shown to the sender, at most 500 characters
 * @query next - the queue item to open afterwards
 * @returns 200 - empty body + HX-Location
 * @returns 400 - { error: "Invalid ID" }
 * @returns 401 - { error: "Unauthorized" }
 * @returns 409 - HTML error toast - already decided or replaced
 * @returns 502 - HTML error toast - update failed
 */
app.post("/api/admin/changes/:id/reject", async (c) => {
  const actor = await requireAdmin(c);
  if (!actor) return c.json({ error: "Unauthorized" }, 401);
  const id = moderation.parseId(c.req.param("id"));
  if (!id) return c.json({ error: "Invalid ID" }, 400);
  const body = ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  try {
    if (!(await changes.rejectChange(c.env, id, reason || null, actor.id))) return c.html(errorToast(DECIDED), 409);
    return goTo(c, queuePath(c.req.query("next") ?? "", "rejected"));
  } catch {
    return c.html(errorToast("Gagal menolak usulan."), 502);
  }
});

const EDIT_LABELS: Record<string, string> = {
  name: "Nama bengkel", lat: "Latitude", lon: "Longitude", address: "Alamat", city: "Kota", district: "Kecamatan",
  province: "Provinsi", phone: "Telepon", whatsapp: "WhatsApp", website: "Website", instagram: "Instagram", opening_hours: "Jam buka",
};

/**
 * POST /api/admin/workshops/:id
 *
 * Admin-only. Saves the edit form, and publishes in the same statement when `publish` is "1".
 * source and user_id cannot be changed; the photo can only be removed.
 *
 * @body adminEditSchema - submissionSchema's fields without image_url, plus remove_image and publish
 * @query next - submission to open after publishing from the queue
 * @returns 200 - empty body + HX-Location (queue or Data page)
 * @returns 400 - { error: "Invalid ID" } or HTML error toast - malformed JSON or validation failure
 * @returns 401 - { error: "Unauthorized" }
 * @returns 404 - HTML error toast - no such workshop
 * @returns 502 - HTML error toast - update failed
 * @sideeffect Updates one tambal_ban row
 */
app.post("/api/admin/workshops/:id", async (c) => {
  const actor = await requireAdmin(c);
  if (!actor) return c.json({ error: "Unauthorized" }, 401);
  const id = moderation.parseId(c.req.param("id"));
  if (!id) return c.json({ error: "Invalid ID" }, 400);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.html(errorToast("Permintaan tidak valid"), 400);
  }
  const parsed = adminEditSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const label = EDIT_LABELS[String(issue?.path[0])] ?? "Isian";
    return c.html(errorToast(`${label}: ${issue?.code === "too_big" ? "terlalu panjang" : issue?.message}`), 400);
  }
  const { publish, ...fields } = parsed.data;
  try {
    const before = await d1.fetchAdminWorkshopD1(c.env, id);
    if (!before) return c.html(errorToast("Bengkel tidak ditemukan."), 404);
    await moderation.editWorkshop(c.env, actor, id, { ...fields, publish: publish === "1" });
    const queued = before.source === "user" && !before.verified;
    if (queued && publish === "1") return goTo(c, queuePath(c.req.query("next") ?? "", "published"));
    return goTo(c, queued ? `/admin?id=${id}&done=saved` : `/admin/data?done=${publish === "1" ? "published" : "saved"}`);
  } catch {
    return c.html(errorToast("Gagal menyimpan. Coba lagi."), 502);
  }
});

/**
 * POST /api/admin/workshops/:id/unpublish
 *
 * Admin-only. Sets verified=false: the workshop leaves the public map and the Android API.
 * Nothing is deleted; a user submission returns to the review queue.
 *
 * @returns 200 - HTML toast + the updated Data row
 * @returns 400 - { error: "Invalid ID" }
 * @returns 401 - { error: "Unauthorized" }
 * @returns 502 - HTML error toast - update failed
 * @sideeffect Updates tambal_ban.verified on one row
 */
app.post("/api/admin/workshops/:id/unpublish", async (c) => {
  const actor = await requireAdmin(c);
  if (!actor) return c.json({ error: "Unauthorized" }, 401);
  const id = moderation.parseId(c.req.param("id"));
  if (!id) return c.json({ error: "Invalid ID" }, 400);
  try {
    await moderation.unpublishWorkshop(c.env, actor, id);
    return goTo(c, dataPath(c.req.query("kembali"), id, "unpublished"));
  } catch {
    return c.html(errorToast("Gagal membatalkan terbit."), 502);
  }
});

/** Admin-only. Puts one history entry's old values back; the revert is logged too. */
app.post("/api/admin/riwayat/:id/revert", async (c) => {
  const actor = await requireAdmin(c);
  if (!actor) return c.json({ error: "Unauthorized" }, 401);
  const id = moderation.parseId(c.req.param("id"));
  if (!id) return c.json({ error: "Invalid ID" }, 400);
  try {
    const result = await audit.revert(c.env, actor, id);
    if (result === "changed") return c.html(errorToast("Sudah diubah lagi sesudahnya. Kembalikan yang lebih baru dulu."), 409);
    if (result === "gone") return c.html(errorToast("Tidak ada yang bisa dikembalikan."), 404);
    return goTo(c, "/admin/riwayat?done=reverted");
  } catch {
    return c.html(errorToast("Gagal mengembalikan."), 502);
  }
});

/** Admin-only. Rejects a submission, keeping its row (needs migration 0005). */
app.post("/api/admin/submissions/:id/reject", async (c) => {
  const actor = await requireAdmin(c);
  if (!actor) return c.json({ error: "Unauthorized" }, 401);
  const id = moderation.parseId(c.req.param("id"));
  if (!id) return c.json({ error: "Invalid ID" }, 400);
  try {
    await moderation.setStatus(c.env, actor, id, "rejected");
    return goTo(c, queuePath(c.req.query("next") ?? "", "rejected"));
  } catch {
    return c.html(errorToast("Gagal menolak kiriman."), 502);
  }
});

/** Admin-only. Marks a published workshop closed (needs migration 0005). */
app.post("/api/admin/workshops/:id/close", async (c) => {
  const actor = await requireAdmin(c);
  if (!actor) return c.json({ error: "Unauthorized" }, 401);
  const id = moderation.parseId(c.req.param("id"));
  if (!id) return c.json({ error: "Invalid ID" }, 400);
  try {
    await moderation.setStatus(c.env, actor, id, "closed");
    return goTo(c, "/admin/data?done=closed");
  } catch {
    return c.html(errorToast("Gagal menandai tutup."), 502);
  }
});

/** Admin-only. Merges a duplicate into the entry that stays. */
app.post("/api/admin/merge/:keep/:drop", async (c) => {
  const actor = await requireAdmin(c);
  if (!actor) return c.json({ error: "Unauthorized" }, 401);
  const keep = moderation.parseId(c.req.param("keep"));
  const drop = moderation.parseId(c.req.param("drop"));
  if (!keep || !drop) return c.json({ error: "Invalid ID" }, 400);
  try {
    if ((await quality.merge(c.env, actor, keep, drop)) === "gone") return c.html(errorToast("Salah satunya sudah tidak tayang."), 409);
    return goTo(c, "/admin/kualitas?done=merged");
  } catch {
    return c.html(errorToast("Gagal menggabungkan."), 502);
  }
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
  const actor = await requireAdmin(c);
  if (!actor) return c.json({ error: "Unauthorized" }, 401);
  let body: Record<string, unknown>;
  try { body = await c.req.json(); } catch { return c.json({ error: "Invalid" }, 400); }
  const ids = moderation.parseIdList(body);
  if (!ids.length) return c.json({ error: "No IDs" }, 400);
  try {
    await moderation.bulkPublish(c.env, actor, ids);
    return c.html(successToast(`${ids.length} kiriman diterbitkan.`));
  } catch {
    return c.html(errorToast("Gagal menerbitkan."), 502);
  }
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
  const actor = await requireAdmin(c);
  if (!actor) return c.json({ error: "Unauthorized" }, 401);
  let body: Record<string, unknown>;
  try { body = await c.req.json(); } catch { return c.json({ error: "Invalid" }, 400); }
  const ids = moderation.parseIdList(body);
  if (!ids.length) return c.json({ error: "No IDs" }, 400);
  try {
    await moderation.bulkRemove(c.env, actor, ids);
    return c.html(successToast(`${ids.length} kiriman dihapus.`));
  } catch {
    return c.html(errorToast("Gagal menghapus."), 502);
  }
});
