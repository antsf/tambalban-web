# 0002 · D1 is the canonical data store

- Status: Proposed
- Date: 2026-12-20

## Context

Workshops, users, sessions and reviews were migrated from Supabase to Cloudflare D1 in 2026-08
(`specs/d1-migration-plan.md`). The web app reads and writes D1. The Android app still talks to Supabase
until [antsf/tambalban#27](https://github.com/antsf/tambalban/pull/27) ships. Two docs still describe
Supabase as the owner of the schema (`SPEC.md`, `tambalban/supabase_schema.sql`).

## Decision

D1, defined by `worker/migrations/d1/`, is the only source of truth for TambalBan data. All clients go
through this Worker's API. Schema changes are made only as new numbered D1 migrations in this repo.
`tambalban/supabase_schema.sql` becomes historical once the app has moved.

## Consequences

- One schema, one set of access rules (enforced in Worker code, since D1 has no row-level security).
- Every access rule needs a test in this repo, because nothing in the database enforces it.
- Supabase is retired in plan milestone M6, not before the app has run on D1 for two weeks.

## Alternatives considered

- **Keep Supabase canonical and sync to D1.** Two writers, conflict handling, and the free-tier project
  limit that motivated the move.
