# User and admin flows

Status: **Draft v2**. Feature IDs (F1…) refer to [`spec.md`](spec.md). Screens are in the design
prototype (see [`../design/handoff.md`](../design/handoff.md)).

Every screen in a flow must handle these states: **loading, empty, error (with retry), offline,
permission denied** where it applies. They are listed per flow only when they differ.

## 1. Find the nearest workshop (F1, F2)

1. Driver opens `/`: the map, a search field, and **Cari di sekitar saya**, the only yellow button.
2. Tap **Cari di sekitar saya** → browser permission prompt.
   - Granted: the map centres on the position rounded to 3 decimals and loads its bounding box
     (`GET /api/workshops?minLat=…`), zooming out until there are 5 results or zoom 9. Distances are
     measured on the device from the exact position, which is never sent.
   - Otherwise **Kamu di mana?** with the search field and Jakarta, Surabaya, Bandung and Semarang.
     The notice and the button depend on the cause, and there is no button that cannot work:
     - permission can still be asked: *"Lokasi tidak bisa dipakai."* and **Izinkan lokasi**;
     - blocked: *"Lokasi diblokir di peramban. Buka pengaturan situs, izinkan Lokasi, lalu muat ulang."*;
     - GPS failed or timed out: *"Lokasi tidak ditemukan."* and **Coba cari lokasi lagi**;
     - outside Indonesia or no geolocation: the reason, no button.
3. Results, closest first (straight line, and the list says so). The nearest is selected, with **Rute**
   (yellow) and **Detail**; the other rows have **Rute**. Tapping a row or a marker selects it. Panning
   or zooming the map loads the new area.
4. Markers have no numbers: a number counts a cluster. The selected marker is larger and ringed.
5. The Android app is offered, never forced (design-system.md): × puts the offer away for 30 days.

### Search

- From 2 characters, typing lists matching workshops (name, address or area; *jl* matches *jalan*)
  with their distance, then **Cari "…" sebagai alamat atau kota** (`GET /api/geocode`, only when
  pressed: it allows 10 requests a minute).
- No match: **Belum tercatat**, with **Cari di sekitar saya**, the address search, and **Tambah
  bengkel ini** (`/submit` with the name filled in).
- On a phone the search takes the whole screen; **Tutup pencarian** or Escape returns to the map.

Edge cases: nothing in the area → *"Belum ada bengkel tercatat di area ini. Geser peta atau cari nama
kota."* A failed load says so, offers **Coba lagi** and keeps the previous results.

### List (`/daftar`, the *Daftar* tab on phones)

- Nothing is listed until there is a position, a word or a filter. When the browser already allows
  location, the closest 50 are listed at once, without a prompt. Otherwise **Cari di sekitar saya**
  (yellow), the four cities and the search field.
- A row: distance post (when measuring from a point), name, address or area, then the photo or an
  arrow. Sorted by distance (by name without a point); the line above says how far the list reaches.
- **Bisa ditelepon** (phone or WhatsApp) and **Ada jam buka** narrow the list.
- Typing filters by every word over name, address and area; **Cari "…" sebagai alamat atau kota**
  measures from that place instead. Nothing found: **Belum tercatat** and **Tambah bengkel** with the
  name filled in.
- **+ Tambah** floats above the tabs and steps aside while the list's own *Tambah bengkel* is visible,
  or an ad.
- With ads on, one sits after the sixth row, also once the rows are sorted by distance.

## 2. View a workshop (F3)

1. From a list row, a search result or a shared link `/workshops/:id`.
2. Shows the photo, with a small map below the details, or without a photo the map on top. Then the
   name; the distance, marked *Jarak garis lurus*, when the position is already known or the browser
   already allows reading it (no prompt); *Sumber: OpenStreetMap* or *Sumber: kontributor*; and only the
   details that are filled (address or area, phone, WhatsApp, hours, website, Instagram, services).
   A street address has **Salin alamat** under it.
3. The actions stick to the bottom: **Telepon** (yellow) and **Rute**. Without a phone number WhatsApp
   is the yellow one; without either, **Tunjukkan rute** is. Nothing else is yellow.
4. Missing data is counted and named once: *"Data terisi 4 dari 6. Belum ada data: WhatsApp dan
   foto."* with a bar; a complete one says *"Data terisi 6 dari 6."* **Bantu
   lengkapi**, **Tambah foto** and *Laporkan tutup atau lokasi salah* appear with change requests (F5).
5. From 960 px the details are a column beside the map, which also shows the workshops around;
   **Kembali ke N bengkel** goes back to the list it came from.
6. A `closed` workshop returns 410 with *"Bengkel ini sudah tutup"* and nearby alternatives.
   A `pending` or `rejected` one returns 404, except to its own submitter and admins.

## 3. Add a workshop (F4)

1. `/submit`. Not logged in → login, then back to the form with nothing lost. A forgotten password:
   **Lupa password?** on *Masuk* mails a one-use link (30 minutes) to set a new one.
