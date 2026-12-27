// One door for every suggestion (F5), so the web form and the app's API cannot drift apart.
import * as changes from "./changes";
import * as d1 from "./d1";
import type { Env } from "./env";
import { metersBetween } from "./moderation";
import { changeSchema, locationChangeSchema, reportSchema } from "./validation";

/** The published workshops a "duplicate" report may point at, closest first. */
export async function twinsOf(env: Env, row: { id: string; lat: number; lon: number }) {
  return (await d1.fetchNearbyPublishedD1(env, row.id))
    .map((near) => ({ id: near.id, name: near.name, lat: near.lat, lon: near.lon, meters: metersBetween(row.lat, row.lon, near.lat, near.lon) }))
    .filter((near) => near.id !== row.id && near.meters <= changes.TWIN_METERS)
    .sort((a, b) => a.meters - b.meters);
}

export type Submitted = { ok: true; id: string } | { ok: false; status: 400 | 404; error: string };
const refuse = (error: string, status: 400 | 404 = 400): Submitted => ({ ok: false, status, error });

/** `userId` comes from the session, `body` from the client. Storage failures throw. */
export async function submitChange(env: Env, userId: string, id: string | null, body: unknown): Promise<Submitted> {
  const kind = (body as { kind?: unknown } | null)?.kind;
  const schema = kind === "location" ? locationChangeSchema : kind === "closed" || kind === "duplicate" ? reportSchema : changeSchema;
  const parsed = schema.safeParse(body);
  if (!id || !parsed.success) return refuse(parsed.error?.issues[0]?.message ?? "Permintaan tidak valid");
  const { note, ...form } = parsed.data;
  if ("image_url" in form && form.image_url && !changes.isOwnPhoto(form.image_url)) return refuse("Unggah foto lewat form ini.");
  const row = await d1.fetchWorkshopByIdD1(env, id);
  if (!row) return refuse("Bengkel ini tidak ada di peta.", 404);

  if ("state" in form) return { ok: true, id: await changes.saveReport(env, userId, id, "closed", { state: form.state }, note ?? null) };
  if ("other_id" in form) {
    if (!(await twinsOf(env, row)).some((twin) => twin.id === form.other_id)) return refuse("Pilih bengkel di dekat sini.");
    return { ok: true, id: await changes.saveReport(env, userId, id, "duplicate", { other_id: form.other_id }, note ?? null) };
  }
  if ("lat" in form) {
    if (metersBetween(row.lat, row.lon, form.lat, form.lon) < changes.MIN_MOVE_M) return refuse("Pin belum digeser.");
    return { ok: true, id: await changes.saveLocation(env, userId, id, { lat: form.lat, lon: form.lon }, note ?? null) };
  }
  const proposed = changes.proposedChanges(row, form);
  if (!Object.keys(proposed).length) return refuse("Belum ada yang diubah.");
  return { ok: true, id: await changes.saveChange(env, userId, id, proposed, note ?? null) };
}
