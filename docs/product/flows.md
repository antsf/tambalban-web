# User and admin flows

Status: **Draft v2**. Feature IDs (F1…) refer to [`spec.md`](spec.md). Screens are in the design
prototype (see [`../design/handoff.md`](../design/handoff.md)).

Every screen in a flow must handle these states: **loading, empty, error (with retry), offline,
permission denied** where it applies. They are listed per flow only when they differ.

## 1. Find the nearest workshop (F1, F2)

1. Driver opens `/`. Above the map: heading, **Pakai lokasi saya** (primary), search field.
2. Tap **Pakai lokasi saya** → browser permission prompt.
   - Granted: coordinates rounded to 3 decimals → `GET /api/workshops?near=…&limit=20`.
   - Denied or unavailable: notice *"Lokasi tidak bisa dipakai. Cari nama kota atau jalan."*, focus moves
     to the search field. No retry loop.
3. List shows up to 20 results sorted by distance: number, name, address (or *Alamat belum ada*),
   distance, service tags, **Telepon** (if a phone exists, else *Nomor belum ada · Lengkapi* → F5) and
   **Rute** (opens the device's maps app with the coordinates).
4. The map shows the same numbered markers and the user's position. Panning loads by bounding box.
5. **Tampilkan lebih jauh** fetches the next page. If the API returns `truncated`, the map says
   *"Perbesar peta untuk melihat semua bengkel"*.

Edge cases: no results within the area → *"Belum ada bengkel tercatat di sini"* plus **Tambah
bengkel**. Location far outside Indonesia → treat as no location.

## 2. View a workshop (F3)

1. From a list row, marker popup or a shared link `/workshops/:id`.
2. Shows: map with pin, distance (only if location is known this session), status badges
   (*Terverifikasi admin*, source), name, address, actions (**Telepon**, **Rute**, **Salin alamat**),
   details (hours, phone, WhatsApp, photo, services), completeness meter, **Usulkan perubahan**,
   *Laporkan tutup atau lokasi salah*, *Ditambahkan … · diperbarui …*.
3. Each missing detail reads *Belum ada data · bantu lengkapi* and links to F5 with that field
   preselected.
4. A `closed` workshop returns 410 with *"Bengkel ini sudah tutup"* and nearby alternatives.
   A `pending` or `rejected` one returns 404, except to its own submitter and admins.

## 3. Add a workshop (F4)

1. `/submit`. Not logged in → login, then back to the form with nothing lost.
2. Place the pin (map tap, **Pakai lokasi saya**, or address search). City and province fill in from
   the pin and are shown read-only.
3. If a published workshop is within 100 m: warning card with its name and **Ini bengkel yang sama**
   (switches to F5 for that workshop) or **Bukan, lanjutkan**.
4. Name (required), phone, WhatsApp, hours, services, photo (optional).
5. Submit → row with `status = pending`, `source = user`. Confirmation: *"Terima kasih. Admin akan
   memeriksa sebelum tampil di peta."* Link to *Kiriman saya*.

## 4. Suggest a change (F5)

1. From a workshop detail page: **Usulkan perubahan** or a *bantu lengkapi* link. Login required.
2. Choose the kind:
   - **Lengkapi atau perbarui data**: fields prefilled with current values; only changed fields are sent.
   - **Lokasi pin salah**: draggable pin; shows distance moved.
   - **Bengkel sudah tutup**: permanently closed / moved / not sure.
   - **Ini data ganda**: pick the other workshop from those within 200 m.
3. Optional note (≤ 500 chars) and photo.
4. Submit → `change_requests` row, `status = pending`. Nothing on the public page changes yet.

Rule: one open request per user per workshop per kind. A second one replaces the first.

## 5. Moderate (F6–F9)

**Built today (new workshops only).** `/admin` lists waiting user submissions, oldest first, beside a
review panel (narrow screens: list, then review). The panel warns about a published workshop within
100 m and shows the photo, a map with that workshop, and every field. Actions: *Setujui & tayangkan*,
*Edit dulu* (all fields, pin, services, remove the photo; then *Simpan & tayangkan* or *Simpan saja*)
and *Hapus permanen*; after a decision the next submission opens. `/admin/data` lists every workshop
with the filters *Belum tayang, Tanpa nomor, Tanpa foto, Alamat kosong* and by source; *Batalkan
terbit* takes one off the map (data kept, *Tayangkan* puts it back). An edit overwrites the old values:
there is no history yet. The rest of this section is the target (M4, M5a, M5).

1. Admin opens `/admin` → unified queue, oldest first, filter chips with counts.
2. Selecting an item opens the review panel:
   - Warnings first (nearby duplicate, repeated closure reports, large pin move).
   - Map comparing old (orange) and new (green) positions where relevant.
   - Submitter and their track record.
   - **Current vs proposed** table with a checkbox per field (F7).
3. Actions depend on kind:

| Kind | Accept | Reject | Other |
|---|---|---|---|
| New workshop | *Setujui & tayangkan* → `published` | *Tolak* → `rejected` | *Edit dulu* |
| Update / location | *Terapkan yang dicentang* | *Tolak* | *Edit dulu* |
| Closed | *Tandai tutup* → `closed` | *Tetap tayang* | |
| Duplicate | *Gabungkan* (choose surviving values) | *Bukan ganda* | |

4. Every decision writes `audit_log` (before/after) and sets `decided_by`. Rejections may carry a
   reason the contributor sees in *Kiriman saya*.
5. From **Riwayat** an admin can revert any entry; the revert is itself logged.

## 6. State machines

### Workshop

```mermaid
stateDiagram-v2
  [*] --> pending: contributor submits
  [*] --> published: OSM import
  pending --> published: admin approves
  pending --> rejected: admin rejects
  published --> closed: admin accepts closure
  published --> pending: admin unpublishes
  closed --> published: admin reopens
  rejected --> pending: admin reconsiders
```

### Change request

```mermaid
stateDiagram-v2
  [*] --> pending: contributor submits
  pending --> pending: same user resubmits (replaces)
  pending --> applied: all fields applied
  pending --> partially_applied: some fields applied
  pending --> rejected: admin rejects
```

### Applying a change (server)

```mermaid
sequenceDiagram
  participant A as Admin
  participant W as Worker
  participant D as D1
  A->>W: POST /api/v2/admin/changes/:id/apply {fields}
  W->>W: check admin role, validate fields against kind
  W->>D: batch: read workshop, update chosen fields,<br/>update change_request, insert audit_log
  D-->>W: ok (all or nothing)
  W-->>A: updated workshop + request status
```
