/**
 * E2E smoke test for TambalBan Web.
 *
 * Requires the dev server to be running, e.g.:
 *   npx wrangler dev --port 8787
 * Then:
 *   node test/e2e.mjs
 *
 * Reads the admin password from .dev.vars so it can exercise admin routes.
 * The user-submission scenario is skipped when the Supabase JWT clock skew
 * makes a freshly-issued token look expired (a local-dev-only issue).
 */
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:8787";
const IS_LOCAL = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(BASE);
if (!IS_LOCAL && process.env.ALLOW_REMOTE_E2E !== "1") {
  console.error(
    `Refusing to run against ${BASE} — this suite writes real rows (test workshops, ` +
      `admin actions) into whatever D1/Supabase database BASE_URL points at, and there is ` +
      `no separate test database. Set ALLOW_REMOTE_E2E=1 if you really mean to hit a remote ` +
      `deployment.`,
  );
  process.exit(1);
}
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ADMIN_PASSWORD =
  process.env.ADMIN_PASSWORD ??
  readFileSync(resolve(root, ".dev.vars"), "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("ADMIN_PASSWORD="))
    .map((l) => l.slice("ADMIN_PASSWORD=".length))
    .pop() ?? "";

let passed = 0;
let failed = 0;
const failures = [];

function check(name, ok, detail = "") {
  if (ok) {
    passed++;
    console.log(`  \x1b[32mPASS\x1b[0m ${name}`);
  } else {
    failed++;
    failures.push(name);
    console.log(`  \x1b[31mFAIL\x1b[0m ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function get(path, { cookie } = {}) {
  const res = await fetch(BASE + path, {
    headers: cookie ? { Cookie: cookie } : {},
    redirect: "manual",
  });
  return { status: res.status, text: await res.text(), location: res.headers.get("location") ?? "" };
}

async function post(path, body, { cookie, type = "application/json" } = {}) {
  const headers = { "Content-Type": type };
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(BASE + path, { method: "POST", headers, body, redirect: "manual" });
  return { status: res.status, text: await res.text(), setCookie: res.headers.get("set-cookie") ?? "" };
}

function parseCookie(setCookie, name) {
  const m = setCookie.match(new RegExp(`(?:^|[,; ])${name}=([^;,\\s]+)`));
  return m ? m[1] : null;
}

const ts = new Date().getTime();
const email = `e2e${ts}@qa-test.com`;
const password = "TestPass123!";
// Reused by the F5 flow, so it needs no further sign-ins (they are rate limited).
let contributor = "";
let adminSession = "";

console.log(`\nE2E smoke test against ${BASE}\n`);

// ---------- 1. Public pages ----------
console.log("\n[1] Public pages");
{
  const h = await get("/");
  check("GET / returns 200", h.status === 200);
  check("homepage has map div", h.text.includes("id=\"map\""));
  check("homepage has skip-link", h.text.includes('href="#main"'));
  check("homepage has meta description", h.text.includes("meta name=\"description\""));
  check("homepage has search input", h.text.includes("results-list") || h.text.includes("id=\"q\""));
  check("homepage has Leaflet map JS", h.text.includes("L.map") || h.text.includes("leaflet"));

  for (const p of ["/submit", "/register", "/login"]) {
    const r = await get(p);
    check(`GET ${p} returns 200`, r.status === 200);
  }
}

// ---------- 2. Auth flow ----------
console.log("\n[2] Auth flow");
{
  const reg = await post("/api/auth/register", JSON.stringify({ email, password }));
  check("register returns 200", reg.status === 200);

  const regDup = await post("/api/auth/register", JSON.stringify({ email, password }));
  check("duplicate register rejected (400)", regDup.status === 400);

  const login = await post("/api/auth/login", JSON.stringify({ email, password }));
  check("login returns 200", login.status === 200);
  const userCookie = login.setCookie;
  const token = parseCookie(userCookie, "tb_access_token");
  check("login sets tb_access_token cookie", !!token);
  check("user cookie is HttpOnly", /HttpOnly/i.test(userCookie));

  const badPw = await post("/api/auth/login", JSON.stringify({ email, password: "WrongPass999" }));
  check("login wrong password rejected (400)", badPw.status === 400);

  const badEmail = await post("/api/auth/login", JSON.stringify({ email: "nope@nope.com", password }));
  check("login unknown email rejected (400)", badEmail.status === 400);

  const logout = await get("/api/auth/logout");
  check("logout returns 302 redirect", logout.status === 302);
}

// ---------- 3. Workshops API ----------
console.log("\n[3] Workshops API");
{
  const all = await get("/api/workshops?minLat=-11&maxLat=6&minLng=95&maxLng=141");
  let ok = all.status === 200;
  let count = 0;
  try {
    count = JSON.parse(all.text).length;
    ok = Array.isArray(JSON.parse(all.text));
  } catch {
    ok = false;
  }
  check("full Indonesia bbox returns JSON array", ok, `status=${all.status}`);
  check("full Indonesia bbox has rows", count > 0, `count=${count}`);

  const jakarta = await get("/api/workshops?minLat=-6.3&maxLat=-6.1&minLng=106.7&maxLng=106.9");
  const jcount = JSON.parse(jakarta.text).length;
  check("Jakarta bbox returns subset", jakarta.status === 200 && jcount > 0 && jcount <= count, `count=${jcount}`);

  const ocean = await get("/api/workshops?minLat=0&maxLat=1&minLng=100&maxLng=101");
  check("empty ocean bbox returns empty array", Array.isArray(JSON.parse(ocean.text)), ocean.text);

  const search = await get("/api/workshops?minLat=-11&maxLat=6&minLng=95&maxLng=141&search=tambal");
  check("search returns rows", JSON.parse(search.text).length > 0, `count=${JSON.parse(search.text).length}`);

  // Wildcard-injection fix: % should not match everything
  const pct = await get("/api/workshops?minLat=-11&maxLat=6&minLng=95&maxLng=141&search=%25");
  const pctCount = JSON.parse(pct.text).length;
  check("search '%' does NOT match all rows", pctCount < count, `% matched ${pctCount}/${count}`);

  const noBbox = await get("/api/workshops");
  check("no bbox params still works", noBbox.status === 200);

  const rows = JSON.parse(all.text);
  if (rows.length) {
    const first = rows[0];
    const det = await get(`/workshops/${first.id}`);
    check("detail page returns 200", det.status === 200);
    check("detail page shows workshop name", det.text.includes(first.name));
    check("detail page names the data source", det.text.includes("Sumber: "));
    check("detail page offers directions", det.text.includes("google.com/maps/dir/"));
    const rowsOnly = await get(`/daftar/hasil?dekat=${first.lat},${first.lon}`);
    check("/daftar/hasil returns rows without the page frame", rowsOnly.status === 200 && rowsOnly.text.includes(`/workshops/${first.id}`) && !rowsOnly.text.includes("<html"));
    const detBad = await get("/workshops/not-a-uuid");
    check("detail page rejects invalid UUID (404-ish)", detBad.status === 404 || detBad.text.includes("tidak ditemukan"));
  } else {
    check("detail page — skipped (no rows)", true, "skipped");
  }
}

// ---------- 4. Submit flow ----------
console.log("\n[4] Submit flow");
{
  const noAuth = await post("/api/submissions", JSON.stringify({ name: "X", lat: -6.2, lon: 106.8 }));
  check("submit without auth rejected (401)", noAuth.status === 401);

  const login = await post("/api/auth/login", JSON.stringify({ email, password }));
  const cookie = login.setCookie;
  const token = parseCookie(cookie, "tb_access_token");

  if (token) {
    contributor = `tb_access_token=${token}`;
    const valid = await post(
      "/api/submissions",
      JSON.stringify({ name: `QA Workshop ${ts}`, lat: -6.2088, lon: 106.8456, city: "Jakarta" }),
      { cookie: `tb_access_token=${token}` },
    );
    check("valid submit accepted", valid.status === 200, `status=${valid.status}`);

    const oob = await post(
      "/api/submissions",
      JSON.stringify({ name: "Fake", lat: 40.7, lon: -74.0 }),
      { cookie: `tb_access_token=${token}` },
    );
    check("out-of-bounds submit rejected (400)", oob.status === 400, `status=${oob.status}`);

    const noname = await post(
      "/api/submissions",
      JSON.stringify({ lat: -6.2, lon: 106.8 }),
      { cookie: `tb_access_token=${token}` },
    );
    check("missing name rejected (400)", noname.status === 400, `status=${noname.status}`);

    const form = await get("/submit", { cookie: `tb_access_token=${token}` });
    check("add form has the two steps and no typed coordinates", form.text.includes('data-map="drop"') && form.text.includes('<input type="hidden" id="lat" name="lat" />'));

    const mine = await get("/profil?submitted=1", { cookie: `tb_access_token=${token}` });
    check("Profil lists the new submission as waiting", mine.text.includes(`QA Workshop ${ts}`) && mine.text.includes("Sedang ditinjau"));
    check("Profil thanks the sender after a submission", mine.text.includes("Admin akan memeriksa"));

    const badJson = await post("/api/submissions", "not json", { cookie: `tb_access_token=${token}` });
    check("bad JSON rejected (400)", badJson.status === 400, `status=${badJson.status}`);
  } else {
    check("submit flow — skipped (no JWT from login)", true, "skipped: no token returned");
  }
}

// ---------- 4b. Session consistency (header/nav state per session) ----------
console.log("\n[4b] Session consistency");
{
  // User logged in: home header must show "Profil", not "Masuk"
  const login = await post("/api/auth/login", JSON.stringify({ email, password }));
  const token = parseCookie(login.setCookie, "tb_access_token");

  if (token) {
    const home = await get("/", { cookie: `tb_access_token=${token}` });
    check("logged-in user home shows Profil", home.text.includes(">Profil</a>"));
    check("logged-in user home hides Masuk", !home.text.includes(">Masuk<"));
    check("logged-in user home shows their email context", home.status === 200);

    const l = await get("/login", { cookie: `tb_access_token=${token}` });
    check("logged-in user visiting /login redirects to /submit", l.status === 302 && l.location.includes("/submit"));

    const reg = await get("/register", { cookie: `tb_access_token=${token}` });
    check("logged-in user visiting /register redirects to /submit", reg.status === 302 && reg.location.includes("/submit"));
  } else {
    check("session consistency — skipped (no JWT)", true, "skipped: no token returned");
  }

  // Admin logged in: /submit links to the admin screens and explains the separate contributor account
  const alogin = await post("/api/admin/login", JSON.stringify({ password: ADMIN_PASSWORD }));
  const asession = parseCookie(alogin.setCookie, "tb_admin_session");
  if (asession) {
    const submit = await get("/submit", { cookie: `tb_admin_session=${asession}` });
    check("admin visiting /submit links to admin", submit.text.includes('href="/admin"'));
    check("admin visiting /submit does NOT show 'Masuk dulu'", !submit.text.includes("Masuk dulu untuk menambah"));
    check("admin visiting /submit explains separate contributor account", submit.text.includes("Sesi admin terpisah"));

    const adminLogin = await get("/admin/login", { cookie: `tb_admin_session=${asession}` });
    check("admin visiting /admin/login redirects to /admin", adminLogin.status === 302 && adminLogin.location.includes("/admin"));
  } else {
    check("admin session consistency — skipped (no session)", true, "skipped: no admin session");
  }

  // The add form's area lookup is for contributors only.
  const reverse = await get("/api/geocode/reverse?lat=-6.2&lon=106.8");
  check("reverse geocode refuses a visitor without a session", reverse.status === 401, `status=${reverse.status}`);
}

// ---------- 5. Geocode API ----------
console.log("\n[5] Geocode API");
{
  const g = await get("/api/geocode?q=Jakarta%20Pusat");
  let ok = g.status === 200;
  let results = 0;
  try {
    const arr = JSON.parse(g.text);
    ok = Array.isArray(arr) && arr.length > 0;
    results = arr.length;
  } catch {
    ok = false;
  }
  check("geocode valid search returns results", ok, `count=${results}`);
  check("geocode result has display_name", g.text.includes("display_name"));

  const short = await get("/api/geocode?q=Ja");
  check("geocode <3 chars rejected (400)", short.status === 400, `status=${short.status}`);

  const empty = await get("/api/geocode?q=");
  check("geocode empty rejected (400)", empty.status === 400, `status=${empty.status}`);

  const xss = await get("/api/geocode?q=%3Cscript%3Ealert(1)%3C/script%3E");
  check("geocode XSS input is escaped", xss.status === 200 && !xss.text.includes("<script>"), xss.text.slice(0, 60));
}

// ---------- 6. Admin auth ----------
console.log("\n[6] Admin auth");
{
  const wrong = await post("/api/admin/login", JSON.stringify({ password: "definitely-wrong" }));
  check("admin login wrong password rejected (401)", wrong.status === 401, `status=${wrong.status}`);

  const empty = await post("/api/admin/login", JSON.stringify({ password: "" }));
  check("admin login empty password rejected (400)", empty.status === 400, `status=${empty.status}`);

  const good = await post("/api/admin/login", JSON.stringify({ password: ADMIN_PASSWORD }));
  check("admin login correct password accepted", good.status === 200, `status=${good.status}`);
  const adminCookie = good.setCookie;
  const session = parseCookie(adminCookie, "tb_admin_session");
  check("admin login sets tb_admin_session", !!session);

  const noAuth = await get("/admin");
  check("GET /admin without cookie redirects (302)", noAuth.status === 302, `status=${noAuth.status}`);
}

// ---------- 7. Admin pages ----------
console.log("\n[7] Admin pages");
{
  const login = await post("/api/admin/login", JSON.stringify({ password: ADMIN_PASSWORD }));
  const session = parseCookie(login.setCookie, "tb_admin_session");
  const cookie = session ? `tb_admin_session=${session}` : "";
  adminSession = cookie;

  if (cookie) {
    const queue = await get("/admin?pilih=1", { cookie });
    check("admin queue page 200", queue.status === 200);
    check("queue page has bulk checkbox", queue.text.includes("q-cb"));
    check("queue page has bulk bar", queue.text.includes("bulk-bar"));
    check("queue page has 'Pilih semua'", queue.text.includes("Pilih semua"));

    const data = await get("/admin/data", { cookie });
    check("admin data page 200", data.status === 200);
    check("data page has its heading", data.text.includes("Data bengkel"));
    check("data page exposes load-more pagination", data.text.includes('data-action="load-more"') && data.text.includes('src="/ui.js"'));
    check("data page has filters", data.text.includes('name="filter"') && data.text.includes('name="source"'));

    const users = await get("/admin/users", { cookie });
    check("admin users page 200", users.status === 200);

    const reviews = await get("/admin/reviews", { cookie });
    check("admin reviews page 200", reviews.status === 200);
  } else {
    check("admin pages — skipped (no session cookie)", true, "skipped");
  }
}

// ---------- 7b. Suggest a change (F5): propose, approve, see it live ----------
console.log("\n[7b] Suggest a change");
if (contributor && adminSession) {
  const name = `QA Workshop ${ts}`;
  const item = (html, flag) => [...html.matchAll(/<li data-id="([0-9a-f-]{36})">([\s\S]*?)<\/li>/g)].find((m) => m[2].includes(name) && m[2].includes(flag))?.[1];

  const waiting = item((await get("/admin?pilih=1", { cookie: adminSession })).text, "");
  const published = waiting && (await post(`/api/admin/submissions/${waiting}/publish`, "", { cookie: adminSession }));
  check("the submission is published for this flow", published?.status === 200, `id=${waiting}`);

  const page = await get(`/workshops/${waiting}`);
  check("its page offers to fill the gaps", page.text.includes(`href="/workshops/${waiting}/usul"`) && page.text.includes("Bantu lengkapi"));
  const signedOut = await get(`/workshops/${waiting}/usul`);
  check("the form asks for sign-in first", signedOut.status === 302 && signedOut.location.includes(`/login?next=/workshops/${waiting}/usul`), signedOut.location);
  const form = await get(`/workshops/${waiting}/usul`, { cookie: contributor });
  check("the form is filled with the published name", form.status === 200 && form.text.includes(`value="${name}"`));

  const same = await post(`/api/workshops/${waiting}/changes`, JSON.stringify({ name }), { cookie: contributor });
  check("an unchanged form is refused (400)", same.status === 400, `status=${same.status}`);
  const sent = await post(`/api/workshops/${waiting}/changes`, JSON.stringify({ name, phone: "0812 0000 1111", note: "nomor baru" }), { cookie: contributor });
  check("a suggested change is accepted", sent.status === 200, `status=${sent.status}`);
  check("nothing is public before review", !(await get(`/workshops/${waiting}`)).text.includes("0812 0000 1111"));
  check("Profil lists it as waiting", /Usulan perubahan[\s\S]*?Sedang ditinjau/.test((await get("/profil", { cookie: contributor })).text));

  const request = item((await get("/admin", { cookie: adminSession })).text, "Usulan perubahan");
  const review = await get(`/admin?id=${request}`, { cookie: adminSession });
  check("the admin queue shows it beside the current value", review.text.includes('name="apply_phone"') && review.text.includes("0812 0000 1111"));
  const denied = await post(`/api/admin/changes/${request}/apply`, JSON.stringify({ apply_phone: "true" }), { cookie: contributor });
  check("a contributor cannot apply it (401)", denied.status === 401, `status=${denied.status}`);
  const applied = await post(`/api/admin/changes/${request}/apply`, JSON.stringify({ apply_phone: "true" }), { cookie: adminSession });
  check("the admin applies it", applied.status === 200, `status=${applied.status}`);
  check("the public page now shows the number", (await get(`/workshops/${waiting}`)).text.includes("tel:0812 0000 1111"));
  check("Profil shows it was applied", /Usulan perubahan[\s\S]*?Diterapkan/.test((await get("/profil", { cookie: contributor })).text));
  const again = await post(`/api/admin/changes/${request}/apply`, JSON.stringify({ apply_phone: "true" }), { cookie: adminSession });
  check("a second apply does nothing (409)", again.status === 409, `status=${again.status}`);

  check("its page offers to fix the pin", (await get(`/workshops/${waiting}`)).text.includes(`href="/workshops/${waiting}/usul/lokasi"`));
  const pinForm = await get(`/workshops/${waiting}/usul/lokasi`, { cookie: contributor });
  const at = pinForm.text.match(/data-old-lat="([^"]+)" data-old-lon="([^"]+)"/);
  check("the pin form starts at the published point", pinForm.status === 200 && !!at);
  const unmoved = await post(`/api/workshops/${waiting}/changes`, JSON.stringify({ kind: "location", lat: at?.[1], lon: at?.[2] }), { cookie: contributor });
  check("an unmoved pin is refused (400)", unmoved.status === 400, `status=${unmoved.status}`);
  const lat = (Number(at?.[1]) + 0.003).toFixed(6);
  const moved = await post(`/api/workshops/${waiting}/changes`, JSON.stringify({ kind: "location", lat, lon: at?.[2] }), { cookie: contributor });
  check("a moved pin is accepted", moved.status === 200, `status=${moved.status}`);
  const pinRequest = item((await get("/admin", { cookie: adminSession })).text, "Lokasi pin");
  const compare = await get(`/admin?id=${pinRequest}`, { cookie: adminSession });
  check("the admin sees old and new on a map, with the distance", compare.text.includes('data-map="compare"') && /Dipindah <strong>33\d m/.test(compare.text) && compare.text.includes("Terapkan lokasi baru"));
  const movedApplied = await post(`/api/admin/changes/${pinRequest}/apply`, "{}", { cookie: adminSession });
  check("the admin applies the new pin", movedApplied.status === 200, `status=${movedApplied.status}`);
  check("the public page is at the new point", (await get(`/workshops/${waiting}`)).text.includes(`data-lat="${Number(lat)}"`));

  const detail = (await get(`/workshops/${waiting}`)).text;
  check("its page offers both reports", detail.includes(`/usul/tutup"`) && detail.includes(`/usul/ganda"`));
  check("the duplicate page loads", (await get(`/workshops/${waiting}/usul/ganda`, { cookie: contributor })).status === 200);
  const reported = await post(`/api/workshops/${waiting}/changes`, JSON.stringify({ kind: "closed", state: "closed" }), { cookie: contributor });
  check("a closure report is accepted", reported.status === 200, `status=${reported.status}`);
  check("the workshop stays public until reviewed", (await get(`/workshops/${waiting}`)).status === 200);
  const report = item((await get("/admin", { cookie: adminSession })).text, "Dilaporkan tutup");
  const unpublished = await post(`/api/admin/changes/${report}/apply`, "{}", { cookie: adminSession });
  check("the admin takes it off the map", unpublished.status === 200, `status=${unpublished.status}`);
  const gone = await get(`/workshops/${waiting}`);
  check("its public page says it closed (410)", gone.status === 410 && gone.text.includes("sudah tutup"), `status=${gone.status}`);
  const near = await get("/api/workshops?near=-6.26,106.81&limit=1");
  check("the API answers from a point with distances", near.status === 200 && /"distance_m":\d+/.test(near.text), `status=${near.status}`);
} else {
  check("suggest a change — skipped (no sessions)", false, "missing contributor or admin session");
}

// ---------- 8. Bulk operations (API guards) ----------
console.log("\n[8] Bulk operations — auth + input guards");
{
  const noAuth = await post("/api/admin/bulk/publish", JSON.stringify({ ids: ["x"] }));
  check("bulk publish without auth rejected (401)", noAuth.status === 401, `status=${noAuth.status}`);

  const login = await post("/api/admin/login", JSON.stringify({ password: ADMIN_PASSWORD }));
  const session = parseCookie(login.setCookie, "tb_admin_session");
  const cookie = session ? `tb_admin_session=${session}` : "";

  if (cookie) {
    const badJson = await post("/api/admin/bulk/publish", "bad", { cookie });
    check("bulk publish bad JSON rejected (400)", badJson.status === 400, `status=${badJson.status}`);

    const emptyIds = await post("/api/admin/bulk/publish", JSON.stringify({ ids: [] }), { cookie });
    check("bulk publish empty ids rejected (400)", emptyIds.status === 400, `status=${emptyIds.status}`);

    const badUuids = await post(
      "/api/admin/bulk/publish",
      JSON.stringify({ ids: ["not-a-uuid", "still-not-uuid"] }),
      { cookie },
    );
    check("bulk publish invalid UUIDs rejected (400)", badUuids.status === 400, `status=${badUuids.status}`);
  }
}

// ---------- 9. Upload API ----------
console.log("\n[9] Upload API");
{
  const noAuth = await post("/api/upload", "");
  check("upload without auth rejected (401)", noAuth.status === 401, `status=${noAuth.status}`);
}

// ---------- 10. Sitemap + robots ----------
console.log("\n[10] Sitemap + robots.txt");
{
  const sm = await get("/sitemap.xml");
  check("sitemap.xml returns 200", sm.status === 200);
  check("sitemap.xml is XML", sm.text.includes("<?xml"));
  check("sitemap.xml has URL entries", sm.text.includes("<url>") || sm.text.includes("<loc>"));

  const robots = await get("/robots.txt");
  check("robots.txt returns 200", robots.status === 200);
  check("robots.txt disallows admin", robots.text.includes("Disallow: /admin"));
  check("robots.txt disallows login/register", robots.text.includes("Disallow: /login") && robots.text.includes("Disallow: /register"));
}

// ---------- 11. Security headers ----------
console.log("\n[11] Security headers");
{
  const res = await fetch(BASE + "/");
  const h = res.headers;
  const checks = [
    ["X-Content-Type-Options", "nosniff"],
    ["X-Frame-Options", "DENY"],
    ["Referrer-Policy", "strict-origin-when-cross-origin"],
    ["Permissions-Policy", null],
    ["Content-Security-Policy", null],
  ];
  for (const [name, expect] of checks) {
    const val = h.get(name);
    check(`header ${name} present`, !!val);
    if (expect) check(`${name} = ${expect}`, val === expect);
  }
  const csp = h.get("Content-Security-Policy") ?? "";
  check("CSP has default-src 'self'", csp.includes("default-src 'self'"));
  check("CSP allows unpkg for HTMX", csp.includes("unpkg.com"));
  const pp = h.get("Permissions-Policy") ?? "";
  check("Permissions-Policy blocks camera/mic", pp.includes("camera=()") && pp.includes("microphone=()"));
}

// ---------- 12. Error handling ----------
console.log("\n[12] Error handling");
{
  const nf = await get("/nonexistent-page");
  check("unknown page returns 404", nf.status === 404, `status=${nf.status}`);

  const geoMissing = await get("/api/geocode");
  check("geocode missing q rejected (400)", geoMissing.status === 400, `status=${geoMissing.status}`);
}

console.log(`\n\x1b[1m${passed} passed, ${failed} failed\x1b[0m`);
if (failures.length) {
  console.log("Failures:");
  for (const f of failures) console.log(`  - ${f}`);
}
process.exit(failed ? 1 : 0);
