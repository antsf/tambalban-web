# TambalBan Web design system

Status: **Draft v2** (2026-12). Replaces `DESIGN.md` v1.0 (Basecoat refresh, 2026-10), whose
engineering rules are kept below.

Values live in [`tokens.json`](tokens.json). This document says **how** to use them.
For how a design becomes code, see [`handoff.md`](handoff.md).

## 1. Principles

1. **The map and the data are the product.** No marketing hero, no decoration that competes with
   workshop information.
2. **Designed for a stressful moment.** One obvious next action per screen. Large targets. Plain words.
3. **Honest.** Never show invented distance, opening status, ratings or contact data. Missing data is
   visible and fixable (*Belum ada data · bantu lengkapi*).
4. **Light.** System fonts for body text (one self-hosted 7 KB display face, see Typography), server-rendered HTML, one small script. Every byte is paid for
   on mobile data.
5. **Accessible by default.** WCAG 2.2 AA is the floor, not a review step.

## Visual rules (soft tyre-sign, 2026-12-25)

Replaces the neo-brutalism rules of 2026-12-23: same colors and motifs, softer shapes.

- **Radius:** buttons, inputs and cards 12 px (`radius.lg`); desktop header tabs and the Google Play
  button 8 px (`radius.md`); small labels 6 px (`radius.sm`); small list photos 10 px (`radius.thumb`);
  the phone bottom panel 20 px on its top corners (`radius.sheet`); filter chips, the active tab
  marker and floating buttons fully round (`radius.pill`).
- **Lines:** buttons, the search field, important cards, the header and the bottom nav get a 2 px ink
  line (`size.line`). Inputs and chips get 1 px `color.border.strong`, row separators 1 px
  `color.border.default` (both `size.hairline`).
- **Shadow** only on things that float (`shadow.overlay`): toasts, popups, map controls, floating
  buttons. Pressing changes color; nothing moves.
- Large surfaces are white. Yellow fill means the main action or a marker: one yellow button per
  screen (the current-tab marker and map markers do not count).
- *Belum ada data* box: `status.warning-bg`, 1 px `status.warning-border`, text `status.warning-fg`.
  Selected row: `brand.tint-subtle` plus an ink bar.
- Desktop header: white, ink text, 2 px bottom line, no tyre tread.
- Kept: ink and signal yellow, Passion One headings, the tyre logo and tyre markers, the
  kilometre post, the blue focus ring (`color.focus`).
- Text contrast 7:1 or better.
- **Version line:** `TambalBan Web versi <worker/package.json version> (<commit>)` at 12 px in the
  footer of every page, Profil and the sign-in page included. Not a button.
  `scripts/wrangler.mjs` bakes the commit in (`GITHUB_SHA`, else git, else `dev`).

## 2. Tokens

Names below are token paths in `tokens.json`; in CSS they become custom properties with dots replaced by
dashes, e.g. `color.brand.primary` → `--color-brand-primary` (see §7, token flow).

### Color roles

| Role | Token | Use for | Never use for |
|---|---|---|---|
| Page | `color.bg.canvas` | Body background | Cards |
| Surface | `color.bg.surface` | Cards, header, inputs, panels | Page background |
| Quiet surface | `color.bg.subtle` | Service tags, secondary areas | Text |
| Text | `color.text.default` / `secondary` / `muted` | Body / on subtle surfaces / hints | `muted` for essential information on its own |
| Ink | `color.brand.primary` | Header text, links, 2 px lines, marker rims | Body background |
| Signal | `color.brand.signal` | The one main action, current nav item, marker hubs | Text on white |
| Selected | `color.brand.tint` + `on-tint` | Current nav item, selected chip | Buttons |
| Missing data | `color.status.warning-*` | *Belum ada data*, admin warnings | Errors |
| Error / destructive | `color.status.danger*` | Failed actions, *Tolak*, *Hapus* | Missing data |
| Location | `color.map.user-location` | The driver's position only | Workshop markers |

- Input, select and checkbox edges use `color.border.strong` (3.2:1). `border.default` (1.4:1) is for
  decorative dividers and quiet card edges only.
