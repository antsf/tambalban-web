# API Reference

> **Stability:** Routes may change between releases until v1.0 is tagged. There is no API
> versioning. All routes are under `/api/`.
> This API's data model is shared with the [`../tambalban`](https://github.com/antsf/tambalban) Android app's
> `tambal_ban` table, but as of 2026-08-28 they're backed by **separate stores that have
> diverged**: this API runs on Cloudflare D1+R2, Android still reads/writes Supabase directly.
> See `../CLAUDE.md`'s divergence callout and `../specs/d1-migration-plan.md` before assuming
> a row written here is visible to the Android app, or vice versa. Coordinate schema changes
> across both repos before relying on a new field here regardless.

## Authentication

Two mechanisms, by design — never mixed, never a third added:

1. **Contributors** (register/login/submit/upload): email+password against Cloudflare D1
   (`users`/`sessions` tables, PBKDF2-SHA256 hashing). A logged-in user's session token rides
   in the HttpOnly `tb_access_token` cookie and is sent as `Authorization: Bearer` on the
   Android bearer API (`/api/v2/*`, not yet consumed by the Android app itself). Historical
   (Supabase-era) accounts are verified against Supabase Auth on their first post-migration
   login and lazily backfilled into D1 — a login "just working" for an old account isn't a
   separate user store, it's this fallback.
2. **Admins** (`/api/admin/*`): an account whose `users.role` is `admin`, signed in as usual. The shared
   password below is off in production (`ADMIN_SHARED_PASSWORD="0"`). When on, it is one `ADMIN_PASSWORD`, exchanged via
   `POST /api/admin/login` for an HMAC-signed session cookie (`tb_admin_session`). Not a
   per-user role — one password for whoever reviews submissions. Unchanged by the D1 migration.

## Base URL

- Local development: `http://localhost:8787` (wrangler dev)
- Production: `https://tambalban.dpdns.org` (the old `https://tambalban-web.antsf.workers.dev` still answers `/api`)

---

## Endpoints

### GET /api/workshops

Public. Returns **verified** workshops only, either within a map viewport or by name/city search.
Never returns `verified=false` rows — that filter is unconditional.

**Query Parameters:**
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `search` | string | No | Matched against `name`/`city` (`ilike`), max 200 chars |
| `minLat`, `maxLat`, `minLng`, `maxLng` | number | No | Viewport bounds — all four must be present together, or the query runs with no bbox at all |

**Example Request:**
```
GET /api/workshops?minLat=-6.3&maxLat=-6.1&minLng=106.7&maxLng=106.9&search=budi
```

**Example Response (200):**
```json
[
  {
    "id": "8f14e45f-ceea-4d81-b8b7-1c1b6a0b2c3d",
    "name": "Tambal Ban 24 Jam Pak Slamet",
    "lat": -6.3728,
    "lon": 106.8317,
    "address": "Jl. Raya Bogor KM 25",
    "city": "Depok",
    "province": "Jawa Barat",
    "district": "Cimanggis",
    "phone": "081298765432",
    "whatsapp": "081298765432",
    "website": null,
    "instagram": null,
    "opening_hours": "24 jam",
    "image_url": null,
    "source": "user",
    "verified": true,
    "verified_at": "2026-08-10T03:12:00.000Z",
    "motorcycle_tyres": true,
    "car_tyres": true,
    "truck_tyres": false,
    "tubeless_repair": true,
    "vulcanizer": false,
    "balancing": false,
    "spooring": false,
    "roadside_service": false,
    "created_at": "2026-08-09T20:04:11.000Z",
    "updated_at": "2026-08-10T03:12:00.000Z"
  }
]
```

Response is a **bare array** — there is no `{ data }` envelope.

**Error Responses:**
| Status | Reason |
|--------|--------|
| 400 | `{ "error": "Parameter tidak valid" }` — malformed bbox (e.g. `minLat > maxLat`) |
| 502 | `{ "error": "Gagal memuat data" }` — D1 read failed |

