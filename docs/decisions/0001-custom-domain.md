# 0001 · Serve web and API from our own domain

- Status: Proposed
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

Register a domain (first choice `tambalban.org`), attach it to the Worker as a Cloudflare custom domain,
make it the canonical origin for pages, cookies, sitemap and `/api/v2`, and 301-redirect the
`workers.dev` host. Release Android builds use the new origin.

## Consequences

- Reachable on carriers that block `workers.dev`; a stable URL for the app and for links people share.
- A yearly domain cost and one more thing to renew. Losing the domain would break installed apps, so
  auto-renew must be on.
- Images keep being served through the Worker (`/images/...`), now under the new domain.

## Alternatives considered

- **Stay on `workers.dev`.** Blocked for at least one major carrier.
- **Cloudflare Pages `pages.dev` front.** Reachable today, but a shared suffix can be blocked the same way
  and adds a second deployment.
- **A subdomain of another project's domain.** Ties this project's availability to an unrelated one.