- Never convey state by color alone: pair it with text, an icon or a border change.
- The look comes from painted roadside tyre-repair signs: ink and signal yellow, tyre markers, and a
  kilometre-post distance badge. The logo is a tyre in those two colors; the purple Android icon stays
  in the app.

### Typography

Headings, workshop names, distances and the wordmark use Passion One 700 (OFL, latin subset,
`worker/public/fonts/`, CSS family `Papan`). Everything else is the system sans stack. No font CDN.

| Token | Size / line height | Where |
|---|---|---|
| `typography.display` | 48 / 1.0, Passion One (44 below 540 px) | Home headline |
| `typography.h1` | 34 / 1.12 (30 below 540 px) | One per page |
| `typography.h2` | 24 / 1.2 | Section titles |
| `typography.h3` | 17 / 1.3, semibold | Card and row titles |
| `typography.body` | 16 / 1.5 | Default text |
| `typography.body-sm` | 15 / 1.5 | Supporting text |
| `typography.label` | 14, semibold | Form labels, buttons |
| `typography.caption` | 13 | Addresses, metadata |
| `typography.micro` | 12 | Tags, attribution. **Minimum size.** |

Current CSS still uses 11 px and 10 px in a few places (`.eyebrow`, `.map-caption`,
`.results-footnote`); raise them to `micro` during the refresh.

### Space, radius, size

- Spacing is the 4-px scale `space.1`…`space.12`. Use `gap` on flex/grid containers, not margins between
  siblings.
- Radius: `sm` badges, `md` header tabs, `thumb` list photos, `lg` buttons/inputs/cards, `sheet` the
  phone bottom panel, `pill` chips.
- Hit targets ≥ `size.touch-min` (44 px). Primary mobile call to action: `size.control-lg` (52 px).
- Content width: `size.content-max` (public), `size.content-max-admin` (admin).
- Breakpoints: `breakpoint.sm` (540 px) and `breakpoint.md` (960 px). Design mobile first; check 360,
  768 and 1280 px.

### Elevation and motion

- Surfaces are separated by borders, not shadows. Shadows only for things that float: `shadow.overlay`
  (toast, popup, map controls, floating buttons).
- Motion explains a change of state, never decorates: `duration.fast` selection, `duration.base` toast,
  all `easing.out`. Everything respects `prefers-reduced-motion`.

## 3. Components

Renderers live in `worker/src/views/components.ts`. "New" means designed in the v2 prototype and not built yet.