**Side effects:** None (read-only).

---

### GET /api/geocode

Public, rate-limited. Proxies OpenStreetMap Nominatim so the browser never calls it directly
(Nominatim requires a custom `User-Agent` a browser can't set, and per-IP rate limiting is
enforced here, not on the client).

**Rate limit:** 10 requests / 60 seconds / IP. Exceeding it returns 429 before any upstream call.
Every Nominatim request also waits for a turn, 1.1 s apart for the whole app (ADR 0004); a queue over
4 seconds returns 429. A successful answer is kept at the edge for a day.

**Query Parameters:**
| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `q` | string | Yes | Free-text query, 3-200 chars. Forced `countrycodes=id`, capped at 5 results server-side. |

**Example Request:**
```
GET /api/geocode?q=Jalan+Sudirman+Jakarta
```

**Example Response (200):**
```json
[
  { "lat": -6.2088, "lon": 106.8456, "display_name": "Jalan Sudirman, Jakarta Pusat, DKI Jakarta, Indonesia" }
]
```

**Error Responses:**
| Status | Reason |
|--------|--------|
| 400 | `{ "error": "Parameter tidak valid" }` — `q` missing or under 3 chars |
| 429 | `{ "error": "Terlalu banyak permintaan" }` — rate limit exceeded, or Nominatim's queue is full |
| 502 | `{ "error": "Gagal geocode" }` — Nominatim unreachable or errored |

**Side effects:** None.

---

### GET /api/geocode/reverse

Signed-in contributors only, rate-limited. Names the area around the pin of the add-workshop form
through Nominatim, which fills the new entry's city, district and province.

**Rate limit:** 20 requests / 60 seconds / IP.

**Query Parameters:** `lat`, `lon` (numbers, inside Indonesia). The server rounds both to 3 decimals
(about 100 m) before asking Nominatim, and the browser already sends them rounded.

**Example Response (200):**
```json
{ "label": "Jalan Radio Dalam, Jakarta Selatan", "city": "Jakarta Selatan", "district": "Kebayoran Baru", "province": "DKI Jakarta" }
```

| Status | Reason |
|--------|--------|
| 400 | Missing or outside Indonesia |
| 401 | No contributor session |
| 429 | Rate limit exceeded, or Nominatim's queue is full (ADR 0004) |
| 502 | Nominatim unreachable or errored; the server tries once more on submit |

**Side effects:** None. The browser may keep the answer for an hour (`private`); the Worker keeps a
successful Nominatim answer at the edge for a day, and never an error.

---

### POST /api/auth/register

Public. Creates a contributor account in D1's `users` table. No email-confirmation step —
always logs the new account in immediately (D1 has no email-sending infrastructure; this
matches what the Android bearer API, `/api/v2/auth/register`, already did before this route
was migrated).

**Content-Type:** `application/json`

**Request Body:**
| Field | Type | Constraints |
|---|---|---|
| `email` | string | valid email, max 254 chars |
| `password` | string | min 8, max 200 chars |
| `next` | string | optional; only `"/profil"` changes the redirect |

**Example Request:**
```json
POST /api/auth/register
{ "email": "budi@example.com", "password": "sandiaman123" }
```

**Response:** **HTML fragment** (HTMX `#toast` target), not JSON.
- Success: 200, sets `tb_access_token` cookie (a D1 session token, not a JWT), `HX-Redirect: /submit` (`/profil` when `next` is `"/profil"`).
- Failure: 400, HTML error toast (e.g. `"Format email tidak valid"` or `"Email sudah terdaftar"`); 429 after
  5 tries in a minute from one address.

**Side effects:** Creates a row in D1's `users` table.

---

### POST /api/auth/login

Public. Logs in an existing contributor.

**Content-Type:** `application/json`

**Request Body:** same shape as register — `{ "email": string, "password": string, "next"?: "/profil" }`.

