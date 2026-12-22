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
resolve and whois returned "Domain not found", so it appears to be unregistered. The maintainer's own
`antasofa.my.id` (previously used for `pos.antasofa.my.id`) lapsed in Oct 2026 and was re-registered by a
third party on 2026-12-03, so it is no longer available as a fallback either.

## Decision

Serve from `tambalban.dpdns.org`, a free subdomain registered through DigitalPlat
(`dashboard.digitalplat.org`), attached to the Worker as a Cloudflare custom domain. It is the canonical
origin for pages, sitemap and `/api/v2`. Page GETs on the `workers.dev` host 301-redirect to it; `/api`
and `/images` there keep answering so released apps and stored URLs still work. Release Android builds
use the new origin. This is explicitly a trial domain: a dedicated paid domain (`.org`/`.com`, ~Rp 170.000
a year, or `.my.id`, ~Rp 1.500–35.000 a year but needs KTP) can replace it later by changing `SITE_URL`,
the route and the app config, before the next Play Store release.

## Consequences

- Reachable on carriers that block `workers.dev` (confirmed for XL; `.dpdns.org` itself not yet checked
  against other carriers).
- No cost, but DigitalPlat free domains renew **manually**, not automatically — no registrar invoice
  reminder like a paid domain would send. A renewal reminder must be set up separately or installed apps
  break the same way `antasofa.my.id` did.
- Free TLDs under shared second-level domains (`dpdns.org`, `qzz.io`, …) are sometimes filtered by
  antivirus/DNS blocklists as spam/phishing infrastructure; unverified for this specific domain yet.
- Images keep being served through the Worker (`/images/...`), now under the new domain.

## Alternatives considered

- **Stay on `workers.dev`.** Blocked for at least one major carrier.
- **Cloudflare Pages `pages.dev` front.** Reachable today, but a shared suffix can be blocked the same way
  and adds a second deployment.
- **Register `tambalban.org` or `tambalban.top` outright.** About Rp 170.000 or Rp 65.000 a year; `.top` is
  often filtered as spam. Skipped for now to validate the domain switch cheaply first.
- **Re-register `antasofa.my.id`.** Already taken by a third party as of 2026-12-03; not recoverable.
- **A subdomain of another project's domain.** Ties this project's availability to an unrelated one; the
  maintainer's personal domain carries no other service.
