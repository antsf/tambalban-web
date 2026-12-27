// Spec F10 and the track record of F7.
import type { Actor } from "./admin-auth";
import { audited } from "./audit";
import { hasColumn } from "./columns";
import * as d1 from "./d1";
import type { Env } from "./env";
import { DUPLICATE_METERS, metersBetween } from "./moderation";

export interface TrackRecord {
  sent: number;
  accepted: number;
}

/** What each sender has sent before and how much of it was taken, keyed by email. Computed, never stored. */
export async function trackRecords(env: Env, emails: string[]): Promise<Map<string, TrackRecord>> {
  const unique = [...new Set(emails)].slice(0, 90); // D1 binds at most 100 values
  if (!unique.length) return new Map();
  const { results } = await env.DB.prepare(
    `SELECT u.email,
       (SELECT COUNT(*) FROM tambal_ban t WHERE t.user_id = u.id AND t.source = 'user')
         + (SELECT COUNT(*) FROM change_requests c WHERE c.user_id = u.id) AS sent,
       (SELECT COUNT(*) FROM tambal_ban t WHERE t.user_id = u.id AND t.source = 'user' AND t.verified = 1)
         + (SELECT COUNT(*) FROM change_requests c WHERE c.user_id = u.id AND c.status IN ('applied', 'partially_applied')) AS accepted
     FROM users u WHERE u.email IN (${unique.map(() => "?").join(", ")})`,
  ).bind(...unique).all<TrackRecord & { email: string }>();
  return new Map(results.map(({ email, ...record }) => [email, record]));
}

export interface Pair {
  a: { id: string; name: string; address: string | null };
  b: { id: string; name: string; address: string | null };
  meters: number;
}

export interface Quality {
  published: number;
  missing: Record<"nomor" | "foto" | "alamat" | "kota" | "jam", number>;
  pairs: Pair[];
}

export async function quality(env: Env): Promise<Quality> {
  const count = Object.entries(d1.MISSING_SQL).map(([key, sql]) => `SUM(CASE WHEN ${sql} THEN 1 ELSE 0 END) AS ${key}`).join(", ");
  const totals = await env.DB.prepare(`SELECT COUNT(*) AS published, ${count} FROM tambal_ban WHERE verified = 1`).first<Record<string, number | null>>();
  // A box first (0.001 degrees is about 110 m), the real distance after.
  const { results } = await env.DB.prepare(
    `SELECT a.id AS a_id, a.name AS a_name, a.address AS a_address, a.lat AS a_lat, a.lon AS a_lon,
       b.id AS b_id, b.name AS b_name, b.address AS b_address, b.lat AS b_lat, b.lon AS b_lon
     FROM tambal_ban a JOIN tambal_ban b ON a.id < b.id AND b.verified = 1 AND ABS(a.lat - b.lat) < 0.001 AND ABS(a.lon - b.lon) < 0.001
     WHERE a.verified = 1 LIMIT 200`,
  ).all<Record<string, string> & { a_lat: number; a_lon: number; b_lat: number; b_lon: number }>();
  const pairs = results
    .map((r) => ({
      a: { id: r.a_id!, name: r.a_name!, address: r.a_address ?? null },
      b: { id: r.b_id!, name: r.b_name!, address: r.b_address ?? null },
      meters: Math.round(metersBetween(r.a_lat, r.a_lon, r.b_lat, r.b_lon)),
    }))
    .filter((pair) => pair.meters <= DUPLICATE_METERS)
    .sort((x, y) => x.meters - y.meters);
  const { published, ...missing } = totals!;
  return { published: published ?? 0, missing: Object.fromEntries(Object.keys(d1.MISSING_SQL).map((key) => [key, missing[key] ?? 0])) as Quality["missing"], pairs };
}

const FILLABLE = ["address", "city", "district", "province", "phone", "whatsapp", "website", "instagram", "opening_hours", "image_url"] as const;
const SERVICES = ["motorcycle_tyres", "car_tyres", "truck_tyres", "tubeless_repair", "vulcanizer", "balancing", "spooring", "roadside_service"] as const;

/**
 * Keeps one of two entries for the same place: its empty fields are filled from the other, it gets the
 * other's reviews, and the other leaves the map with its row kept. "gone" unless both are published.
 */
export async function merge(env: Env, actor: Actor, keepId: string, dropId: string): Promise<"merged" | "gone"> {
  if (keepId === dropId) return "gone";
  const [keep, drop] = await Promise.all([d1.fetchWorkshopByIdD1(env, keepId), d1.fetchWorkshopByIdD1(env, dropId)]);
  if (!keep || !drop) return "gone";
  const values: Record<string, string | number> = {};
  for (const key of FILLABLE) if (!keep[key]?.trim() && drop[key]?.trim()) values[key] = drop[key]!;
  for (const key of SERVICES) if (!keep[key] && drop[key]) values[key] = 1;
  const columns = Object.keys(values);
  if (columns.length) {
    await audited(env, actor, "merge", [keepId], () =>
      env.DB.prepare(`UPDATE tambal_ban SET ${columns.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`).bind(...Object.values(values), keepId).run());
  }
  const rejected = (await hasColumn(env, "tambal_ban", "status")) ? ", status = 'rejected'" : "";
  await audited(env, actor, "merge", [dropId], () =>
    env.DB.batch([
      env.DB.prepare("UPDATE reviews SET workshop_id = ? WHERE workshop_id = ?").bind(keepId, dropId),
      env.DB.prepare(`UPDATE tambal_ban SET verified = 0${rejected} WHERE id = ?`).bind(dropId),
    ]));
  return "merged";
}
