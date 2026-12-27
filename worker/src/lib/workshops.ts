// Reading published workshops, shared by the web and the app's API.
import * as d1 from "./d1";
import type { Env } from "./env";
import { metersBetween } from "./moderation";

export const MAX_LIMIT = 200;

export interface SearchQuery {
  search?: string; minLat?: number; maxLat?: number; minLng?: number; maxLng?: number; near?: [number, number]; limit?: number;
}

/**
 * Without `near` or `limit` this answers as it always did (the Android app calls it bare). With `near`,
 * results are closest first and carry `distance_m`. `truncated` says there was more than returned.
 */
export async function search(env: Env, q: SearchQuery) {
  const bbox = [q.minLat, q.maxLat, q.minLng, q.maxLng].every((v) => v !== undefined)
    ? { minLat: q.minLat!, maxLat: q.maxLat!, minLng: q.minLng!, maxLng: q.maxLng! } : undefined;
  const limit = q.limit ?? (q.near ? MAX_LIMIT : undefined);
  const { rows, truncated } = await d1.fetchVerifiedWorkshopsD1(env, { search: q.search, bbox, near: q.near, limit }).then((found) => {
    const cap = limit ?? d1.WORKSHOP_ROW_CAP;
    return { rows: found.slice(0, cap), truncated: found.length > cap };
  });
  const workshops = rows.map((row) => {
    const workshop = d1.toWorkshop(row);
    return q.near ? { ...workshop, distance_m: Math.round(metersBetween(q.near[0], q.near[1], row.lat, row.lon)) } : workshop;
  });
  return { workshops, truncated };
}

/** A workshop an admin marked closed: its page says so (flows §2). Null when not closed, or before 0005. */
export async function closedById(env: Env, id: string): Promise<{ id: string; name: string; lat: number; lon: number } | null> {
  try {
    return await env.DB.prepare("SELECT id, name, lat, lon FROM tambal_ban WHERE id = ? AND status = 'closed'").bind(id).first();
  } catch {
    return null;
  }
}
