// Change requests (spec F5, flows 4-5): a contributor proposes, an admin applies field by field.
import type { Env } from "./env";
import * as d1 from "./d1";
import { hasColumn } from "./columns";
import { areaAt } from "./nominatim";
import { SITE_URL } from "./site";
import type { Workshop } from "./supabase";

const SERVICE_KEYS = ["motorcycle_tyres", "car_tyres", "truck_tyres", "tubeless_repair", "vulcanizer", "balancing", "spooring", "roadside_service"] as const;
type ServiceKey = (typeof SERVICE_KEYS)[number];
export const CHANGE_FIELDS = ["name", "address", "phone", "whatsapp", "opening_hours", "services", "image_url"] as const;
export type ChangeField = (typeof CHANGE_FIELDS)[number];
export const CHANGE_LABELS: Record<ChangeField, string> = {
  name: "Nama bengkel", address: "Alamat", phone: "Telepon", whatsapp: "WhatsApp",
  opening_hours: "Jam buka", services: "Layanan", image_url: "Foto",
};

/** The add form's fields without the pin. */
export type ChangeForm = Record<ServiceKey, boolean> & {
  name: string; address?: string; phone?: string; phone_is_whatsapp?: boolean; opening_hours?: string; image_url?: string;
};
/** Only what differs: a missing key means "leave it", null means "empty it". */
export type ChangeSet = Partial<{
  name: string; address: string | null; phone: string | null; whatsapp: string | null;
  opening_hours: string | null; services: ServiceKey[]; image_url: string;
}>;

export type Point = { lat: number; lon: number };
export type Kind = "update" | "location" | "closed" | "duplicate";
export const CLOSED_STATES = { closed: "Tutup permanen", moved: "Sudah pindah", unsure: "Tidak yakin" } as const;
export type ClosedState = keyof typeof CLOSED_STATES;
export type Report = { state: ClosedState } | { other_id: string };
export const REQUEST_TITLES: Record<Kind, string> = {
  update: "Usulan perubahan", location: "Usulan lokasi pin", closed: "Laporan bengkel tutup", duplicate: "Laporan data ganda",
};
/** How far the other entry of a "duplicate" report may be (flows 4). */
export const TWIN_METERS = 200;
/** Below this a "moved" pin is the same spot, above LARGE_MOVE_M the admin is told to look twice. */
export const MIN_MOVE_M = 5;
export const LARGE_MOVE_M = 200;

const text = (value: string | null | undefined) => value?.trim() || null;
const digits = (value: string | null | undefined) => (value ?? "").replace(/\D/g, "").replace(/^0/, "62").replace(/^8/, "628");
export const sameNumber = (a: string | null | undefined, b: string | null | undefined) => !!digits(a) && digits(a) === digits(b);

/** A proposed photo must be one this site stored: any other address would be shown to the admin and published. */
export const isOwnPhoto = (url: string) => url.startsWith(`${SITE_URL}/images/workshops/`) && /\/[0-9a-f-]{36}\.[a-z]{3,4}$/i.test(url);

export function proposedChanges(current: d1.WorkshopRowD1, form: ChangeForm): ChangeSet {
  const changes: ChangeSet = {};
  if (form.name !== current.name.trim()) changes.name = form.name;
  for (const key of ["address", "phone", "opening_hours"] as const) {
    if (text(form[key]) !== text(current[key])) changes[key] = text(form[key]);
  }
  // One box, "Nomor ini juga WhatsApp": ticked copies the phone; unticked only drops a number that was the phone.
  let whatsapp = text(current.whatsapp);
  if (form.phone_is_whatsapp && text(form.phone)) {
    if (!sameNumber(whatsapp, form.phone)) whatsapp = text(form.phone);
  } else if (sameNumber(current.whatsapp, current.phone)) whatsapp = null;
  if (whatsapp !== text(current.whatsapp)) changes.whatsapp = whatsapp;
  const services = SERVICE_KEYS.filter((key) => form[key]);
  if (services.join() !== SERVICE_KEYS.filter((key) => current[key]).join()) changes.services = services;
  if (form.image_url && form.image_url !== current.image_url) changes.image_url = form.image_url;
  return changes;
}

/**
 * A second request of one kind from the same person for the same workshop replaces the first (flows 4).
 * It gets a new id, so an admin still reading the first cannot approve values they never saw.
 */
async function saveRequest(env: Env, kind: Kind, userId: string, workshopId: string, payload: object, note: string | null): Promise<string> {
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM change_requests WHERE user_id = ? AND workshop_id = ? AND kind = ? AND status = 'pending'").bind(userId, workshopId, kind),
    env.DB.prepare("INSERT INTO change_requests (id, workshop_id, user_id, kind, payload, note) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(id, workshopId, userId, kind, JSON.stringify(payload), note),
  ]);
  return id;
}
export const saveChange = (env: Env, userId: string, workshopId: string, changes: ChangeSet, note: string | null) =>
  saveRequest(env, "update", userId, workshopId, changes, note);
