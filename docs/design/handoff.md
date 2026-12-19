# Design to code handoff

Status: **Draft v2**. How a screen goes from design to a merged pull request, and when it counts as done.

## Sources of truth

When they disagree, the higher one wins. Fix the lower one in the same PR.

1. [`../product/spec.md`](../product/spec.md) and [`../product/flows.md`](../product/flows.md): behaviour, states, rules.
2. [`tokens.json`](tokens.json): every value.
3. [`design-system.md`](design-system.md): components, copy, accessibility.
4. The design prototype: layout and hierarchy. It uses **fictional data** and is not pixel law.

The v2 prototype (home, workshop detail, suggest a change, admin queue) is a Claude design canvas owned by
the maintainer and is not public. Screenshots of each screen will be added under `docs/design/screens/`
as part of milestone M0 so every contributor can see them. Until then, ask in the issue.

## Before building a screen

The issue or PR description links to, or contains:

- [ ] The flow in `flows.md` it implements, and the feature ID (F1…F12).
- [ ] Every state: default, loading, empty, error with retry, offline, permission denied, long text,
      missing data.
- [ ] Final Indonesian copy for every label, button, message and empty state.
- [ ] Behaviour at 360, 768 and 1280 px.
- [ ] Components used from the design system, and any **new** component or token (add to
      `design-system.md` / `tokens.json` first).
- [ ] Accessibility notes: heading order, focus order, what is announced, labels for icon buttons.
- [ ] API calls and their error cases (`api.md`).

If a state is not designed, do not invent one silently: ask in the issue, or propose it in the PR and say so.

## Building

- One feature (or one clear slice of one) per pull request. Keep visual refactors separate from behaviour.
- Use tokens and existing renderers in `views/components.ts`. A new renderer gets a Vitest markup test.
- Server-rendered first; add script only where the interaction needs it (map, location, geocode, upload).
- Data rules from the spec are enforced on the server, never only in the UI.

## Definition of done for UI pull requests

- [ ] `npm run check`, `npm run test:coverage` and `npm run test:ci` pass (as in CI).
- [ ] No raw hex, px font size or duration added outside the token files.
- [ ] Checked in a real browser at 360, 768 and 1280 px: no horizontal overflow, nothing cut off.
- [ ] Keyboard only: every action reachable, focus visible, focus returns sensibly after dialogs and swaps.
- [ ] Screen reader spot-check (VoiceOver or TalkBack) of the changed flow.
- [ ] Automated accessibility scan (axe or Lighthouse) shows no new violations.
- [ ] Every state from the checklist above is reachable and looks right, including errors.
- [ ] `prefers-reduced-motion` respected.
- [ ] Screenshots (mobile and desktop) in the PR description.
- [ ] `CHANGELOG.md` line under *Unreleased*; `api.md` updated if a route changed; docs updated if
      behaviour changed.

## Review

- A maintainer reviews every PR. UI PRs are checked against the prototype and this document, not taste.
- Changes to the API that the Android app uses need a note on compatibility and, if breaking, a linked
  issue in [antsf/tambalban](https://github.com/antsf/tambalban).
