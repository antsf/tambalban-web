# 0004 · One Durable Object spaces the Nominatim requests

- Status: Accepted (2026-12-26)
- Date: 2026-12-26
- Deciders: owner

## Context

Nominatim's public server allows at most one request a second for a whole application
([usage policy](https://operations.osmfoundation.org/policies/nominatim/), read 2026-12-26). The web
app limited each visitor's address only, so several visitors together could pass it and get the app
blocked.

## Decision

Every Nominatim request (address search, pin lookup, the lookup on submit) first takes a turn from one
Durable Object, `NominatimGate`, which hands turns out 1.1 s apart. A queue longer than the caller can
wait answers 429, or on submit leaves the area empty. Answers are also kept at the edge for a day.

One exception: the one-time `worker/scripts/backfill-area.mjs` runs outside the Worker, so it takes no
turn and only keeps its own 1.1 s gap. With the site in use, the two together can pass one a second:
run it while the site is quiet, with `NOMINATIM_USER_AGENT` set.

## Consequences

The limit holds however many visitors there are; under load some lookups wait a few seconds or are
refused. The object keeps its queue in memory only, so a restart (a deploy) can allow one early request.
The deploy that adds it applies a Durable Object migration (`v1` in `worker/wrangler.jsonc`). To undo:
remove the binding, add a migration with `deleted_classes`, and drop the call in `lib/nominatim.ts`.

## Alternatives considered

- Edge cache only: fewer requests, no guarantee.
- Workers Rate Limiting binding: counted per location and approximate.
- A paid geocoder: another key and bill; not needed at this traffic.
