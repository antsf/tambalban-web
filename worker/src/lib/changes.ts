// Change requests (spec F5, flows 4-5): a contributor proposes, an admin applies field by field.
import type { Env } from "./env";
import * as d1 from "./d1";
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
 * A second request from the same person for the same workshop replaces the first (flows 4). It gets a
 * new id, so an admin still reading the first cannot approve values they never saw.
 */
export async function saveChange(env: Env, userId: string, workshopId: string, changes: ChangeSet, note: string | null): Promise<string> {
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM change_requests WHERE user_id = ? AND workshop_id = ? AND kind = 'update' AND status = 'pending'").bind(userId, workshopId),
    env.DB.prepare("INSERT INTO change_requests (id, workshop_id, user_id, kind, payload, note) VALUES (?, ?, ?, 'update', ?, ?)")
      .bind(id, workshopId, userId, JSON.stringify(changes), note),
  ]);
  return id;
}

/** The sender's open request, so the form can show it instead of dropping it on the next send. */
export async function pendingChange(env: Env, userId: string, workshopId: string): Promise<{ changes: ChangeSet; note: string | null } | null> {
  const row = await env.DB.prepare("SELECT payload, note FROM change_requests WHERE user_id = ? AND workshop_id = ? AND kind = 'update' AND status = 'pending'")
    .bind(userId, workshopId)
    .first<{ payload: string; note: string | null }>();
  return row ? { changes: JSON.parse(row.payload) as ChangeSet, note: row.note } : null;
}

/** The review queue's share, oldest first, each beside the workshop as it is now. */
export async function pendingChanges(env: Env): Promise<PendingChange[]> {
  const { results } = await env.DB.prepare(
    `SELECT c.id AS change_id, c.payload, c.note, c.created_at AS sent_at, u.email AS sender_email, t.*
     FROM change_requests c JOIN tambal_ban t ON t.id = c.workshop_id LEFT JOIN users u ON u.id = c.user_id
     WHERE c.status = 'pending' AND c.kind = 'update' ORDER BY c.created_at, c.rowid`,
  ).all<d1.WorkshopRowD1 & { change_id: string; payload: string; note: string | null; sent_at: string; sender_email: string | null }>();
  return results.map(({ change_id, payload, note, sent_at, sender_email, ...row }) => ({
    id: change_id, sender_email, note, created_at: sent_at, changes: JSON.parse(payload) as ChangeSet, workshop: d1.toWorkshop(row),
  }));
}

/**
 * Writes the ticked fields, the values they replaced (audit_log) and the decision, in one transaction.
 * "gone" when the request was already decided or replaced; "nothing" when no proposed field was ticked.
 */
export async function applyChange(env: Env, id: string, fields: string[]): Promise<"applied" | "partially_applied" | "nothing" | "gone"> {
  const request = await env.DB.prepare("SELECT workshop_id, payload FROM change_requests WHERE id = ? AND status = 'pending'")
    .bind(id)
    .first<{ workshop_id: string; payload: string }>();
  if (!request) return "gone";
  const changes = JSON.parse(request.payload) as ChangeSet;
  const chosen = CHANGE_FIELDS.filter((field) => field in changes && fields.includes(field));
  if (!chosen.length) return "nothing";

  // Column names come from the two lists above, never from the request.
  const values: Record<string, string | number | null> = {};
  for (const field of chosen) {
    if (field === "services") for (const key of SERVICE_KEYS) values[key] = changes.services!.includes(key) ? 1 : 0;
    else values[field] = changes[field] ?? null;
  }
  const columns = Object.keys(values);
  const status = chosen.length === Object.keys(changes).length ? "applied" : "partially_applied";
  const open = "EXISTS (SELECT 1 FROM change_requests WHERE id = ? AND status = 'pending')";
  const results = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO audit_log (id, actor_kind, action, entity, entity_id, before, after)
       SELECT ?, 'admin', 'apply_change', 'tambal_ban', id, json_object(${columns.map((c) => `'${c}', ${c}`).join(", ")}), ?
       FROM tambal_ban WHERE id = ? AND ${open}`,
    ).bind(crypto.randomUUID(), JSON.stringify(values), request.workshop_id, id),
    env.DB.prepare(`UPDATE tambal_ban SET ${columns.map((c) => `${c} = ?`).join(", ")} WHERE id = ? AND ${open}`)
      .bind(...Object.values(values), request.workshop_id, id),
    env.DB.prepare("UPDATE change_requests SET status = ?, decided_at = ? WHERE id = ? AND status = 'pending'")
      .bind(status, new Date().toISOString(), id),
  ]);
  return results[2]!.meta.changes ? status : "gone";
}

export async function rejectChange(env: Env, id: string, reason: string | null): Promise<boolean> {
  const result = await env.DB.prepare("UPDATE change_requests SET status = 'rejected', decision_note = ?, decided_at = ? WHERE id = ? AND status = 'pending'")
    .bind(reason, new Date().toISOString(), id)
    .run();
  return result.meta.changes > 0;
}

/** A contributor's own requests, newest first. `userId` comes from the session, never a request. */
export async function ownChanges(env: Env, userId: string): Promise<OwnChange[]> {
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.workshop_id, t.name, t.verified, c.status, c.decision_note, c.created_at
     FROM change_requests c JOIN tambal_ban t ON t.id = c.workshop_id WHERE c.user_id = ? ORDER BY c.created_at DESC, c.rowid DESC LIMIT 50`,
  )
    .bind(userId)
    .all<OwnChange>();
  return results;
}

export interface PendingChange {
  id: string; sender_email: string | null; note: string | null; created_at: string; changes: ChangeSet; workshop: Workshop;
}
export interface OwnChange {
  id: string; workshop_id: string; name: string; verified: number; status: string; decision_note: string | null; created_at: string;
}