export const saveLocation = (env: Env, userId: string, workshopId: string, point: Point, note: string | null) =>
  saveRequest(env, "location", userId, workshopId, point, note);

export const saveReport = (env: Env, userId: string, workshopId: string, kind: "closed" | "duplicate", report: Report, note: string | null) =>
  saveRequest(env, kind, userId, workshopId, report, note);

/** The sender's open request, so the form can show it instead of dropping it on the next send. */
async function openRequest<T>(env: Env, kind: Kind, userId: string, workshopId: string): Promise<{ payload: T; note: string | null } | null> {
  const row = await env.DB.prepare("SELECT payload, note FROM change_requests WHERE user_id = ? AND workshop_id = ? AND kind = ? AND status = 'pending'")
    .bind(userId, workshopId, kind)
    .first<{ payload: string; note: string | null }>();
  return row ? { payload: JSON.parse(row.payload) as T, note: row.note } : null;
}
export async function pendingChange(env: Env, userId: string, workshopId: string): Promise<{ changes: ChangeSet; note: string | null } | null> {
  const open = await openRequest<ChangeSet>(env, "update", userId, workshopId);
  return open && { changes: open.payload, note: open.note };
}
export async function pendingLocation(env: Env, userId: string, workshopId: string): Promise<{ point: Point; note: string | null } | null> {
  const open = await openRequest<Point>(env, "location", userId, workshopId);
  return open && { point: open.payload, note: open.note };
}

export async function pendingReport(env: Env, userId: string, workshopId: string, kind: "closed" | "duplicate") {
  const open = await openRequest<{ state?: ClosedState; other_id?: string }>(env, kind, userId, workshopId);
  return open && { ...open.payload, note: open.note };
}

/** The review queue's share, oldest first, each beside the workshop as it is now. */
export async function pendingChanges(env: Env): Promise<PendingChange[]> {
  const { results } = await env.DB.prepare(
    `SELECT c.id AS change_id, c.kind, c.payload, c.note, c.created_at AS sent_at, u.email AS sender_email,
       o.id AS other_id, o.name AS other_name, o.address AS other_address, o.lat AS other_lat, o.lon AS other_lon, o.verified AS other_verified, t.*
     FROM change_requests c JOIN tambal_ban t ON t.id = c.workshop_id LEFT JOIN users u ON u.id = c.user_id
       LEFT JOIN tambal_ban o ON o.id = json_extract(c.payload, '$.other_id')
     WHERE c.status = 'pending' ORDER BY c.created_at, c.rowid`,
  ).all<d1.WorkshopRowD1 & {
    change_id: string; kind: Kind; payload: string; note: string | null; sent_at: string; sender_email: string | null;
    other_id: string | null; other_name: string; other_address: string | null; other_lat: number; other_lon: number; other_verified: number;
  }>();
  return results.map(({ change_id, kind, payload, note, sent_at, sender_email, other_id, other_name, other_address, other_lat, other_lon, other_verified, ...row }) => {
    const sent = JSON.parse(payload);
    return {
      id: change_id, kind, sender_email, note, created_at: sent_at, workshop: d1.toWorkshop(row),
      changes: kind === "update" ? (sent as ChangeSet) : {},
      ...(kind === "location" ? { to: sent as Point } : {}),
      ...(kind === "closed" ? { state: sent.state as ClosedState } : {}),
      ...(other_id ? { other: { id: other_id, name: other_name, address: other_address, lat: other_lat, lon: other_lon, verified: !!other_verified } } : {}),
    };
  });
}

/**
 * Moves the pin. City, district and province follow the new point when it can be looked up; a lookup
 * that fails or names nothing leaves them as they are. The street address is the sender's to change.
 */
async function applyLocation(env: Env, id: string, workshopId: string, { lat, lon }: Point, actor: string | null): Promise<"applied" | "gone"> {
  const area = await areaAt(env, lat, lon, 4000).catch(() => null);
  const values: Record<string, string | number> = { lat, lon };
  for (const key of ["city", "district", "province"] as const) if (area?.[key]) values[key] = area[key];
  return (await write(env, id, workshopId, values, "applied", actor)) ? "applied" : "gone";
}

