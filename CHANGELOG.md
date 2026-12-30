# Changelog

All notable changes to TambalBan Web will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed
- `PATCH /api/v2/profile` changes only the fields that are sent. Saving a name in the Android app deleted
  the profile photo, and changing the photo deleted the name and phone number.

## [0.3.0] - 2026-12-28

### Security
- The shared admin password is off (`ADMIN_SHARED_PASSWORD` `"0"`): admins sign in with their own
  account. Existing shared-password sessions stop working on deploy.

### Fixed
- Admin: choosing a row or saving a decision no longer jumps the page on wide screens; "done" and
  error messages are a toast (success leaves after 4 seconds, errors until closed).

### Added
- Admin Data is paged, 20 rows a page, instead of *Muat lebih banyak*. A *Ke atas* button appears on
  long admin pages, and the review panel stays in view while the list scrolls.

### Changed
- Data, *Riwayat* and *Kualitas data* work like the review queue: cards on the left, the chosen one with
  its actions on the right (on phones, one screen each). Publish and unpublish on Data moved to that
  panel. *Pengguna* and *Ulasan* use the same cards. The bar chart on *Kualitas data* is gone; the gaps
  are chips that open the filtered Data page.

### Changed
- Data page: each filter shows how many workshops it lists; the double outline on the filter pills is
  gone, and on phones they are one row to swipe.
- *Kualitas data*: the gaps are a bar chart, largest first; duplicate candidates are compared side by
  side, same name first, with a map link.

### Fixed
- A workshop page that does not exist or is unpublished now answers 404 (it answered 200), so search
  engines drop it.

### Added
- Review queue filters by kind with counts; the sender's record (sent, accepted) beside each item.
- *Kualitas data* (`/admin/kualitas`): gaps among published workshops and pairs within 100 m, with a
  merge that fills the kept entry's blanks, moves reviews and takes the other off the map.
- *Riwayat* (`/admin/riwayat`): every admin change to a workshop is logged with who and the old values,
  and can be reverted unless something newer wrote the same field (deleting cannot be reverted).
- With migration 0005: rejecting a submission keeps it instead of deleting it, and *Tandai tutup* is on
  the edit page of a published workshop.
- Admin accounts: a signed-in user with `role = 'admin'` can use the admin pages, and decisions on
  suggestions record who made them. **Apply D1 migration `0006_admin_role.sql`**, then promote yourself:
  `npx wrangler d1 execute DB --remote --command "UPDATE users SET role='admin' WHERE email='you@…'"`.
  Email addresses are not verified, so check the account is yours before promoting it. The shared
  password still works; set `ADMIN_SHARED_PASSWORD="0"` to turn it off.
- A closure report now marks the workshop *closed*: its page answers 410 and offers the closest open
  ones. `status` and `closed_at` follow `verified` by trigger. **Apply D1 migration
  `0005_workshop_status.sql`**; until then everything works as before, without the closed state.
- `GET /api/workshops` and `/api/v2/workshops` accept `near=lat,lon` (closest first, `distance_m`) and
  `limit` (max 200), and say `X-Truncated: true` when there is more. Calls without them are unchanged.
- `/api/v2` routes for the Android app: send a suggestion of any kind, list one's own, and find the
  workshops a duplicate report may point at.
- *Sudah tutup?* and *Data ganda?* on a workshop page: report, after sign-in, that a workshop closed or
  moved, or that it is the same as another within 200 m. Nothing changes until an admin takes one off the
  map (*Batalkan terbit*, data kept) or keeps it. No migration needed.
- *Lokasi pin salah?* on a workshop page: drag the pin (or type the coordinates) after sign-in and see
  how far it moved. Admins compare the old and new spot on a map, with a warning above 200 m, and apply
  or reject. Applying also looks up city, district and province again. No migration needed.
- Suggest a change to a published workshop (*Bantu lengkapi*, *Usulkan perubahan*, *Tambah foto*):
  name, address, phone, WhatsApp, hours, services and photo, sent after sign-in. Admins see each field
  beside the current value and apply the ticked ones or reject with a reason; Profil shows the result.
  **Needs D1 migration `0004_change_requests.sql` applied before deploying.**
