# Product spec v2: TambalBan Web as the source of truth

Status: **Draft v2** (2026-12). Supersedes [`../../SPEC.md`](../../SPEC.md) for new work.
Flows: [`flows.md`](flows.md). Plan: [`../plan/refresh-plan.md`](../plan/refresh-plan.md).

## 1. Problem

Someone with a flat tyre needs the nearest open tyre-repair shop (*tambal ban*) now, usually on a
phone, often on mobile data. The data that answers this is thin: of 441 published workshops
(production, 2026-12-19) only 15 have a province, 37 a city, 149 a phone number and 0 a WhatsApp
number. One row has opening hours typed into the province field.

TambalBan Web is the **system of record** for this data. The Android app
([antsf/tambalban](https://github.com/antsf/tambalban)) reads and writes it through `/api/v2`.
The web app must therefore do three jobs well:

1. **Find**: get a driver to a nearby workshop with a call or a route in as few taps as possible.
2. **Improve**: make it easy for anyone who knows a workshop to add or correct it.
3. **Moderate**: let admins accept, reject or roll back every change, with a record of who did what.

## 2. Users

| User | Situation | Needs |
|---|---|---|
| **Driver** (anonymous) | Stranded, stressed, one hand, weak signal | Nearest first, distance, call, route. No login. |
| **Contributor** (logged in) | Knows a workshop, or just used one | Add a workshop or correct one in under a minute |
| **Admin** (logged in, admin role) | Reviews the queue a few times a week | See what changed, decide per field, undo mistakes |
| **App developer / contributor to this repo** | Builds against the API | Stable, documented contract |

Workshop owners claiming their listing is **out of scope** for v2 (see §8).

## 3. Principles

- **Honest data.** Never invent distance, opening status, ratings or contact details. Missing data is
  shown as missing, with a way to fill it in.
- **Nothing goes live unreviewed.** Every new workshop and every change passes moderation.
- **Nothing is lost.** Rejecting, closing and merging keep the data; every decision is in the audit log and
  can be reverted.
- **Fast on a bad connection.** Server-rendered HTML, small JS, no client framework.
- **Indonesian first.** UI copy is Bahasa Indonesia. Code, docs and API are English.

## 4. Features

IDs are referenced by flows, the plan and pull requests.

### Find

- **F1 Nearest first.** "Cari di sekitar saya" asks for location only on tap. Results are sorted by
  straight-line distance and say so. Without location, search by place or name.
- **F2 Map with clustering.** Markers cluster at low zoom. Data loads per viewport (bounding box) with a
  hard limit and an explicit "zoom in to see more" state, never a silent cut-off.
- **F3 Workshop detail.** Photo and map, distance (if location is known), call / route / copy address,
  opening hours, services and source. Only filled details are shown, then a **completeness meter**
  (filled of 6: address, phone, WhatsApp, opening hours, services, photo) names what is missing.

### Improve

- **F4 Add a workshop.** Pin on map or geocoded address. City and province are filled from the pin
  (reverse geocoding), not typed. Before submit, warn if a published workshop is within 100 m.
- **F5 Suggest a change.** Four kinds: *fill or update data*, *pin is wrong*, *workshop closed*,
  *duplicate*. Login required (traceable). Photos go to R2.

### Moderate

- **F6 Unified queue.** New workshops, change requests, closure reports and duplicate suspects in one
  queue, oldest first, filterable by kind.
- **F7 Field-level review.** For a change request the admin sees *current vs proposed* per field and
  applies only the ticked fields. Contributor track record is shown (submitted / accepted).
- **F8 Status instead of delete.** A workshop is `pending`, `published`, `rejected` or `closed`.
  Admins can unpublish. Closing hides from the map but keeps the row.
- **F9 Audit log.** Every admin decision and every data change records actor, time, entity, before and
  after. Admins can revert a change from the log.
- **F10 Data quality view.** Lists of published workshops missing city, phone, hours or photo, and
  suspected duplicates, so gaps can be worked through.

### Platform

- **F11 Own domain.** Serve web and API from a domain we control. `*.workers.dev` is blocked by at least
  one Indonesian carrier (XL, DNS-level, verified 2026-12-19). See
  [ADR 0001](../decisions/0001-custom-domain.md).
- **F12 Admin accounts.** Admin is a role on a normal user account instead of one shared password, so
  the audit log can name a person. See [ADR 0003](../decisions/0003-admin-role-accounts.md).

## 5. Data model (D1)

D1 is canonical ([ADR 0002](../decisions/0002-d1-is-canonical.md)). Changes to
`worker/migrations/d1/0001_init.sql`:

**`tambal_ban`**: add

| Column | Type | Notes |
|---|---|---|
| `status` | TEXT NOT NULL, `pending` \| `published` \| `rejected` \| `closed` | Replaces `verified` as the state. Backfill: `verified=1` → `published`, else `pending`. |
| `closed_at` | TEXT NULL | Set when closed |

`verified` stays and is kept equal to `status = 'published'` until the Android app reads `status`.
Then it is dropped in a later migration.

**`change_requests`** (new)

| Column | Type | Notes |
|---|---|---|
| `id` | TEXT PK | |
| `workshop_id` | TEXT FK → tambal_ban | |
| `user_id` | TEXT FK → users | Never client-supplied |
| `kind` | `update` \| `location` \| `closed` \| `duplicate` | |
| `payload` | TEXT (JSON) | Proposed fields only, validated by kind. `duplicate` holds `other_id`. |
| `note` | TEXT NULL | Free text, max 500 chars |
| `status` | `pending` \| `applied` \| `partially_applied` \| `rejected` | |
| `decided_by`, `decided_at`, `decision_note` | | Set on decision |
| `created_at` | TEXT | |

**`audit_log`** (new, append-only)

`id, actor_id, actor_kind (user|admin|system), action, entity, entity_id, before JSON, after JSON, created_at`.

**`users`**: add `role` (`user` \| `admin`, default `user`).

Contributor track record is computed by query, not stored.

## 6. API

All current routes keep working until the Android app has moved. New and changed behaviour:

| Route | Change |
|---|---|
| `GET /api/workshops`, `GET /api/v2/workshops` | Require a bounding box **or** `near=lat,lon`. Add `limit` (max 200) and `truncated: true` when more exist. With `near`, results include `distance_m` and are sorted by it. |
| `POST /api/v2/workshops/:id/changes` | New. Create a change request (F5). Session required. |
| `GET /api/v2/me/changes` | New. A contributor's own requests and their status. |
| `GET /api/v2/admin/queue` | New. Unified queue (F6), filter `kind`. |
| `POST /api/v2/admin/changes/:id/apply` | New. Body lists the fields to apply (F7). |
| `POST /api/v2/admin/workshops/:id/status` | New. Publish, reject, close, unpublish (F8). |
| `POST /api/v2/admin/audit/:id/revert` | New (F9). |

`api.md` is updated in the same pull request as each route.

## 7. Non-functional requirements

| Area | Requirement |
|---|---|
| Reach | Works on XL, Telkomsel, Indosat and Tri mobile data (F11). |
| Performance | Home page HTML + CSS + first-party JS under 150 KB compressed; first results within 2.5 s on a throttled "Fast 4G" profile. |
| Accessibility | WCAG 2.2 AA. Keyboard and screen-reader usable. Touch targets ≥ 44 px. See the design system. |
| Privacy | The location prompt appears only on tap; a permission already granted may be read without one (Daftar and workshop pages). The position is rounded to 3 decimals (~100 m) before it leaves the device, and never stored or logged. |
| Security | Server sets `user_id`, `status` and `source`; clients never do. Rate limits on every write. Admin actions need the admin role. |
| Data licence | OSM-derived rows are ODbL: keep attribution on every page that shows them; any bulk export stays ODbL. |
| Browsers | Last 2 versions of Chrome Android, Safari iOS, Chrome, Firefox, Edge. |

## 8. Out of scope for v2

Workshop owner claims; ratings redesign; payments or bookings; languages other than Indonesian;
push notifications; a public bulk data export (needs a licensing decision first).

## 9. Open questions

1. Domain name (F11). Needed before the next Android release.
2. Should closure reports be allowed without login, to lower friction? Default: no (traceability).
3. Do two independent closure reports auto-hide a workshop before admin review? Default: no.
4. How long do we keep `rejected` rows and their photos?
