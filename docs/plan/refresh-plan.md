# Refresh plan v2

Status: **Draft v2** (2026-12). Implements [`../product/spec.md`](../product/spec.md).
Each milestone ships as one or more small pull requests and a MINOR release
(SemVer; the worker is at 0.2.0). Sizes: S ≤ 1 day, M ≤ 3 days, L ≤ 1 week of focused work.

## Order and dependencies

```mermaid
flowchart LR
  M0[M0 Docs & decisions] --> M1[M1 Own domain]
  M0 --> M2[M2 Foundations]
  M2 --> M3[M3 Public UI]
  M2 --> M5a[M5a Admin accounts]
  M3 --> M4[M4 Suggest a change]
  M5a --> M5[M5 Moderation & audit]
  M4 --> M5
  M1 --> REL[Android release]
  APP[Android PR #27 on device] --> REL
  REL --> M6[M6 Retire Supabase]
  M5 --> M6
```

**M1 blocks the next Android release.** The app's API URL must point at the new domain before it ships.

## M0 · Docs and decisions (S)

- [ ] Merge this documentation set; mark ADRs 0001–0003 *Accepted* or change them.
- [ ] Add prototype screenshots to `docs/design/screens/`.
- [ ] Answer the open questions in `spec.md` §9 (domain name first).
- [ ] Open one GitHub issue per milestone below, linking this file.

Done when: docs merged, ADRs decided, issues exist.

## M1 · Own domain (S) · F11

- [x] Register the domain; add it to Cloudflare; route the Worker (custom domain, not `workers.dev`).
- [x] Set `SITE_URL`/canonical, sitemap, cookie and CORS settings to the new origin; 301 from the old one.
- [ ] Android: set `TAMBALBAN_API_URL` for release builds to the new domain.
- [ ] Verify from XL, Telkomsel, Indosat and Tri connections (or reports from people on them).

Done when: site and `/api/v2` load on all four carriers; old URL redirects.

## M2 · Foundations (M) · F2, token flow

