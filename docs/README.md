# TambalBan Web documentation

Start here. Each document has one job; when two disagree, the one higher in this list wins.

| Document | Answers | Status |
|---|---|---|
| [`product/spec.md`](product/spec.md) | What we are building, for whom, and what is out of scope | Draft v2 |
| [`product/flows.md`](product/flows.md) | Step-by-step user and admin flows, states and edge cases | Draft v2 |
| [`design/tokens.json`](design/tokens.json) | Exact colors, type, spacing, radii, motion (source of truth for values) | Draft v2 |
| [`design/design-system.md`](design/design-system.md) | How to use the tokens and components, accessibility and copy rules | Draft v2 |
| [`design/handoff.md`](design/handoff.md) | How a design becomes a pull request, and when UI work is done | Draft v2 |
| [`plan/refresh-plan.md`](plan/refresh-plan.md) | Milestones, order of work, acceptance criteria | Draft v2 |
| [`plan/status.md`](plan/status.md) | What is done, what is not, next steps | Snapshot 2026-12-27 |
| [`decisions/`](decisions/) | Why we chose what we chose (ADRs) | Proposed |
| [`api.md`](api.md) | HTTP API reference (current behaviour) | Current |

Older material: [`../SPEC.md`](../SPEC.md) and [`../specs/`](../specs/) describe the 2026-08
rewrite and the Supabase → D1 migration. Keep them for history; do not use them for new work.

## Status words

- **Current**: describes what runs in production today.
- **Draft v2**: agreed direction for the refresh; not built yet. Open questions are listed in each document.
- **Proposed** (ADRs): waiting for a maintainer decision. **Accepted** once merged with that status.

## Changing these documents

- Product or flow change: update `spec.md` / `flows.md` in the same pull request as the code, or before it.
- A new value (color, size, duration): add it to `tokens.json` first, then use it. Never put a raw hex
  value in new code.
- A decision that is expensive to reverse (data model, auth, hosting, licensing): add an ADR in
  `decisions/` using the [template](decisions/0000-template.md).