- *Lupa password?* on *Masuk*: a link mailed to the account's address sets a new password (30 minutes,
  one use) and signs the account out everywhere. It also works for Supabase-era accounts and for the
  Android app's sign-in. The mail goes out through a Gmail account; hidden until the `GMAIL_USER` and
  `GMAIL_APP_PASSWORD` secrets are set.
- An invitation to the Android app on the map screen: on Android phones a floating banner at first,
  then a thin bar above the map once there are results; on desktop a card with a QR code, and the code
  again in the footer. A closed banner stays closed for 30 days. Phones that are not Android and the
  installed web app see none of it, Profil's app row included.
- Places for ads after the sixth row of *Daftar*, under a workshop's details and after the third result
  beside the desktop map, each labelled *Iklan* and 320×100. Off until `ADS_ENABLED` is `"1"`; no ad
  script comes with it.
- *Tambah* has two steps. Put the pin on the workshop (published ones within 100 m are named with
  their distance, up to three: *Ya, sama* opens that one, *Bukan, lanjut* continues), then fill in the details, photo first;
  only the name is required, and one tick saves the phone number as WhatsApp too. City, district and
  province come from the pin (`GET /api/geocode/reverse`). A location or address that arrives after
  you have moved on leaves the pin alone, and sending waits for the photo to finish uploading.
- *Kiriman saya* on Profil: your entries, *Sedang ditinjau*, *Sudah tayang* or *Tidak tayang*
  (unpublished by an admin). Sending one ends there.
- Search as you type on the map: name, address or area, with distances. The address or city lookup
  runs only when pressed. Nothing found offers the nearest ones, that lookup, or adding the workshop
  with its name filled in. On phones searching takes the whole screen.
- A location failure says why and offers only a button that can work, with city shortcuts.
- Phones get *Peta*, *Daftar* and *Profil* tabs at the bottom. Detail, add, sign-in and register
  pages have a back button, and the detail actions and the submit button stay at the bottom of the
  screen.
- *Daftar* (`/daftar`): the closest 50 first when location is allowed (it never prompts by itself),
  search by name, address or area or from a typed address or city, filters *Bisa ditelepon* and *Ada jam
  buka*, a photo when there is one, and a floating *Tambah*. What you chose last (a search, a city, an
  address or your location) wins over anything still loading. *Profil* (`/profil`): account, *Tambah
  bengkel*, the Android app and *Keluar*; signing in from it comes back to it.
- The site can be installed on a phone: PNG and maskable icons, an offline page, and a service worker
  that stores static files only.
- Google Play badge in the desktop header and on Profil.
- The footer names the running build: `TambalBan Web versi <version> (<commit>)`.
- Admin review screen: the queue sits beside one submission with its photo, a map, every field
  (*Belum ada data* where empty) and a warning when a published workshop is within 100 m. After a
  decision the next submission opens.
- Admin edit: all fields, the pin, services, and removing the photo, with *Simpan & tayangkan* as a
  single step. Published workshops can be edited from the Data page.
- Admin Data page: filters for unpublished, no phone or WhatsApp, no photo and no address, and
  *Batalkan terbit* (hides a workshop from the web and the Android app without deleting it).

