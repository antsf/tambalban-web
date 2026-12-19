# 0003 · Admins are user accounts with a role

- Status: Proposed
- Date: 2026-12-20

## Context

Admin access today is one shared `ADMIN_PASSWORD` exchanged for an HMAC-signed cookie. The v2 spec adds
an audit log (F9) that must say **who** published, rejected, closed or reverted something. With a shared
password every action is "admin".

## Decision

Add `users.role` (`user` | `admin`). Admin routes require a normal login session whose user has the
`admin` role. Admins are promoted by a migration or a CLI script run by a maintainer, never through the
web UI. The shared-password login stays for one release behind a flag, then is removed.

## Consequences

- The audit log can name a person; access can be removed per person.
- Admin login gets the same protections as user login (rate limits, PBKDF2 hashing).
- One less shared secret to rotate.

## Alternatives considered

- **Shared password plus a typed name.** Unverifiable.
- **External identity provider (Cloudflare Access).** Good for a team, but adds a dependency and a second
  login for people who are also contributors.