| Component | Status | Variants / states | Notes |
|---|---|---|---|
| Button | Exists | `primary`, `outline`, `ghost`, `destructive`; sizes 44 / 52; disabled, busy | One `primary` per view |
| Field (label + input + hint) | Exists | default, focus, invalid (message below, `aria-invalid`), read-only | Label always visible; placeholder is an example, never the label (the map search is the one exception) |
| Map search | Exists | idle, typing, results, nothing found, load failed | A search icon instead of a visible label (named by `aria-label`). Idle, the placeholder types example searches (*Cari …*); not when focused, filled or with reduced motion. **×** clears it. Daftar uses the same field and filters its rows as you type |
| Checkbox | Exists | checked, unchecked, disabled | Whole row is the hit target |
| Notice | Exists | `error`, `success`; **new** `warning`, `info` | `role="alert"` only for errors |
| Navigation link | Exists | current (`aria-current`) | Desktop header and admin tabs |
| Bottom nav | Exists | current (`aria-current`) | Peta, Daftar, Profil. Below 960 px; current tab has a yellow pill behind its icon |
| Back button | Exists | | Icon only below 960 px (named *Kembali*); goes back in history when the previous page is ours |
| Action bar | Exists | | Below 960 px the page's actions stay at the bottom of the screen |
| Google Play badge | Exists | | Google's official file, never redrawn or recolored; desktop header and footer, app invitation, Profil |
| App invitation | Exists (map screen) | floating (phone, at first), thin bar (phone, with results), card with QR (desktop) | At most one at a time. × closes all of them for 30 days (`localStorage`). Phones: Android only, never in the installed web app. A link, never a redirect |
| App QR code | Exists | desktop card, footer | `public/play-qr.svg`, made once for `PLAY_URL`; remake it if the address changes |
| Ad slot | Exists (off) | list row, workshop page, desktop results | Always labelled *Iklan*, 320×100 reserved, clear of *Telepon* and *Rute*. Nothing renders unless `ADS_ENABLED` is `"1"`. Never on the phone map, *Tambah*, sign-in or Profil |
| Page heading | Exists | | |
| Card | Exists | | Border, no shadow |
| Filter chip | Exists (Daftar) | off, on (`aria-pressed`: 2 px ink on tint) | Toggle buttons, not checkboxes. *Bisa ditelepon*, *Ada jam buka* |
| Badge | New (generalise) | verified, source, pending, closed, service | Text always present |
| Workshop row | Exists (map, Daftar) | with/without address, photo, selected | Distance post, name. Map: *Rute*, the selected row adds a yellow *Rute* and *Detail*. Daftar: the whole row is a link, with the photo (lazy, fixed size) or an arrow; no empty photo box |
| Floating button | Exists | | *+ Tambah* on Daftar below 960 px; hidden while the list's own *Tambah bengkel* is visible |
| Missing-data link | Exists (workshop page) | gaps, complete | An outline button in the completeness box: *Bantu lengkapi*, or *Usulkan perubahan*. Opens the suggestion form |
| Add photo | Exists (workshop page) | no photo only | Outline button: on the map on phones, under the completeness box from 960 px |
| Change review row | Exists (admin) | ticked, unticked | Field name with a checkbox, then *Sekarang* and *Usulan* side by side; photos as thumbnails |
| Pin move | Exists (suggest, admin review) | unmoved, moved, large move | Old spot: hollow orange marker labelled *Lama*; new: the pin (*Usulan* in review). Distance in metres. Labels, not color alone |
| Report links | Exists (workshop page) | with/without pin | Underlined text links, 44 px: *Lokasi pin salah?*, *Sudah tutup?*, *Data ganda?* |
| Report form | Exists (suggest) | unset, chosen, nothing to pick | One question as radios, note, *Kirim laporan*; no button when there is nothing to pick |
| Pin picker | Exists (add) | unset, set, possible duplicate | The pin stays at the map's centre and the map moves under it |
| Photo field | Exists (add) | empty, uploading, uploaded, failed | Dashed box with the advice in it; first field of step 2 |
| Submission row | Exists (Profil) | published (link), waiting | The status is a chip with text |
| Completeness meter | Exists (workshop page) | 0–6 | The number and the missing names are text; the bar is decorative. Warning colors until all six are filled |
| Map panel | Exists, extend | loading, tiles failed, empty, truncated; clusters; user location | Leaflet; markers carry no numbers (a number counts a cluster). The selected one is larger, ringed yellow and kept out of clusters |
| Kind picker | New | 4 options, one selected | Buttons with `aria-pressed` inside a `fieldset` |
| Queue item (admin) | Exists (new workshops) | selected, selectable, flags, photo; **new** kind | Oldest first |
| Review panel (admin) | Exists (new workshops); per kind is new | with/without photo, possible duplicate | Warnings first, then photo and map, then every field |
| Edit form (admin) | Exists | waiting, published | Sticky actions; the pin can be dragged, lat/lon are typed |
| Data table (admin) | Exists | published, waiting; missing fields; per-row actions | Cards below 960 px |
| Confirmation sheet (admin) | Exists | destructive, plain | Native `<dialog>`; bottom sheet below 960 px, focus starts on cancel |
| Diff table (admin) | New | unchanged, changed (tint), missing (`—`) | Checkbox per row with an `aria-label` naming the field |
| Toast | Exists | success, error | Polite live region |
| Empty state | Exists (map search) | | Says what is missing and offers the next action |

### Phone and installable web

- Below 960 px there is no header. Peta, Daftar and Profil use the bottom nav. Detail, add, sign-in
  and register show a back button instead, and detail and add keep their actions in an action bar.
- From 960 px: header with *Peta*, *Tambah bengkel*, *Masuk* (*Profil* when signed in) and the Play
  badge. An admin session also gets one *Admin* link (header, and footer on phones).
- Manifest icons: SVG, 192, 512 and a maskable 512.
- The service worker (`/sw.js`, cache named after the commit) stores static files only, network first.
  A page that cannot load shows `/offline`. Pages, `/api/*` and photos are never stored.