### Changed
- Web sign-in and registration allow 5 tries a minute from one address, as the Android API does.
- Address searches and pin lookups take turns through one Durable Object, 1.1 s apart for the whole
  app (Nominatim's limit), and searches are kept at the edge for a day.
- A new workshop sent without a city or province gets them from its pin on the server.
  `worker/scripts/backfill-area.mjs` writes the SQL that does the same for older entries.
- Password fields have an eye button inside the field instead of the *Tampilkan password* text button:
  *Masuk*, *Daftar*, the new-password page and the admin sign-in.
- Searching an address while adding a workshop moves the pin but no longer fills in *Alamat*.
- New workshop page: the photo on top with the map below, or the map on top; *Telepon* and *Rute*
  stick to the bottom (*Rute* in yellow when there is no number); only filled details, with *Salin
  alamat* under a street address; how many of six details are filled and which are missing; the data
  source instead of the *Terverifikasi* label; the distance when location is already allowed. On wide
  screens, a column beside a map with the workshops around.
  *Kembali ke N bengkel* returns to that list, also in browsers without the Navigation API.
- The typing example in the search field starts with *Cari*, so it does not look like typed text.
- The home page is a map screen. On phones the map fills the top and the list sits in a panel below;
  from 960px the list is a column beside the map. *Cari di sekitar saya* lists the closest first with
  *Rute* and *Detail* on the selected one. Map popups, numbered rows and the "add a location" note
  are gone; the selected marker is larger and ringed.
- The header menu drawer is gone. From 960 px the header shows *Peta*, *Tambah bengkel*, *Masuk* or
  *Profil*, and the Play badge; *Keluar* moved to *Profil*. An admin session gets one *Admin* link.
- Admin screens work on a phone, and *Hapus permanen* is now only in the review queue, with a
  confirmation that says it cannot be undone.
- Softer tyre-sign look, replacing the neo-brutalist styling that was live in between: rounded
  corners, 2px ink lines, shadows only on things that float, buttons that change color instead of
  moving when pressed, white pages and a white header without the tread. Yellow is kept for
  the main action. Radius, line, color and shadow values
  are design tokens.
- Accessibility: all text on the public pages is at least 7:1, keyboard focus is a blue ring, main
  actions are 52-60px tall, call and route links name their workshop, map clusters and zoom buttons
  are labelled in Indonesian, and the list comes before the map in reading order.

### Fixed
- Adding a workshop, an address search refused as too many said to check the connection.
- After changing a password, *Masuk* showed the confirmation as a red error with its HTML tags as text.
- A half-filled add form was lost when going Back in the browser.
- At large text sizes the map credit covered the zoom buttons, and a focused field could hide behind
  the bottom bar.
- The review queue showed neither the photo nor the services of a submission before publishing.
- Admin filter fields hid the keyboard focus ring behind a near-invisible tint.
- *Cari di sekitar saya* sent the map area centred on the exact position; it is now centred on the
  position rounded to about 100 m.
- Submitted text is now escaped inside a workshop page's structured data.
- WhatsApp links used the local `08…` form, which WhatsApp does not open.
- At 200% text the search field left almost no room to type.
- The blue "your location" dot took keyboard focus as a button that did nothing.
- A search word longer than about 48 bytes made *Daftar* fail.
- A workshop page's structured data names its photo as a full address, and only one the page shows.

### Changed
- New look taken from roadside tyre-repair signs: ink and signal-yellow colors, the self-hosted
  Passion One display face, a tyre logo and tread edge, tyre map markers with clustering, and large
  call / route buttons. The home page now leads with "Cari di sekitar saya": the list sorts by
  straight-line distance, shows it on a kilometre-post badge and widens until there are 5 results.
  Without a location, entries with a phone number or address come first.
- The site and API move to `tambalban.dpdns.org` (ADR 0001): pages on `workers.dev` redirect there,
  `/api` and `/images` keep working on both hosts, and migration 0003 rewrites stored image URLs
- Design token pipeline (refresh-plan M2): `docs/design/tokens.json` is now the single source of
  truth, generated into `worker/src/styles/tokens.css` and `worker/tailwind.tokens.cjs` by
  `node scripts/build-tokens.mjs` (`npm run build`), checked for drift by `npm run check`. No visual
  change — `input.css` and `tailwind.config.js` now reference the generated values instead of
  hand-copied hex. Two known-drift Android-legacy colors were centralized at their current values,
  not converged (see design-system.md #7).
- Removed Google Fonts (Barlow, Barlow Condensed, IBM Plex Mono) — they loaded on every page, not
  just `/admin` as old comments claimed, costing page weight on the slow-mobile-data users ADR 0001
  is about. Body text now uses the system sans stack; data fields (phone/WhatsApp/dates/
  IDs) use a system monospace stack. CSP no longer allows `fonts.googleapis.com`/`fonts.gstatic.com`.
- Smallest text is now 12px (was 10–11px); input and select borders use `border.strong`
  (3.2:1) instead of the 1.4:1 divider grey.
- "Buka lokasi" / "Lihat di peta" now open Google Maps instead of openstreetmap.org. The embedded
  map still uses OpenStreetMap tiles.
- Address, coordinate and admin filter fields are 16px on phones, so iOS Safari no longer zooms on focus.

### Added
- `docs/`: product spec v2, user and admin flows, design system with design tokens, design handoff
  checklist, refresh plan, and ADRs for the domain, the data store and admin accounts
- Pull request template
- Apache-2.0 license and contribution guide

## [0.2.0] - 2026-10-14

### Added
- Basecoat UI1.0.2 self-hosted components, reusable escaped Hono renderers, and a
  responsive map-first discovery surface with linked results, contact actions,
  location controls, keyboard-accessible drawer and reduced-motion behavior.
- Reproducible V8coverage55%gate, exact substantive release-note validation,
  official asset manifests, design tokens and before/after browser evidence.

### Fixed
- Private HTMX history cache boundaries survive Back/Forward restoration;
  contributor drafts stay in live-page memory and sensitive inputs are not cached.
- Manual coordinate entry is no longer rewritten while typing; uploads remain
  usable with manual coordinates even when Leaflet cannot load.
- Admin filter replacement rejects stale responses, and pagination follows the
  committed query/page limit without overlapping rows.
- Lighthouse builds the real UI assets with locked dependencies and a disposable
  local D1 database before browser collection.

### Verification
- 146 application tests,64.02%line coverage,14CI/release regression checks,
  84localE2E checks and50+7+5real Edge checks pass. Focused independent review passed
  all six acceptance IDs. Logo/icon identity, backend contracts and Android unchanged.

### Changed
- **SHARED SCHEMA:** The web app's backend moved from Supabase to Cloudflare D1 (database)
  and R2 (image storage). Until the Android app migrates too, `tambal_ban` exists as two
  separate copies: a workshop submitted on the website lands in D1 and is invisible to the
  Android app; one submitted in the Android app lands in Supabase and is invisible on the
  website. No action needed from web users — the Android team should know the two front
  doors' data has diverged until the app switches to the same D1-backed API
- 127 historical workshops recovered from the original pre-Supabase database (2022–2025) and
  added to the admin review queue, alongside the ~440 that already carried over from Supabase
- Existing blue-violet logo/icon identity is retained; web actions, focus and
  selection use the approved emerald accent with neutral surfaces
- Typography: headings now use Barlow Condensed, body text uses Barlow, and IDs/timestamps/
  phone numbers use IBM Plex Mono, replacing the default system font everywhere
- Latitude/longitude on the submission form are now visible, editable fields instead of
  hidden ones — you can type exact coordinates directly, not only place a pin
- Placing a pin by tapping the map now gives instant feedback if the location is outside
  Indonesia, matching the existing address-search and "pakai lokasi saya" behavior

### Removed
- Old Next.js scaffolding (`src/`, `next.config.ts`, `vercel.json`, `next-env.d.ts`) — the
  rewrite to the Hono/HTMX worker stack is complete; the live app lives entirely in `worker/`

### Added
- Bearer-token JSON API for the Android app (`/api/v2/*`) — not yet used by the app itself,
  but submit/review/admin publish-remove all exist and are tested, ready for the app to
  switch over to once it's off Supabase
- Social-share card: links to the site now preview with a branded tire image
  (`og-image.png`) when shared on WhatsApp, Facebook, or Telegram, and iOS users
  adding the site to their home screen get a matching app icon
- Photo uploads are downscaled and re-encoded to WebP on the server (longest edge
  capped at 1600px) before storing — smaller files mean faster uploads on slow
  connections and less storage
- Success toasts after a submission (`/?submitted=1`) and after account creation
  (`/login?registered=1`) — the HTMX redirect previously swallowed the confirmation message
- E2E smoke suite (`npm run test:e2e`): 80 checks across pages, auth flow, workshops API,
  submit, geocode, admin auth/pages, bulk guards, upload, sitemap/robots, security headers,
  and session-consistency
- Workshop detail page (`/workshops/:id`): clicking "Detail" on a marker, a result, a map
  popup opens a page showing every field — address, phone, WhatsApp, website, Instagram,
  hours, all 8 services, plus call/WhatsApp/open-location actions
- Workshop pages are now included in `sitemap.xml`

### Fixed
- The map on the home page silently failed to load for every visitor: a JavaScript escaping
  bug in the marker-list code broke the whole inline script, so panning, zooming, and the
  non-map workshop list never worked. Long-standing, unrelated to the D1/design-system work
  above — invisible until now because nothing exercised the generated client script directly.
- Workshop map markers rendered as broken-image "Marker" text boxes instead of pin icons —
  the Content-Security-Policy blocked the icon images (the same `unpkg.com` gap as an earlier
  fix below for the Leaflet stylesheet, this time for images)
- Error messages across the site (wrong password, invalid input, rate limits, failed
  publish/remove, and more) now actually appear — a default in the HTMX library was
  silently discarding every error response instead of showing it
- Publishing or removing a submission in the admin queue/data list no longer replaces the
  row with a leftover confirmation box: the row disappears cleanly on success, and stays
  untouched with a clear error message if the action fails
- Website and photo-URL fields on the submission form now reject anything that isn't a
  plain http(s) link, closing a path for a malicious link to end up as a clickable button
  on the public map
- Fixed a JavaScript error that silently broke keyboard activation (Enter/Space) of the
  non-map workshop list next to the map
- Phone and WhatsApp fields on the submission form now show a numeric keypad on mobile
  instead of a full keyboard
- Map rendered blank because the Content-Security-Policy `style-src` blocked the Leaflet
  stylesheet loaded from `unpkg.com` — `unpkg.com` is now allowed for stylesheets, so tiles
  and popups render again
- Workshop images from Supabase Storage are now allowed by `img-src`
- Session consistency across public pages: the header now reflects real login state instead
  of always showing "Masuk" — logged-in contributors see "Keluar", admins keep their nav, and
  an admin visiting `/submit` sees an explainer card (admin session is separate from the
  contributor account) instead of a dead-end "Masuk dulu untuk menambah" prompt
- `/login` and `/register` redirect already-logged-in users to `/submit`; `/admin/login`
  redirects admins to `/admin`
- Search: `%` and `_` wildcards in the name/city query are escaped, so searching them no
  longer matches every workshop on the map
- Bulk publish/remove: invalid UUIDs are rejected with 400, DB response errors are surfaced,
  and the queue count refreshes after a bulk action completes
- Infinite scroll on the admin all-data page resets its loading flag reliably after an error

## [0.1.0] - 2026-08-06

### Added
- Full rewrite from the deprecated Next.js scaffolding (`src/`) to a Hono + HTMX + Tailwind
  worker (`worker/`) on Cloudflare Workers, on the real shared `tambal_ban` table
- Public map (Leaflet + OSM tiles) showing only `verified=true` workshops, loaded
  viewport-by-viewport with name/city search
- Contributor accounts via Supabase Auth (register/login); the access token rides in an
  HttpOnly cookie and is sent as `Authorization: Bearer` on submit
- Submission form with map pin placement, Nominatim geocoding, "pakai lokasi saya"
  geolocation, and image upload to the shared `workshops` storage bucket; rate-limited and
  validated against Indonesia bounds server-side (Zod)
- Admin: shared-password login with HMAC-signed session cookie, review queue with
  publish/remove, bulk publish/remove, all-data page with infinite scroll, and users +
  reviews management pages
- Accessibility: skip link, non-map results list with "Lihat di peta" buttons, `aria-live`
  regions, focus-marker, `autocomplete` attributes, and footer contrast fixes
- Security: CSP + security headers middleware, `sitemap.xml`, and `robots.txt` (admin/auth
  routes disallowed); public routes never read unverified rows
- Tooling: Vitest unit tests, Lighthouse CI workflow, and an OSM import script
- Header menu with 3 states (anonymous / contributor / admin), hamburger layout on mobile,
  and an admin divider

### Changed
- Primary CTA and publish actions use emerald branding; workshop cards use the slate chrome
  design language

---

*Changelog starts at the 2026-08 rewrite. Earlier Next.js commits were scaffolding for the
retired `workshops` / `workshop_submissions` design and are not user-visible history.*
