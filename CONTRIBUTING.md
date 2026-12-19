# Contributing to TambalBan Web

Contributions are welcome, in Indonesian or English. Kontribusi boleh dalam bahasa Indonesia.

## Before you start

- For anything larger than a small fix, open an issue first so we can agree on the approach.
- Follow [Setup](README.md#setup) with your own Cloudflare account, D1 database and secrets.
  Never point local development at production.
- The Android app ([tambalban](https://github.com/antsf/tambalban)) calls `/api/v2/*`. A change
  to those routes or to the `tambal_ban` data must stay compatible with the app; see
  [`docs/api.md`](docs/api.md).

## Read first

[`docs/README.md`](docs/README.md): the product spec, user flows, design system and tokens, the
design handoff checklist and the plan. UI changes follow the
[definition of done](docs/design/handoff.md#definition-of-done-for-ui-pull-requests).

## Making a change

1. Fork the repo and branch from `main`.
2. Run the same checks as CI:

   ```bash
   cd worker
   npm ci
   npm run check
   npm run test:coverage
   npm run test:ci
   ```

3. Add a line under `[Unreleased]` in [CHANGELOG.md](CHANGELOG.md), then open a pull request
   against `main`.

Never commit `.dev.vars`, `.env*`, service-role keys or admin passwords.

## Reporting a security problem

Do not open a public issue with the details. Open an issue that only asks for a private contact.

## License

By contributing, you agree that your contribution is licensed under the [Apache License 2.0](LICENSE).