**Response:** HTML fragment.
- Success: 200, sets `tb_access_token` cookie, `HX-Redirect: /submit` (`/profil` when `next` is `"/profil"`).
- Failure: 400, HTML error toast (`"Email/password salah"` or the Zod message); 429 after 5 tries in a
  minute from one address, before any password is checked.

**Side effects:** None beyond the cookie.

---

### POST /api/auth/forgot

Public, 5 per minute per IP. Mails a password-reset link. Only when the `GMAIL_USER` and
`GMAIL_APP_PASSWORD` secrets are set
(otherwise this route and the `/lupa-password` page answer 404, and *Masuk* shows no link).

**Request Body:** `{ "email": string }`

**Response:** HTML fragment. 200 with the same text whether or not the address has an account, and the
mail is sent after the response; 400 for an invalid address; 429 over the limit. One mail a minute per
address (in memory, per Worker instance).

**Side effects:** One mail through Gmail's SMTP server when the account exists. The link is
`/reset-password?token=…`, valid 30 minutes and until the password changes. No table: the token is
signed over the current password hash with a key derived from `ADMIN_SESSION_SECRET`.

---

### POST /api/auth/reset

Public, 10 per minute per IP. Sets a new password with the link's token.

**Request Body:** `{ "token": string, "password": string }` (password: 8 to 200 characters)

**Response:** HTML fragment. 200 + `HX-Redirect: /login?reset=1`; 400 for a short password or a link
that is old, changed or already used.

**Side effects:** Updates `users.password_hash` (also the Android app's password) and deletes the
account's `sessions`.

---

### POST /api/auth/logout

Public (no auth required to call). Clears the contributor session.

**Request Body:** none.

**Response:** 200, empty body, clears `tb_access_token`, `HX-Redirect: /`.

A `GET /api/auth/logout` variant also exists for plain-link logout — same cookie-clear effect, responds with a redirect instead of an HTMX header.

---

### POST /api/upload

Contributor-only (requires `tb_access_token`), rate-limited. Uploads a workshop photo, resizes
it server-side, and stores it in the `tambalban-workshops` R2 bucket.

**Rate limit:** 10 requests / 60 seconds / IP.

**Content-Type:** `multipart/form-data`

**Request Body:**
| Field | Type | Constraints |
|---|---|---|
| `file` | file | `image/jpeg`, `image/png`, or `image/webp`; max 5MB before resize |

Server-side: the image is downscaled so its longest edge is at most 1600px and re-encoded to
WebP before upload — the stored file is always smaller than the original.

**Example Request:**
```
POST /api/upload
Content-Type: multipart/form-data; boundary=...

--...
Content-Disposition: form-data; name="file"; filename="bengkel.jpg"
Content-Type: image/jpeg

<binary>
--...--
```

**Example Response (200):**
```json
{ "url": "https://tambalban-web.antsf.workers.dev/images/workshops/3f9c1a2e-....webp" }
```

Note the returned URL is on this Worker's own domain (`GET /images/:bucket/:key`), not R2's
`pub-*.r2.dev` domain — that domain is intercepted by an Indonesian carrier's content filter
and never used for public asset URLs in this app.

**Error Responses:**
| Status | Reason |
|--------|--------|
| 400 | `{ "error": "Invalid content type" }` / `{ "error": "No file" }` / `{ "error": "Format tidak didukung. Gunakan JPG, PNG, atau WebP." }` / `{ "error": "Ukuran maksimal 5MB." }` / `{ "error": "Gambar tidak valid atau rusak..." }` |
| 401 | `{ "error": "Harus masuk" }` — no contributor session |
| 429 | `{ "error": "Terlalu banyak permintaan" }` |
| 500 | `{ "error": "Gagal mengunggah foto. Coba lagi nanti." }` — R2 upload failed (message is opaque, not the raw error) |

**Side effects:** Writes a file to the `tambalban-workshops` R2 bucket. The returned URL is
meant to be submitted as `image_url` in a subsequent `POST /api/submissions` call — uploading
a photo does not by itself attach it to any workshop.

---

### POST /api/submissions

Contributor-only, rate-limited. Submits a new workshop for admin review. Lands in `tambal_ban`
with `source='user'`, `verified=false` — **invisible to the public** until an admin publishes it.

**Rate limit:** 5 requests / 60 seconds / IP.

**Content-Type:** `application/json`

**Request Body:**
| Field | Type | Constraints |
|---|---|---|
| `name` | string | required, 2-200 chars |
| `lat`, `lon` | number | required, **Indonesia bounds**: lat -11..6, lon 95..141 |
| `address`, `city`, `province`, `district`, `phone`, `whatsapp`, `website`, `instagram`, `opening_hours` | string | optional |
| `image_url` | string | optional, must be an http(s) URL |
| `phone_is_whatsapp` | boolean, or `"true"` / `"false"` | optional; when true, `phone` is also saved as `whatsapp` |
| `motorcycle_tyres`, `car_tyres`, `truck_tyres`, `tubeless_repair`, `vulcanizer`, `balancing`, `spooring`, `roadside_service` | boolean | optional, default `false` |

An empty `city` or `province` is looked up from the pin (rounded to 3 decimals) before saving, along
with an empty `district`; if that fails, the entry is saved without them.

`website` and `image_url` are rejected if they aren't plain `http://`/`https://` URLs (e.g. a
`javascript:` URI is rejected at this validation step, before it ever reaches the database).

