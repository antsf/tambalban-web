# 0001 · Serve web and API from our own domain

- Status: Accepted (2026-12-20)
- Date: 2026-12-20

## Context

The site and the Android API run at `tambalban-web.antsf.workers.dev`. On 2026-12-19, from an XL
connection, every `*.workers.dev` hostname resolved to `blockpage.xlaxiata.id`, including through
8.8.8.8 and 1.1.1.1 (DNS is intercepted); the real address only came back over DNS-over-HTTPS. Users on
that carrier cannot open the site, and an app pointed at that host cannot load data. Other carriers were
not tested. The project already avoids `r2.dev` for the same reason (see `specs/d1-migration-plan.md`).

`worker/src/lib/site.ts` already names `tambalban.org` as the intended domain. On 2026-12-20 it did not
resolve and whois returned "Domain not found", so it appears to be unregistered.

## Decision

Serve from `tambalban.antasofa.my.id`, a subdomain of the maintainer's own `.my.id` domain, attached to
the Worker as a Cloudflare custom domain. It is the canonical origin for pages, sitemap and `/api/v2`.
Page GETs on the `workers.dev` host 301-redirect to it; `/api` and `/images` there keep answering so
released apps and stored URLs still work. Release Android builds use the new origin. A dedicated domain
(such as `tambalban.my.id`) can replace it later by changing `SITE_URL`, the route and the app config.

The maintainer already owned the domain, so this costs nothing extra; a dedicated `.org` was about
Rp 170.000 a year.

## Consequences

- Reachable on carriers that block `workers.dev`; a stable URL for the app and for links people share.
- No new cost, but the domain renews yearly (next 2027-12-03, registrar Jagoan Hosting). Losing it would
  break installed apps, so auto-renew must be on.
- The address carries the maintainer's name and is long to type.
- Images keep being served through the Worker (`/images/...`), now under the new domain.

## Alternatives considered

- **Stay on `workers.dev`.** Blocked for at least one major carrier.
- **Cloudflare Pages `pages.dev` front.** Reachable today, but a shared suffix can be blocked the same way
  and adds a second deployment.
- **Register `tambalban.org` or `tambalban.top`.** About Rp 170.000 or Rp 65.000 a year; `.top` is often
  filtered as spam.
- **A subdomain of another project's domain.** Ties this project's availability to an unrelated one; the
  maintainer's personal domain carries no other service.