2. Step 1, the pin: move the map until the pin is on the workshop (drag, tap, **Pakai lokasi saya**,
   or an address search, which needs no dragging). A position counts only at street zoom. A location
   or address that answers after the next action (map, search, **Lanjut**, **Kirim**) is ignored.
3. If published workshops are within 100 m of the pin, up to three are named with their distance,
   nearest first: **Ya, sama** on the one meant opens its page (which offers a change, §4), **Bukan,
   lanjut** answers all those shown and continues. It is checked again on
   **Lanjut** (and when the browser's Forward returns to step 2), so it cannot be skipped by being
   fast. A check that failed is asked again, not read as "none".
4. Step 2, the details: photo first (*Foto dari seberang jalan supaya mudah dikenali*), then name,
   address, phone with *Nomor ini juga WhatsApp*, hours and services. Only the name is required. City,
   district and province come from the pin and are not typed; the street found there is shown above
   the form. *Ubah* and the browser's Back return to the pin. **Kirim** waits for the photo upload.
5. Submit → row with `verified = 0` (`status = pending` once F8 is built), `source = user`, then
   `/profil`: *"Terima kasih. Admin akan memeriksa sebelum tampil di peta."* The new entry is under
   *Kiriman saya* as *Sedang ditinjau*; later *Sudah tayang*, or *Tidak tayang* if an admin
   unpublishes it. A city or province still empty on submit is looked up from the pin by the server.

What is typed is kept in memory while you move around the site and go Back; leaving the site or
logging out clears it.

## 4. Suggest a change (F5)

**Built today (all four kinds).** The workshop page offers **Bantu lengkapi** (or
**Usulkan perubahan** when nothing is missing), and **Tambah foto** when there is no photo. Both open
`/workshops/:id/usul` after sign-in: name, address, phone with *Nomor ini juga WhatsApp*, hours,
services, a new photo and a note, prefilled with what is published, or with the sender's open request.
Only what changed is sent. **Kirim usulan** goes to Profil, where *Kiriman saya* shows *Usulan
perubahan* as *Sedang ditinjau*, *Diterapkan*, *Diterapkan sebagian* or *Ditolak* (with the reason).
*Lokasi pin salah?* (workshop page, and a link on the suggestion form) opens `/workshops/:id/usul/lokasi`:
the published spot stays marked *Lama*, the pin is dragged or the map tapped (latitude and longitude can
be typed), *Dipindah N m* follows, with an optional note and no photo. A move under 5 m is refused. There
is no *Pakai lokasi saya*: a device position is never stored exactly (spec 7). *Kiriman saya* shows
*Usulan lokasi pin*. The kind is picked by which link is used; there is no chooser screen.

*Sudah tutup?* opens `/workshops/:id/usul/tutup` (*Tutup permanen*, *Sudah pindah* or *Tidak yakin*);
*Data ganda?* opens `/workshops/:id/usul/ganda`, which lists the published workshops within 200 m and has
no button when there are none. Both take an optional note, no photo. *Kiriman saya* shows *Laporan
bengkel tutup* or *Laporan data ganda*.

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

**Built today (new workshops and all four change kinds).** `/admin` lists waiting user submissions and change
requests together, oldest first, beside a review panel (narrow screens: list, then review). A change
request shows each field as *Sekarang* and *Usulan* with a tick: **Terapkan yang dicentang** writes the
ticked ones and keeps the old values in `audit_log`; **Tolak** takes an optional reason for the sender.
A pin request has no ticks: a map shows *Lama* (orange) and *Usulan*, the distance, and a warning above
200 m. **Terapkan lokasi baru** moves the pin and looks up city, district and province for the new spot
(left as they were when the lookup fails or names nothing); the street address is not touched.
A closure report shows what the sender said (and how many closure reports wait for that workshop);
a duplicate report shows both entries on a map and asks which one to take off. **Batalkan terbit**
takes it off the map (data kept, logged; *Tayangkan* in `/admin/data` puts it back). On a closure the button is *Tandai tutup* and the public page answers 410, **Tetap tayang** or
**Bukan ganda** rejects the report. *Kualitas data* (`/admin/kualitas`) lists published pairs within 100 m and merges them: the kept entry's
blanks are filled from the other, reviews move, and the other leaves the map. Reviews do not move back on revert.
*Pilih beberapa* lists new workshops only. For a new workshop The panel warns about a published workshop within
100 m and shows the photo, a map with that workshop, and every field. Actions: *Setujui & tayangkan*,
*Edit dulu* (all fields, pin, services, remove the photo; then *Simpan & tayangkan* or *Simpan saja*)
and *Hapus permanen*; after a decision the next item opens. `/admin/data` lists every workshop
with the filters *Belum tayang, Tanpa nomor, Tanpa foto, Alamat kosong* and by source; *Batalkan
terbit* takes one off the map (data kept, *Tayangkan* puts it back). An edit made here overwrites the
old values; only applied change requests are logged, and there is no history screen yet. The rest of
this section is the target (M4, M5a, M5).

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

*Riwayat* (`/admin/riwayat`) lists the latest 100 changes. A change is reverted only while the fields it
wrote are untouched since. A deleted workshop stays in the list and cannot be brought back.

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
