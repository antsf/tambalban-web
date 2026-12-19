# CLAUDE.md

Guidance for AI coding agents working in this repository. Humans: see [`CONTRIBUTING.md`](CONTRIBUTING.md).

- Read [`docs/README.md`](docs/README.md) first. The spec, flows, design system and plan there are the
  source of truth; `SPEC.md` and `specs/` are history.
- Use design tokens from `docs/design/tokens.json`; no raw hex values or pixel font sizes in new code.
- Server-enforced rules (who can write what, `status`, `user_id`, `source`) are never left to the client.
- Run `npm run check`, `npm run test:coverage` and `npm run test:ci` in `worker/` before proposing a change.
- Do not deploy, run D1 migrations against production, or change secrets.