/** The new values, the ones they replaced (audit_log) and the decision, in one transaction. */
async function write(env: Env, id: string, workshopId: string, values: Record<string, string | number | null>, status: "applied" | "partially_applied", actor: string | null): Promise<boolean> {
  // Column names come from fixed lists in this file, never from the request.
  const columns = Object.keys(values);
  const open = "EXISTS (SELECT 1 FROM change_requests WHERE id = ? AND status = 'pending')";
  const results = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO audit_log (id, actor_id, actor_kind, action, entity, entity_id, before, after)
       SELECT ?, ?, 'admin', 'apply_change', 'tambal_ban', id, json_object(${columns.map((c) => `'${c}', ${c}`).join(", ")}), ?
       FROM tambal_ban WHERE id = ? AND ${open}`,
    ).bind(crypto.randomUUID(), actor, JSON.stringify(values), workshopId, id),
    env.DB.prepare(`UPDATE tambal_ban SET ${columns.map((c) => `${c} = ?`).join(", ")} WHERE id = ? AND ${open}`)
      .bind(...Object.values(values), workshopId, id),
    env.DB.prepare("UPDATE change_requests SET status = ?, decided_at = ?, decided_by = ? WHERE id = ? AND status = 'pending'")
      .bind(status, new Date().toISOString(), actor, id),
  ]);
  return results[2]!.meta.changes > 0;
}

/**
 * Writes the ticked fields. A pin request and the two reports have one thing to apply, so no ticks;
 * applying a report unpublishes: the workshop itself, or for a duplicate the `target` the admin picked.
 * "gone" when the request was already decided or replaced; "nothing" when no proposed field was ticked.
 */
export async function applyChange(env: Env, id: string, fields: string[], target?: string, actor: string | null = null): Promise<"applied" | "partially_applied" | "nothing" | "gone"> {
  const request = await env.DB.prepare("SELECT workshop_id, kind, payload FROM change_requests WHERE id = ? AND status = 'pending'")
    .bind(id)
    .first<{ workshop_id: string; kind: string; payload: string }>();
  if (!request) return "gone";
  if (request.kind === "location") return applyLocation(env, id, request.workshop_id, JSON.parse(request.payload) as Point, actor);
  if (request.kind === "closed" || request.kind === "duplicate") {
    const twin = (JSON.parse(request.payload) as { other_id?: string }).other_id;
    const off = request.kind === "closed" ? request.workshop_id : [request.workshop_id, twin].find((one) => one === target);
    if (!off) return "nothing";
    // A closure also sets the state the public page reads; before migration 0005 it only unpublishes.
    const closing = request.kind === "closed" && (await hasColumn(env, "tambal_ban", "status"));
    const values: Record<string, string | number> = closing ? { verified: 0, status: "closed", closed_at: new Date().toISOString() } : { verified: 0 };
    return (await write(env, id, off, values, "applied", actor)) ? "applied" : "gone";
  }
  const changes = JSON.parse(request.payload) as ChangeSet;
  const chosen = CHANGE_FIELDS.filter((field) => field in changes && fields.includes(field));
  if (!chosen.length) return "nothing";

  const values: Record<string, string | number | null> = {};
  for (const field of chosen) {
    if (field === "services") for (const key of SERVICE_KEYS) values[key] = changes.services!.includes(key) ? 1 : 0;
    else values[field] = changes[field] ?? null;
  }
  const status = chosen.length === Object.keys(changes).length ? "applied" : "partially_applied";
  return (await write(env, id, request.workshop_id, values, status, actor)) ? status : "gone";
}

export async function rejectChange(env: Env, id: string, reason: string | null, actor: string | null = null): Promise<boolean> {
  const result = await env.DB.prepare("UPDATE change_requests SET status = 'rejected', decision_note = ?, decided_at = ?, decided_by = ? WHERE id = ? AND status = 'pending'")
    .bind(reason, new Date().toISOString(), actor, id)
    .run();
  return result.meta.changes > 0;
}

/** A contributor's own requests, newest first. `userId` comes from the session, never a request. */
export async function ownChanges(env: Env, userId: string): Promise<OwnChange[]> {
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.kind, c.workshop_id, t.name, t.verified, c.status, c.decision_note, c.created_at, c.note, c.payload
     FROM change_requests c JOIN tambal_ban t ON t.id = c.workshop_id WHERE c.user_id = ? ORDER BY c.created_at DESC, c.rowid DESC LIMIT 50`,
  )
    .bind(userId)
    .all<OwnChange>();
  return results;
}

export interface PendingChange {
  id: string; kind: Kind; sender_email: string | null; note: string | null; created_at: string; workshop: Workshop;
  /** Empty unless `kind` is "update". */
  changes: ChangeSet; to?: Point; state?: ClosedState;
  /** The other entry of a duplicate report; missing when it was deleted since. */
  other?: { id: string; name: string; address: string | null; lat: number; lon: number; verified: boolean };
}
export interface OwnChange {
  id: string; kind: string; workshop_id: string; name: string; verified: number; status: string; decision_note: string | null; created_at: string;
  note: string | null; payload: string;
}
