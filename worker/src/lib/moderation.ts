// Shared admin-moderation logic for routes.ts (HTML/HTMX admin UI) and routes-d1.ts
// (JSON API for Android). Both files only format the response differently; the id
// validation and the DB calls were duplicated byte-for-byte before this file existed
// (refresh-plan M2, "One service layer").
import type { Env } from "./env";
import * as d1 from "./d1";
import type { adminDataQuerySchema } from "./validation";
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

export type AdminWorkshopsQuery = z.infer<typeof adminDataQuerySchema>;

export function listUnverified(env: Env) {
  return d1.fetchUnverifiedD1(env);
}

export async function listAllWorkshops(env: Env, query: AdminWorkshopsQuery) {
  const rows = await d1.fetchAllWorkshopsD1(env, {
    search: query.search,
    verified: query.verified === "true" ? true : query.verified === "false" ? false : undefined,
    source: query.source,
    limit: query.limit,
    offset: query.offset,
  });
  return rows.map(d1.toWorkshop);
}

export function publishWorkshop(env: Env, id: string): Promise<void> {
  return d1.publishWorkshopD1(env, id);
}

export function removeWorkshop(env: Env, id: string): Promise<void> {
  return d1.removeWorkshopD1(env, id);
}

export function bulkPublish(env: Env, ids: string[]): Promise<void> {
  return d1.bulkPublishD1(env, ids);
}

export function bulkRemove(env: Env, ids: string[]): Promise<void> {
  return d1.bulkRemoveD1(env, ids);
}
