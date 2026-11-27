# Public discovery UX acceptance record

Date: 2026-10-20
Branch: `feat/public-discovery-ux`
Base: `e1792bd`, plus pre-existing local admin/moderation WIP preserved in place.

## Outcome and scope

Reduce friction between choosing an area and finding/contacting a workshop. This is a local public-UX improvement, not evidence of increased adoption. No deploy, analytics collection, API/schema migration, authentication change, commit, or push was performed.

The public page now distinguishes city/area navigation from filtering workshop names/addresses in the visible map. City navigation reuses `/api/geocode`, validates the existing 3–200 character contract, and rejects coordinates outside the application's supported bounds. City lookup and device geolocation honor the latest user intent and are invalidated on teardown.

Successful empty responses offer map expansion and clearing the name filter. Loading/error states do not show these empty-state actions. Existing retry and contact flows remain intact. Public contact targets are at least 44px high. Empty-state entry is a short 160ms effect; the existing reduced-motion override and nonanimated map transitions are respected. The new primary hover state has a scoped contrast correction, without altering admin theme rules.

## Acceptance and executed evidence

| Contract | Evidence | Result |
| --- | --- | --- |
| Area search navigates rather than filtering a city inside old bounds | Edge with local Worker and live geocoder: Surabaya, Jawa Timur | Pass |
| Existing API validation boundaries are preserved | New test failed before correction, then passed; Edge rejects `ab` without issuing a geocode request | Pass |
| Latest location intent wins; late responses cannot override navigation | Unit tests in both orderings, stale response and teardown assertions; independent Edge review with delayed responses | Pass |
| Empty, loading, and error states remain distinct | Unit tests and Edge controlled HTTP 503 followed by real local retry | Pass |
| Responsive layout and HTMX back navigation retain one map instance | Edge at 320, 390, 768, 1440px; independent short-height review | Pass |
| Accessible controls and reduced motion | 44px button checks, reduced-motion computed styles; axe WCAG A/AA scan of `.discovery` including primary hover: 0 violations, 19 passed rules | Pass within scanned scope |
| Existing code remains type-safe and tested | `npm run check`; `npm test`: 15 files, 247 tests passed | Pass |
| Build generated assets | `npm run build` and final `npm run build:css` | Pass; existing Browserslist database warning |
| Preserve unrelated tracked WIP | Programmatic comparison of pre-task/current git diff sections excluding the five owned implementation/test assets | Pass: no unrelated tracked WIP changed |
| Whole repository CI helper tests | `npm run test:ci`: 3 passed, 11 failed | Pre-existing Windows limitation: unchanged release test splits LF-only step headers, while unchanged checked-out `release.yml` has CRLF |

## Review

Independent review found no blocking scoped defect and one minor validation mismatch (2 vs 3 characters). That mismatch was corrected with a boundary regression test. A subsequent automated accessibility scan caught insufficient contrast in the component library's hover treatment for the new primary action; a scoped darker hover fixes it and the scan passes.

## Limits

The local workshops database returned zero rows, so browser screenshots represent an actual local empty state, not populated production coverage. The browser failure case intentionally intercepts requests with HTTP 503; that is a test fixture, not production behavior. No physical-device/user study, manual screen-reader evaluation, production traffic measurement, or adoption experiment was performed. External geocoder/map availability remains a dependency.

## Local artifacts

Saved pre-task copies, task-only patch, real Edge screenshots, browser script/report, accessibility script/report, and validation RED log:

`C:/Users/atgpg/AppData/Local/hermes/cache/scratch/tambalban-public-ux-web/`

These are machine-local scratch artifacts, not repository fixtures or uploaded assets. The automated checks use temporary Playwright/axe dependencies outside the repository; application dependencies are unchanged.
