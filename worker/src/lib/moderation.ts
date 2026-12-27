// Shared admin-moderation logic for routes.ts (HTML/HTMX admin UI) and routes-d1.ts
// (JSON API for Android). Both files only format the response differently; the id
// validation and the DB calls were duplicated byte-for-byte before this file existed
// (refresh-plan M2, "One service layer").
import type { Env } from "./env";
import type { Actor } from "./admin-auth";
import { audited } from "./audit";
import * as d1 from "./d1";
import type { adminDataViewSchema } from "./validation";
import type { Workshop } from "./supabase";
import type { z } from "zod";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A single id from a path param, or null if it isn't a UUID — callers 400 on null. */
export function parseId(id: string): string | null {
  return UUID_RE.test(id) ? id : null;
}

/** `{ ids: [...] }` from a parsed JSON body. Non-string / non-UUID entries are silently
 * dropped, not rejected as a whole-request error — matches the pre-existing contract of
 * POST /api/admin/bulk/* and /api/v2/admin/bulk/*. */
export function parseIdList(body: unknown): string[] {
  const ids = body && typeof body === "object" ? (body as Record<string, unknown>).ids : undefined;
  return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string" && UUID_RE.test(x)) : [];
}

export type AdminWorkshopsQuery = z.infer<typeof adminDataViewSchema>;

export function listUnverified(env: Env) {
  return d1.fetchUnverifiedD1(env);
}

const MISSING_BY_FILTER = { "tanpa-nomor": "nomor", "tanpa-foto": "foto", "alamat-kosong": "alamat", "tanpa-kota": "kota", "tanpa-jam": "jam" } as const;

export async function listAllWorkshops(env: Env, query: AdminWorkshopsQuery) {
  const rows = await d1.fetchAllWorkshopsD1(env, {
    search: query.search,
    verified: query.filter === "belum-tayang" ? false : query.verified === "true" ? true : query.verified === "false" ? false : undefined,
    missing: query.filter && query.filter !== "belum-tayang" ? MISSING_BY_FILTER[query.filter] : undefined,
    source: query.source,
    limit: query.limit,
    offset: query.offset,
  });
  return rows.map(d1.toWorkshop);
}

/** Every admin write to a workshop goes through here, so each one is logged (F9). */
export function publishWorkshop(env: Env, actor: Actor, id: string): Promise<void> {
  return audited(env, actor, "publish", [id], () => d1.publishWorkshopD1(env, id));
}

export function unpublishWorkshop(env: Env, actor: Actor, id: string): Promise<void> {
  return audited(env, actor, "unpublish", [id], () => d1.unpublishWorkshopD1(env, id));
}

export function editWorkshop(env: Env, actor: Actor, id: string, data: d1.WorkshopEditInput): Promise<void> {
  return audited(env, actor, data.publish ? "edit_publish" : "edit", [id], () => d1.updateWorkshopD1(env, id, data));
}

/** Needs migration 0005: a status the queue and the map both leave out, with the row kept. */
export function setStatus(env: Env, actor: Actor, id: string, status: "rejected" | "closed"): Promise<void> {
  const closedAt = status === "closed" ? new Date().toISOString() : null;
  return audited(env, actor, status === "closed" ? "close" : "reject", [id], () =>
    env.DB.prepare("UPDATE tambal_ban SET verified = 0, status = ?, closed_at = ? WHERE id = ?").bind(status, closedAt, id).run());
}

export function removeWorkshop(env: Env, actor: Actor, id: string): Promise<void> {
  return audited(env, actor, "delete", [id], () => d1.removeWorkshopD1(env, id));
}

export function bulkPublish(env: Env, actor: Actor, ids: string[]): Promise<void> {
  return audited(env, actor, "publish", ids, (group) => d1.bulkPublishD1(env, group));
}

export function bulkRemove(env: Env, actor: Actor, ids: string[]): Promise<void> {
  return audited(env, actor, "delete", ids, (group) => d1.bulkRemoveD1(env, group));
}

// ---------- web review screens ----------

/** A published workshop this close to a submission is flagged as a possible duplicate. */
export const DUPLICATE_METERS = 100;
/** The review map only shows the nearest published workshop when it is this close. */
const NEARBY_METERS = 500;

export interface ReviewItem extends Workshop {
  user_id: string | null;
  sender_email: string | null;
  /** Published workshops nearby, closest first. */
  near: Array<{ id: string; name: string; lat: number; lon: number; meters: number }>;
}

export function metersBetween(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h = Math.sin(rad(bLat - aLat) / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(rad(bLon - aLon) / 2) ** 2;
  return 12_742_000 * Math.asin(Math.sqrt(h));
}

function withNearby(rows: d1.AdminWorkshopD1[], nearby: d1.NearbyRowD1[]): ReviewItem[] {
  return rows.map((row) => ({
    ...d1.toWorkshop(row),
    user_id: row.user_id,
    sender_email: row.sender_email,
    near: nearby
      .filter((n) => n.for_id === row.id)
      .map(({ for_id, ...n }) => ({ ...n, meters: metersBetween(row.lat, row.lon, n.lat, n.lon) }))
      .filter((n) => n.meters <= NEARBY_METERS)
      .sort((a, b) => a.meters - b.meters),
  }));
}

/** Waiting submissions, oldest first. */
export async function reviewQueue(env: Env): Promise<ReviewItem[]> {
  const [rows, nearby] = await Promise.all([d1.fetchQueueD1(env), d1.fetchNearbyPublishedD1(env)]);
  return withNearby(rows, nearby);
}

export async function reviewItem(env: Env, id: string): Promise<ReviewItem | null> {
  const row = await d1.fetchAdminWorkshopD1(env, id);
  return row ? withNearby([row], await d1.fetchNearbyPublishedD1(env, id))[0] : null;
}