### Map screen (`/`)

- Below 960 px: the map fills the screen with the search field floating on it; a panel below holds
  *Ban bocor?* and *Cari di sekitar saya*, then the results (a fixed 46% of the height, so loading
  does not move the map). Searching takes the whole screen.
- From 960 px: a 400 px column (heading, button, search, results) beside the map. Once results show,
  the button is outlined: the selected row's *Rute* is the yellow one.
- Without location the panel asks *Kamu di mana?* with city shortcuts (flows.md §1).
- App invitation: below 960 px it floats over the bottom of the map, above the map's credit, and
  shrinks, then hides, when the map is short (small phone, large text). With results the thin ink bar
  above the map replaces it. From 960 px it is a card in the map's bottom right corner.

### Workshop page (`/workshops/:id`)

- Below 960 px: the photo, or without one the map, with the back button on it; the name with its
  distance post (it drops below the name when large text leaves no room); the source tag; the filled
  details; a small map when there is a photo; the missing-data line in warning colors. The actions stick
  to the bottom. The phone map does not drag, so it never traps the page scroll.
- From 960 px: a 400 px column beside a full-height map that also shows the workshops around.
- The photo is 4:3 (240 px tall below 960 px) and sized before it loads, so nothing shifts.

### Add a workshop (`/submit`) and Profil

- Below 960 px one step at a time (*1 dari 2*, *2 dari 2*). Step 1: the map fills the space under the
  search field, then *Bengkelnya di sini?* with *Lanjut*, or *Ya, sama* and *Bukan, lanjut*, at the
  bottom. Step 2: the form with *Kirim untuk ditinjau* at the bottom. Step 2 is a history entry, so
  Back returns to the map.
- From 960 px both are on one page: a form column beside a map that stays in view. Only *Kirim untuk
  ditinjau* is yellow; the duplicate choices are outlined.
- Profil: *Kiriman saya* first (the signed-in user's entries: *Sudah tayang* links to the page;
  *Sedang ditinjau* (yellow) and *Tidak tayang* (neutral, unpublished by an admin) do not), then
  *Tambah bengkel*, *Aplikasi Android* and *Keluar*. An entry an admin removed disappears; showing it
  as rejected needs M5.

### Admin screens

`worker/src/views/admin.ts`. Same tokens as the public site, with `size.content-max-admin`.

- Header: wordmark, **Admin**, tabs *Antrian, Data, Pengguna, Ulasan*, *Keluar*. Below 960 px the tabs
  get their own row, and the review and edit screens show a back bar with the position (*1 dari 4*) instead.
- One yellow action: *Setujui & tayangkan*, *Simpan & tayangkan* (or *Simpan* when already published).
- *Hapus permanen* is a red text link away from the other buttons; the sheet names the workshop and
  says it cannot be undone.
- Missing values read *Belum ada data* in the warning colors. Flags: *1 bengkel dalam 100 m*, *Tanpa
  foto*, *Tanpa nomor*, *Alamat kosong*.
- Contributor photos are shown only from our own storage (R2 or the old Supabase bucket).

## 4. Content guidelines

- Bahasa Indonesia, plain and short. Address the visitor as **kamu**, informal but polite. Admin screens use
  neutral wording.
- Buttons are verbs: *Cari di sekitar saya*, *Kirim usulan*, *Terapkan yang dicentang*.
- Say what happened and what to do next: *"Lokasi tidak bisa dipakai. Cari nama kota atau jalan."*
- Missing data: *Belum ada data* / *Alamat belum ada* / *Nomor belum ada*, never "N/A" or an empty space.
- Distance is labelled as straight-line where it matters: *"Garis lurus"*.
- Numbers: Indonesian format (`1,2 km`, `07.00–21.00`). Phone numbers as stored, grouped for reading.
- Data attribution on every page that shows OSM-derived rows: *Data: kontributor TambalBan & © OpenStreetMap (ODbL).*
- No emoji in the UI. Icons are inline stroke SVG with `aria-hidden="true"` next to a text label.

## 5. Accessibility checklist

Required on every screen:

- Skip link, one `<main>`, one `<h1>`, landmarks in order.
- Every control is a real `<button>`, `<a href>` or form element; icon-only buttons have `aria-label`.
- Visible 3 px focus outline (`color.focus`, offset 3 px). Logical tab order. No keyboard traps.
- Text contrast ≥ 7:1, control boundaries ≥ 3:1. Contrast values are noted in `tokens.json`.
- Status changes announced through a live region; errors move focus to the message or the field.
- Works at 200 % zoom and 320 px width without horizontal scrolling (except the map and admin tables).
- Location, camera and notifications are requested only after a user action. A location permission
  already granted may be read without one (spec §7).

## 6. Engineering rules (from v1, still binding)

**Stack.** Hono-rendered HTML strings, HTMX 2, Leaflet 1.9.4, Basecoat CSS 1.0.2, Tailwind 3.4. No React,
no Tailwind 4 migration.

**Components.** Small typed string renderers in `components.ts`. User values always pass through
`views/escape.ts`. Use real Basecoat classes (`btn`, `card`, `input`, `checkbox`, `alert`, `badge`)
and its `data-variant` API.

**Assets.** `worker/scripts/build-ui.mjs` copies the exact `basecoat-css@1.0.2` build, core JS and
licence into `public/vendor/basecoat/1.0.2` with a hash manifest. Do not recompile or imitate Basecoat; do
not load `all.js`.

**CSS layers.** Declared before Basecoat: `theme, base, legacy, components, utilities`. Tailwind 3 output
lives in `legacy`. The app stylesheet loads after Basecoat so its unlayered token overrides win. CSS order has
a regression test; the computed cascade still needs a real-browser check.

**Interaction lifecycle.**
- One deferred `public/ui.js` with delegated listeners. It owns Leaflet instances in a DOM-keyed map and
  initialises a container once.
- HTMX links swap `#page-shell`. Destroy maps only when their container is replaced; abort pending requests,
  ignore stale responses, disconnect observers and remove Leaflet instances first.
- Before history serialisation, store map center/zoom/selection as data and remove Leaflet DOM; restored
  Basecoat nodes get `initAll({ force: true })`.
- Authenticated, admin and auth-form pages set `hx-history="false"` on `main`. Never serialise secrets or
  password values.
- Searches check HTTP status, abort old requests when intent changes and show explicit loading, empty,
  network, tile and location-denied states.
- Website links are restricted to `http(s)`.

**Testing.** Vitest covers markup, escaping, route contracts, moderation, CSS order and map lifecycle. These
do **not** prove focus behaviour, computed contrast, tiles or mobile scrolling: UI changes also need the
browser checks in [`handoff.md`](handoff.md#definition-of-done-for-ui-pull-requests).

## 7. Token flow (implemented 2026-12-23)

`docs/design/tokens.json` is the only place to edit values. `node worker/scripts/build-tokens.mjs`
(run by `npm run build`, checked by `npm run check`) generates:

```
docs/design/tokens.json          ← edit values here only
        │  node worker/scripts/build-tokens.mjs   (runs in `npm run build`)
        ├─► worker/src/styles/tokens.css   --color-brand-primary: #047857; …
        │       └─ input.css maps Basecoat names: --primary: var(--color-brand-primary); …
        └─► worker/tailwind.tokens.cjs     imported by tailwind.config.js
CI: `npm run check` runs build-tokens --check, fails if generated files differ from tokens.json
```

Both generated files are committed (so a plain `git clone` + `wrangler dev` works without a build
step) and re-derived by `npm run build`; `--check` just catches someone hand-editing a generated file
or `tokens.json` without regenerating.

Two pre-existing Android-palette values used only by `tailwind.config.js`'s `brand.*` (no page-level
rule depends on them) are centralized under `color.android-legacy.*` **at their current values, not
converged**: `text-secondary` (#757575, likely should be `color.text.muted` #55565A) and `divider`
(#E0E0E0, likely should be `color.border.default` #DADCE0). Converging them is a visible color change
on `/admin/users` and needs an explicit decision, not a silent fix in a refactor PR.

Rules: no raw hex, px font sizes or durations in new CSS or templates; use the generated custom
properties or Tailwind keys. A value that does not exist yet is added to `tokens.json` in the same PR.
