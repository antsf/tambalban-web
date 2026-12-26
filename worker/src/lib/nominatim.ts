import { areaFrom } from "./area";
import type { Env } from "./env";

/** Nominatim allows one request a second for the whole application; a little more for clock jitter. */
const TURN_GAP_MS = 1100;

/**
 * Hands out turns for Nominatim. One instance serves the whole app, which is the point: the limit is
 * per application. Memory only: it is evicted only when idle, and then no turn is owed. A plain fetch
 * class rather than RPC, so tests load it without the Workers runtime.
 */
export class NominatimGate {
  private next = 0;
  async fetch(request: Request): Promise<Response> {
    const now = Date.now();
    const wait = Math.max(0, this.next - now);
    if (wait > Number(new URL(request.url).searchParams.get("maxWait"))) return new Response(null, { status: 429 });
    this.next = now + wait + TURN_GAP_MS;
    return new Response(String(wait));
  }
}

/** Waits for a turn. False: the queue is longer than `maxWaitMs`, so ask nothing. */
export async function takeTurn(env: Env, maxWaitMs: number): Promise<boolean> {
  if (!env.NOMINATIM_GATE) return true;
  const gate = env.NOMINATIM_GATE.get(env.NOMINATIM_GATE.idFromName("nominatim"));
  const turn = await gate.fetch(`https://gate/?maxWait=${maxWaitMs}`);
  if (!turn.ok) return false;
  const wait = Number(await turn.text());
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  return true;
}

/** Nominatim's usage policy asks for a User-Agent that names the app. */
export const nominatimHeaders = (env: Env) => ({ "User-Agent": env.NOMINATIM_USER_AGENT ?? "tambalban-web/0.1", Accept: "application/json" });

/**
 * An answer is kept at the edge for a day, an error never is (cacheTtlByStatus, not cacheTtl).
 * shortcut: a cached answer still takes a turn; check the Cache API first if lookups ever queue.
 */
export const EDGE_CACHE = { cacheEverything: true, cacheTtlByStatus: { "200-299": 86400, "300-599": 0 } };

/** The area under a point, rounded to about 100 m before it leaves (spec 7). Null: the queue is full. */
export async function areaAt(env: Env, lat: number, lon: number, maxWaitMs: number) {
  if (!(await takeTurn(env, maxWaitMs))) return null;
  const url = new URL("https://nominatim.openstreetmap.org/reverse");
  url.search = new URLSearchParams({ format: "jsonv2", zoom: "18", addressdetails: "1", "accept-language": "id", lat: lat.toFixed(3), lon: lon.toFixed(3) }).toString();
  const res = await fetch(url, { headers: nominatimHeaders(env), cf: EDGE_CACHE, signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`Nominatim answered ${res.status}`);
  return areaFrom(((await res.json()) as { address?: Record<string, string> }).address);
}