**Example Request:**
```json
POST /api/submissions
{
  "name": "Tambal Ban Jaya Motor",
  "lat": -6.9147,
  "lon": 107.6098,
  "city": "Bandung",
  "phone": "081234567890",
  "opening_hours": "07:00-21:00",
  "motorcycle_tyres": true,
  "tubeless_repair": true
}
```

**Response:** HTML fragment.
- Success: 200, `HX-Redirect: /profil?submitted=1`, where a notice says the entry waits for review.
- Failure: HTML error toast.

**Error Responses:**
| Status | Reason |
|--------|--------|
| 400 | Malformed JSON, or a Zod validation failure (e.g. out-of-Indonesia coordinates, name too short) |
| 401 | `"Harus masuk dulu untuk menambah."` — no contributor session |
| 429 | `"Terlalu banyak kiriman. Coba lagi nanti."` |
| 502 | `"Gagal menyimpan kiriman. Coba lagi nanti."` — insert failed (message is opaque) |

**Side effects:** Inserts one row into `tambal_ban`. `source`, `verified`, and `user_id` are
always server-set from the session (`'user'`, `false`, the logged-in user's D1 id) — a client
cannot override any of them. D1 has no RLS/trigger equivalent, so this is enforced directly
in the route handler (`lib/d1.ts`'s `insertWorkshopD1`), not the database.

---

### POST /api/admin/login

Public endpoint, rate-limited; answers 403 while the shared password is off. Authenticates the shared admin password and issues a signed
session cookie.

**Rate limit:** 5 attempts / 60 seconds / IP (brute-force guard), checked before the password
comparison.

**Content-Type:** `application/json`

**Request Body:** `{ "password": string }` (1-200 chars)

**Response:** HTML fragment.
- Success: 200, sets `tb_admin_session` cookie, `HX-Redirect: /admin`.
- Failure: 401, HTML error toast `"Password salah."`.

---

### GET /api/admin/logout

Clears the admin session cookie. Does not require an active session to call.

**Response:** redirects to `/admin/login`.

---

### GET /api/admin/submissions

Admin-only. Lists unverified user submissions for the review queue.

**Auth:** requires `isAdmin()` — the route's own check is the real security boundary (the
`/admin` page's redirect to `/admin/login` is UX only, not the gate).

**Response (200):** bare array of unverified submissions (`source='user'`, `verified=false`),
oldest first:
```json
[
  {
    "id": "8f14e45f-ceea-4d81-b8b7-1c1b6a0b2c3d",
    "name": "Tambal Ban Jaya Motor",
    "lat": -6.9147,
    "lon": 107.6098,
    "address": null,
    "city": "Bandung",
    "province": null,
    "district": null,
    "phone": "081234567890",
    "whatsapp": null,
    "opening_hours": "07:00-21:00",
    "user_id": "3a1b2c3d-4e5f-6789-abcd-ef0123456789",
    "created_at": "2026-08-24T14:02:00.000Z"
  }
]
```

**Error Responses:**
| Status | Reason |
|--------|--------|
| 401 | `{ "error": "Unauthorized" }` |
| 502 | `{ "error": "Gagal memuat" }` |

**Side effects:** None. Reads D1 directly (`source='user' AND verified=0`) — D1 has no RLS, so
there's no separate "admin-only" credential the way Supabase's service-role key was; the
`isAdmin()` cookie check above is the entire access boundary.

---

### GET /api/admin/workshops

Admin-only. Filtered, paginated list of **all** `tambal_ban` rows (verified and unverified).

**Query Parameters:**
| Parameter | Type | Description |
|---|---|---|
| `search` | string | matched against name/address/city |
| `verified` | `"true"` \| `"false"` | filter by publish state |
| `filter` | `"belum-tayang"` \| `"tanpa-nomor"` \| `"tanpa-foto"` \| `"alamat-kosong"` | not published; no phone and no WhatsApp; no photo; no address |
| `source` | `"user"` \| `"osm"` | filter by provenance |
| `limit` | number | 1-500, default 100 |
| `offset` | number | default 0 |

**Response:** **HTML table rows** (consumed by the `#data-list` HTMX swap), not JSON.

**Error Responses:**
| Status | Reason |
|---|---|
| 401 | `{ "error": "Unauthorized" }` |
| 400 | `{ "error": "Parameter tidak valid" }` |
| 502 | `{ "error": "Gagal memuat" }` |

---

### POST /api/admin/submissions/:id/publish

Admin-only. Makes one `tambal_ban` row public: sets `verified=true` and stamps `verified_at`.
Reverted by `POST /api/admin/workshops/:id/unpublish`.

**Path Parameter:** `id` — must be a valid UUID; a malformed ID is rejected with 400 before any
database call.

**Query Parameter:** `next` — sent by the review queue. The response is then an empty body with
`HX-Location` to `/admin?id=<next>&done=published` (or `/admin?done=published` if `next` is not a UUID).

**Idempotent:** publishing again just re-stamps `verified_at`, so a double-click is harmless.

**Response:** 200. Without `next`: HTML success toast plus the updated row of the Data table
(out-of-band).

**Error Responses:**
| Status | Reason |
|---|---|
| 401 | `{ "error": "Unauthorized" }` |
| 400 | `{ "error": "Invalid ID" }` — `id` isn't a UUID |
| 502 | HTML error toast — the underlying update failed |

---

### POST /api/admin/submissions/:id/remove

Admin-only. Permanently deletes one `tambal_ban` row. **Destructive and irreversible through
the app** — the admin UI shows a confirm sheet before this fires.

**Path Parameter:** `id` — must be a valid UUID; malformed IDs are rejected with 400.

**Query Parameter:** `next` — as for publish, with `done=deleted`.

**Idempotent:** removing an already-removed row is a no-op (no matching row, no error).

**Response:** 200, empty body (with `next`: plus `HX-Location`).

**Error Responses:** same shape as publish — 401 unauthorized, 400 invalid ID, 502 on DB failure.

---

### POST /api/admin/workshops/:id

Admin-only. Saves the edit form at `/admin/workshops/:id/edit`; with `publish` = `"1"` it also
publishes, in the same statement.

**Content-Type:** `application/json`

**Request Body:** the fields and limits of `POST /api/submissions` **without** `image_url`, plus
`remove_image` (boolean) and `publish` (`"0"` \| `"1"`, default `"0"`). `source`, `user_id`,
`verified` and `image_url` in the body are ignored: a photo can only be removed.

**Query Parameter:** `next` — the submission to open after publishing from the queue.

**Response:** 200, empty body with `HX-Location`: back to the queue for a waiting user submission,
otherwise to `/admin/data`.

**Error Responses:**
| Status | Reason |
|---|---|
| 401 | `{ "error": "Unauthorized" }` |
| 400 | `{ "error": "Invalid ID" }`, or an HTML error toast naming the invalid field |
| 404 | HTML error toast — no such workshop |
| 502 | HTML error toast — the update failed |

---

### POST /api/admin/workshops/:id/unpublish

Admin-only. Sets `verified=false`: the workshop leaves the public map, the public API and the
Android app. Nothing is deleted; a user submission returns to the review queue.

**Response:** 200, HTML success toast plus the updated row of the Data table (out-of-band).

**Error Responses:** same shape as publish.

---

### POST /api/admin/bulk/publish

Admin-only. Publishes multiple rows in one call — the queue's "select all" bulk action.

**Content-Type:** `application/json`

**Request Body:** `{ "ids": string[] }` — any entry that isn't a valid UUID is silently dropped
before the database call, not rejected as a whole-request error.

**Response:** HTML success toast stating how many were published, e.g. `"3 kiriman
diterbitkan."`.

**Error Responses:**
| Status | Reason |
|---|---|
| 401 | `{ "error": "Unauthorized" }` |
| 400 | `{ "error": "No IDs" }` — the list was empty, or every entry was invalid |
| 502 | HTML error toast |

---

### POST /api/admin/bulk/remove

Admin-only. Same contract as bulk publish, but deletes the given rows.

**Request Body:** `{ "ids": string[] }`

**Response:** HTML success toast, e.g. `"3 kiriman dihapus."`.

**Error Responses:** same shape as bulk publish.

---

### POST /api/workshops/:id/changes

Contributor-only. Suggests a change to a published workshop (F5, *Lengkapi atau perbarui data*). Used by
the form at `/workshops/:id/usul`; the public data does not change until an admin applies it.

With `"kind": "location"` it reports a wrong pin instead (form at `/workshops/:id/usul/lokasi`): body
`{ kind, lat, lon, note? }`, inside Indonesia and at least 5 m from the published point, or 400.
With `"kind": "closed"` (`{ kind, state: "closed"|"moved"|"unsure", note? }`, form at `…/usul/tutup`) or
`"kind": "duplicate"` (`{ kind, other_id, note? }`, `other_id` published and within 200 m, form at
`…/usul/ganda`) it files a report.

**Rate limit:** 5 requests / 60 seconds / IP.

**Request Body:** JSON with any of `name` (required, 2-200 chars), `address`, `phone`, `opening_hours`,
`image_url`, the eight service booleans, `phone_is_whatsapp` and `note` (up to 500 chars).

- Only what differs from the published workshop is stored; an emptied field proposes removing it.
- `phone_is_whatsapp` ticked proposes the phone number as WhatsApp; unticked removes a WhatsApp number
  that was the same as the phone.
- `image_url` must be a photo returned by `POST /api/upload`.
- One open request per user per workshop per kind: a new one replaces the old one.

**Response:** 200, HTML success toast, `HX-Redirect: /profil?usulan=1`.

**Error Responses:**
| Status | Reason |
|---|---|
| 400 | Invalid input or ID, a photo this site did not store, or *"Belum ada yang diubah."* |
| 401 | No contributor session |
| 404 | No published workshop with this ID |
| 429 | Rate limit |
| 502 | Storage failed (message is opaque) |

---

### POST /api/admin/changes/:id/apply

Admin-only. Writes the ticked fields of a change request to the workshop. In one batch it updates
`tambal_ban`, records the old values in `audit_log`, and marks the request `applied`, or
`partially_applied` when something was left unticked. A location request takes no `apply_` fields: it
writes `lat` and `lon`, plus `city`, `district` and `province` when Nominatim names them. A report
unpublishes (`verified = 0`): the workshop itself for `closed`; for `duplicate` the one named in `target`
(the reported workshop or `other_id`, else 400).

**Request Body:** JSON with `apply_<field>` for each ticked field: `name`, `address`, `phone`,
`whatsapp`, `opening_hours`, `services`, `image_url`.

**Query Parameter:** `next`, as for publish; the redirect carries `done=applied`.

**Error Responses:**
| Status | Reason |
|---|---|
| 400 | Invalid ID, or nothing ticked |
| 401 | `{ "error": "Unauthorized" }` |
| 409 | Already decided, or replaced by a newer request |
| 502 | Update failed |

---

### POST /api/admin/changes/:id/reject

Admin-only. Closes a change request and leaves the workshop as it was. Body: an optional `reason`
(cut at 500 characters), shown to the sender on Profil. `next` and errors as for apply (`done=rejected`).

---

### Suggestions for the Android app (`/api/v2`, bearer token)

| Route | Does |
|---|---|
| `POST /api/v2/workshops/:id/changes` | Same body and rules as `POST /api/workshops/:id/changes`; `201 { id }`, errors `{ error }` |
| `GET /api/v2/me/changes` | The caller's requests, newest first: `id, kind, workshop_id, name, verified, status, decision_note, note, payload, created_at` |
| `GET /api/v2/workshops/:id/twins` | Public. Published workshops within 200 m: `id, name, lat, lon, meters` |

A photo is uploaded first with `POST /api/v2/upload/workshop`. The data form is sent whole: a field
left out proposes emptying it.

---

### `near` and `limit` on the workshop lists

`GET /api/workshops` and `GET /api/v2/workshops` also take `near=lat,lon` (closest first, each with
`distance_m`, at most `limit`, default 200) and `limit` (1-200). The header `X-Truncated: true` means
there were more. Without either, the answer is what it was (at most 1000 rows).

---

### Admin actions added for moderation (web only)

Admin cookie required (an `admin` account, or the shared password). HTML fragments for HTMX.

| Route | Does |
|---|---|
| `POST /api/admin/submissions/:id/reject` | Rejects a submission, keeping the row (migration 0005). |
| `POST /api/admin/workshops/:id/close` | Marks a workshop closed (migration 0005). |
| `POST /api/admin/riwayat/:id/revert` | Puts one history entry's old values back; 409 if written since. |
| `POST /api/admin/merge/:keep/:drop` | Merges a duplicate into `keep`; 409 unless both are published. |

Pages: `/admin/riwayat`, `/admin/kualitas`; `/admin?jenis=baru|data|pin|tutup|ganda` filters the queue.

---

## HTML Pages (not API, served by the same worker)

`/`, `/daftar` (`?q=` words over name, address or area; `saring=telepon,jam`; `dekat=lat,lon`, rounded to
3 decimals; lists nothing without one of them; 50 rows), `/daftar/hasil` (the rows alone, not cached,
for the page script), `/profil` (signed in, otherwise
`/login?next=/profil`), `/workshops/:id/usul` (the suggestion form, signed in, otherwise
`/login?next=/workshops/:id/usul`; 404 unless the workshop is published), `/workshops/:id/usul/lokasi`, `…/tutup` and `…/ganda` (the same rules), `/login`, `/register`, `/submit` (`?name=` prefills the name), `/offline`, `/admin/login`, `/admin`, `/admin/data`,
`/admin/workshops/:id/edit`, `/admin/users`, `/admin/reviews`, `/workshops/:id`, `/sitemap.xml` — server-rendered HTML consumed by a browser,
reading and writing through the API routes documented above. `/sw.js` is the service worker.