- [x] Token pipeline: `build-tokens.mjs` generates `tokens.css` and Tailwind keys from
      `docs/design/tokens.json`; CI check; replace hand-copied values in `input.css` and
      `tailwind.config.js` ([design system §7](../design/design-system.md#7-token-flow-implemented-2026-12-23)).
      Done 2026-12-23. Two known-drift Android-legacy values (`text-secondary`, `divider`) were
      centralized at their *current* values, not converged — that's a visible color change needing
      a separate explicit decision.
- [x] Remove Google Fonts (Barlow, Barlow Condensed, IBM Plex Mono). Done 2026-12-23: they were
      loaded unconditionally on every page (not admin-only as the old comments claimed), costing
      real page weight on exactly the slow-mobile-data users ADR 0001 is about, and the pairing
      reads as a generic AI-generated template. `font.family.heading/admin-display/admin-body` now
      resolve to `font.family.body` (system sans); `admin-mono` is a real system monospace stack.
      Template classes (`font-disp`, `font-barlow`, `font-plexmono`) kept as-is — only their
      `tokens.json` values changed, so no template edits were needed. CSP `style-src`/`font-src` no
      longer allow `fonts.googleapis.com`/`fonts.gstatic.com`.
- [x] Raise 10–11 px text to 12 px; input borders to `border.strong`. Done 2026-12-23.
- [ ] One service layer (`lib/workshops.ts`, `lib/moderation.ts`, `lib/auth.ts`) used by both
      `routes.ts` (HTML) and `routes-d1.ts` (API); remove the duplicated admin logic.
      Partly done 2026-12-23: `lib/moderation.ts` and `requireAdmin` cover the admin logic;
      `lib/workshops.ts` and `lib/auth.ts` are still open.
- [ ] Workshops query: bounding box or `near` required, `limit` ≤ 200, `truncated` flag, `distance_m`;
      remove the silent 1000-row cap.
      **Conflict:** the Android app calls `GET /api/v2/workshops` with no parameters
      (`WorkshopRepository.kt`), so requiring `bbox`/`near` or capping at 200 would break it.
      Change the app first, or keep the unparameterised call working.
- [ ] Migration: `tambal_ban.status`, `closed_at`; backfill from `verified`; keep `verified` in sync.
- [ ] Update `api.md`.

Done when: CI green, no behaviour change visible to users except no silent truncation, Android
`/api/v2` contract tests still pass. Release 0.3.0.

## M3 · Public UI (L) · F1, F2, F3, F4

- [ ] Home: location-first layout, nearest list with distance, call and route, filter chips.
- [ ] Map: marker clustering (Leaflet.markercluster, vendored with hash like Basecoat), unnumbered
      markers (a number counts a cluster), selected marker ringed, user location marker.
- [ ] Detail page: map, actions, filled details with copy address, completeness meter naming what is
      missing (missing-data links come with M4); 410 for closed workshops.
- [x] Add workshop: reverse geocoding for city/province, duplicate warning within 100 m. Done 2026-12-26.
- [ ] Backfill city/province for existing rows from coordinates (script, dry run first, logged in audit).
      Script: `worker/scripts/backfill-area.mjs`, which writes SQL to review. There is no audit table yet.

Done when: flows 1–3 in `flows.md` pass the [definition of done](../design/handoff.md#definition-of-done-for-ui-pull-requests);
performance budget met on Fast 4G. Release 0.4.0.

## M4 · Suggest a change (M) · F5

- [x] Migration: `change_requests` (with `audit_log`, so applied changes keep the old values from the start).
- [ ] `POST /api/v2/workshops/:id/changes`, `GET /api/v2/me/changes` with validation per kind, rate limits.
      They arrive with the Android screen; the web uses `/api/workshops/:id/changes`.
- [x] Web forms for all four kinds. Closed and duplicate are reports: the admin unpublishes; `closed` status and merging wait for M5.
- [x] *Kiriman saya* (on Profil) showing status and rejection reasons.
- [ ] Android issue for the same flow in the app.

Done when: flow 4 passes the definition of done; admins apply or reject data updates in the queue (not
read-only, so that suggestions are of use before M5).
Release 0.5.0.

## M5a · Admin accounts (S) · F12

- [ ] `users.role`; promote named admins by migration or CLI script; admin routes check the role.
- [ ] Keep the shared-password login for one release behind a flag, then remove it.

## M5 · Moderation and audit (L) · F6–F10

- [ ] Migration: `audit_log`; every write path records before/after.
- [ ] Unified queue with filters and counts; review panel per kind; field-level apply in one D1 batch.
- [ ] Status actions: publish, reject, close, unpublish, reopen; merge duplicates.
- [ ] *Riwayat* page with revert. *Kualitas data* page.
- [ ] Contributor track record in the review panel.

Done when: flow 5 passes the definition of done; every decision is visible in *Riwayat* and revertible.
Release 0.6.0.

## M6 · Retire Supabase (M)

Starts only after the Android app on the D1 API has been live for at least two weeks without data issues
(see [`../../specs/d1-migration-plan.md`](../../specs/d1-migration-plan.md) Phase 5).

- [ ] Final incremental sync from Supabase; compare counts.
- [ ] Remove `lib/supabase.ts`, `lib/supabase-auth.ts`, legacy-login fallback, Supabase vars and secrets.
- [ ] Users who never logged in since the move get a password reset path.
- [ ] Pause, then later delete, the Supabase project.
- [ ] Drop `tambal_ban.verified` once the app reads `status`.

Release 1.0.0 when M1–M6 are done and the API is declared stable.

## Risks

| Risk | Mitigation |
|---|---|
| Domain still blocked or filtered | Choose a neutral `.id`/`.com` name; test on all carriers before announcing |
| D1 write limits as edits grow | Free tier is 100k writes/day; current volume is tiny. Watch Cloudflare analytics |
| In-memory rate limiting is per isolate | Move write limits to D1 (as Bekal does) in M4 |
| Moderation backlog | Kind filters, oldest first, field-level apply; track queue age in *Kualitas data* |
| Android and web drift | API changes listed in `api.md`; contract tests on `/api/v2` |
